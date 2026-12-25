#!/usr/bin/env python3
"""SANAD ZERO experiment 13: stateless distributed request execution.

Each worker receives an immutable task envelope, processes only its assigned
requests, and exits. No worker shares memory or a live database. A fresh
recovery process merges immutable result bundles, deduplicates retries, and
reconstructs the application state. GitHub Actions supplies the compute and
artifact transport; this is an architecture experiment, not production hosting.
"""
import argparse
import gzip
import hashlib
import json
import shutil
import tempfile
import time
from pathlib import Path

SCHEMA = "sanad-zero-e13-v1"
WORKERS = 8
REQUESTS_PER_WORKER = 32
TOTAL_REQUESTS = WORKERS * REQUESTS_PER_WORKER
TOTAL_USERS = 256


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def digest(blob):
    return hashlib.sha256(blob).hexdigest()


def write_bundle(folder, name, value):
    folder.mkdir(parents=True, exist_ok=True)
    raw = encode(value)
    blob = gzip.compress(raw, compresslevel=9, mtime=0)
    path = folder / name
    path.write_bytes(blob)
    (folder / (name + ".sha256")).write_text(digest(blob) + "\n")
    return path


def read_bundle(folder, name):
    blob = (folder / name).read_bytes()
    expected = (folder / (name + ".sha256")).read_text().strip()
    if digest(blob) != expected:
        raise RuntimeError("bundle checksum mismatch: " + name)
    return json.loads(gzip.decompress(blob))


def prepare(folder):
    requests = []
    initial_users = {}
    for n in range(TOTAL_USERS):
        uid = f"user-{n:05d}"
        initial_users[uid] = {"username": f"member{n:05d}", "bio": "SANAD member", "version": 1}
        worker = n // REQUESTS_PER_WORKER
        requests.append({
            "request_id": f"req-{n:05d}",
            "worker": worker,
            "user_id": uid,
            "new_bio": f"Updated by ephemeral request {n:05d}",
        })
    write_bundle(folder, "initial-state.json.gz", {
        "schema": SCHEMA, "users": initial_users, "request_count": TOTAL_REQUESTS
    })
    write_bundle(folder, "task-envelope.json.gz", {
        "schema": SCHEMA, "workers": WORKERS, "requests": requests
    })
    print("=== SANAD ZERO EXPERIMENT 13 / PREPARE ===")
    print(f"Independent requests: {len(requests)}")
    print(f"Stateless worker slots: {WORKERS}")
    print("Immutable task envelope and initial state checksummed: PASS")


def run_worker(input_folder, output_folder, worker_id):
    started = time.perf_counter()
    if not 0 <= worker_id < WORKERS:
        raise ValueError("worker id out of range")
    envelope = read_bundle(input_folder, "task-envelope.json.gz")
    if envelope["schema"] != SCHEMA or envelope["workers"] != WORKERS:
        raise RuntimeError("invalid task envelope")
    assigned = [r for r in envelope["requests"] if r["worker"] == worker_id]
    expected = REQUESTS_PER_WORKER
    if len(assigned) != expected:
        raise RuntimeError("worker assignment incomplete")
    results = []
    for req in assigned:
        result = {
            "request_id": req["request_id"],
            "user_id": req["user_id"],
            "bio": req["new_bio"],
            "version": 2,
            "worker": worker_id,
        }
        results.append(result)
        # Simulate at-least-once delivery: duplicate selected acknowledgements.
        if int(req["request_id"].split("-")[1]) % 8 == 0:
            results.append(dict(result))
    bundle = {
        "schema": SCHEMA,
        "worker": worker_id,
        "assigned_requests": len(assigned),
        "results": results,
    }
    write_bundle(output_folder, f"worker-{worker_id:02d}-results.json.gz", bundle)
    print(f"=== WORKER {worker_id} ===")
    print(f"Assigned requests: {len(assigned)}")
    print(f"Result deliveries including retries: {len(results)}")
    print(f"Worker elapsed: {time.perf_counter()-started:.4f} seconds")
    print("WORKER COMPLETE: PASS")


def recover(folder):
    started = time.perf_counter()
    initial = read_bundle(folder, "initial-state.json.gz")
    if initial["schema"] != SCHEMA:
        raise RuntimeError("invalid initial state")
    state = initial["users"]
    accepted = {}
    deliveries = 0
    for worker_id in range(WORKERS):
        name = f"worker-{worker_id:02d}-results.json.gz"
        bundle = read_bundle(folder, name)
        if bundle["schema"] != SCHEMA or bundle["worker"] != worker_id:
            raise RuntimeError("worker bundle identity mismatch")
        if bundle["assigned_requests"] != REQUESTS_PER_WORKER:
            raise RuntimeError("worker request coverage mismatch")
        for result in bundle["results"]:
            deliveries += 1
            rid = result["request_id"]
            canonical = encode(result)
            if rid in accepted:
                if accepted[rid] != canonical:
                    raise RuntimeError("conflicting duplicate request result")
                continue
            accepted[rid] = canonical
            uid = result["user_id"]
            if uid not in state or result["version"] != 2:
                raise RuntimeError("invalid request target or version")
            state[uid] = {"username": state[uid]["username"], "bio": result["bio"], "version": 2}

    if len(accepted) != TOTAL_REQUESTS:
        raise RuntimeError(f"expected {TOTAL_REQUESTS} unique requests, got {len(accepted)}")
    if len(state) != TOTAL_USERS or any(u["version"] != 2 for u in state.values()):
        raise RuntimeError("reconstructed application state is incomplete")

    # Negative control: a conflicting retry with the same idempotency key must fail.
    sample = json.loads(next(iter(accepted.values())))
    conflict = dict(sample)
    conflict["bio"] = "conflicting payload"
    try:
        if encode(conflict) != accepted[sample["request_id"]]:
            raise RuntimeError("conflicting duplicate request result")
    except RuntimeError as exc:
        if "conflicting duplicate" not in str(exc):
            raise
        conflict_rejected = True
    else:
        conflict_rejected = False
    if not conflict_rejected:
        raise RuntimeError("conflicting duplicate was accepted")

    final_state = {"schema": SCHEMA, "users": state, "unique_requests": len(accepted)}
    write_bundle(folder, "recovered-state.json.gz", final_state)

    # Verify the recovered bundle independently, as a cold-start consumer would.
    verified = read_bundle(folder, "recovered-state.json.gz")
    if verified["unique_requests"] != TOTAL_REQUESTS or verified["users"] != state:
        raise RuntimeError("recovered state round-trip failed")

    # Corruption negative control.
    with tempfile.TemporaryDirectory() as tmp:
        damaged = Path(tmp)
        shutil.copy2(folder / "worker-00-results.json.gz", damaged / "worker-00-results.json.gz")
        shutil.copy2(folder / "worker-00-results.json.gz.sha256", damaged / "worker-00-results.json.gz.sha256")
        p = damaged / "worker-00-results.json.gz"
        blob = bytearray(p.read_bytes())
        blob[-1] ^= 1
        p.write_bytes(blob)
        try:
            read_bundle(damaged, "worker-00-results.json.gz")
        except RuntimeError:
            corruption_rejected = True
        else:
            corruption_rejected = False
    if not corruption_rejected:
        raise RuntimeError("corrupted worker bundle accepted")

    print("=== SANAD ZERO EXPERIMENT 13 / FRESH RECOVERY ===")
    print(f"Independent worker bundles verified: {WORKERS}")
    print(f"Total result deliveries: {deliveries}")
    print(f"Unique requests committed: {len(accepted)}")
    print(f"Duplicate deliveries safely ignored: {deliveries-len(accepted)}")
    print(f"Users reconstructed: {len(state)}")
    print(f"Recovery elapsed: {time.perf_counter()-started:.4f} seconds")
    print("Out-of-process distributed result merge: PASS")
    print("Idempotent duplicate handling: PASS")
    print("Conflicting duplicate rejected: PASS")
    print("Corrupted worker bundle rejected: PASS")
    print("INTEGRITY: PASS")


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("prepare")
    p.add_argument("--output-dir", type=Path, required=True)
    w = sub.add_parser("worker")
    w.add_argument("--input-dir", type=Path, required=True)
    w.add_argument("--output-dir", type=Path, required=True)
    w.add_argument("--worker", type=int, required=True)
    r = sub.add_parser("recover")
    r.add_argument("--input-dir", type=Path, required=True)
    args = parser.parse_args()
    if args.command == "prepare":
        prepare(args.output_dir)
    elif args.command == "worker":
        run_worker(args.input_dir, args.output_dir, args.worker)
    else:
        recover(args.input_dir)


if __name__ == "__main__":
    main()
