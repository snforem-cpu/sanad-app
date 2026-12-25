#!/usr/bin/env python3
"""SANAD ZERO experiment 8: crash-safe, idempotent event processing.

This is a reproducible synthetic benchmark, not a production server.
It tests at-least-once delivery with exactly-once effects through event-ID
deduplication, a durable segment written before acknowledgement, process
restart, and recovery on a fresh GitHub Actions runner.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

WORKERS = 8  # Eight independently scheduled ephemeral workers
EVENTS_PER_WORKER = 12_500
KEY_SPACE = 4_096
SCHEMA = "sanad-zero-e8-v1"


def canonical_bytes(value) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_bytes(data)
    os.replace(temp, path)


def event_for(shard: int, seq: int) -> dict:
    # Stable deterministic input: no database, clock, or shared process state.
    key = (shard * 997 + seq * 37 + (seq // 17) * 13) % KEY_SPACE
    value = ((shard + 3) * 19 + seq * 7) % 101 + 1
    return {"event_id": f"{shard:02d}:{seq:05d}", "key": key, "value": value}


def delivered_events(shard: int) -> list[dict]:
    events = [event_for(shard, i) for i in range(EVENTS_PER_WORKER)]
    # Simulate at-least-once delivery: intentionally redeliver every 10th event.
    delivered = []
    for event in events:
        delivered.append(event)
        if int(event["event_id"].split(":")[1]) % 10 == 0:
            delivered.append(dict(event))
    return delivered


def build_segment(shard: int) -> dict:
    seen: set[str] = set()
    state: dict[str, int] = {}
    effects = 0
    duplicate_deliveries = 0
    for event in delivered_events(shard):
        event_id = event["event_id"]
        if event_id in seen:
            duplicate_deliveries += 1
            continue
        seen.add(event_id)
        key = str(event["key"])
        state[key] = state.get(key, 0) + event["value"]
        effects += 1
    body = {
        "schema": SCHEMA,
        "shard": shard,
        "unique_events": effects,
        "duplicate_deliveries_ignored": duplicate_deliveries,
        "state": state,
        "event_ids_hash": sha256("\n".join(sorted(seen)).encode()),
    }
    encoded = canonical_bytes(body)
    return {"body": body, "sha256": sha256(encoded)}


def prepare(shard: int, out: Path) -> None:
    segment = build_segment(shard)
    atomic_write(out / f"shard-{shard:02d}.segment.json", canonical_bytes(segment))
    print(f"SHARD {shard}: durable segment written; simulated crash before ACK", flush=True)


def acknowledge(shard: int, out: Path) -> None:
    segment_path = out / f"shard-{shard:02d}.segment.json"
    saved = json.loads(segment_path.read_text())
    expected = build_segment(shard)
    if saved != expected:
        raise RuntimeError(f"shard {shard}: persisted segment differs after restart")
    ack = {
        "schema": SCHEMA,
        "shard": shard,
        "segment_sha256": saved["sha256"],
        "status": "COMMITTED",
    }
    atomic_write(out / f"shard-{shard:02d}.ack.json", canonical_bytes(ack))
    print(f"SHARD {shard}: fresh process verified durable segment and wrote ACK", flush=True)


def worker(shard: int, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    # Separate OS processes: first writes durable output then exits without ACK;
    # second starts from disk and safely retries before acknowledging.
    base = [sys.executable, str(Path(__file__).resolve())]
    subprocess.run(base + ["prepare", "--shard", str(shard), "--output-dir", str(out)], check=True)
    subprocess.run(base + ["acknowledge", "--shard", str(shard), "--output-dir", str(out)], check=True)


def verify_bundle(folder: Path, shard: int) -> dict:
    segment_path = folder / f"shard-{shard:02d}.segment.json"
    ack_path = folder / f"shard-{shard:02d}.ack.json"
    if not segment_path.exists() or not ack_path.exists():
        raise ValueError(f"shard {shard}: missing durable segment or acknowledgement")
    segment = json.loads(segment_path.read_text())
    ack = json.loads(ack_path.read_text())
    actual_hash = sha256(canonical_bytes(segment["body"]))
    if actual_hash != segment["sha256"]:
        raise ValueError(f"shard {shard}: segment checksum mismatch")
    if ack != {
        "schema": SCHEMA, "shard": shard,
        "segment_sha256": actual_hash, "status": "COMMITTED"
    }:
        raise ValueError(f"shard {shard}: ACK does not commit this segment")
    if segment["body"]["shard"] != shard:
        raise ValueError(f"shard {shard}: shard identity mismatch")
    return segment["body"]


def expected_global() -> dict:
    state: dict[str, int] = {}
    for shard in range(WORKERS):
        for seq in range(EVENTS_PER_WORKER):
            event = event_for(shard, seq)
            key = str(event["key"])
            state[key] = state.get(key, 0) + event["value"]
    return state


def recover(input_dir: Path) -> None:
    started = time.perf_counter()
    folders = sorted(p for p in input_dir.iterdir() if p.is_dir())
    if not folders:
        raise RuntimeError(f"no downloaded artifact directories in {input_dir}")
    combined: dict[str, int] = {}
    total_events = total_duplicates = 0
    seen_shards: set[int] = set()
    for folder in folders:
        for segment_path in folder.glob("shard-*.segment.json"):
            shard = int(segment_path.name.split("-")[1].split(".")[0])
            if shard in seen_shards:
                raise RuntimeError(f"duplicate shard artifact: {shard}")
            body = verify_bundle(folder, shard)
            seen_shards.add(shard)
            total_events += body["unique_events"]
            total_duplicates += body["duplicate_deliveries_ignored"]
            for key, value in body["state"].items():
                combined[key] = combined.get(key, 0) + value

    if seen_shards != set(range(WORKERS)):
        raise RuntimeError(f"missing shards: expected 0..{WORKERS-1}, got {sorted(seen_shards)}")
    expected = expected_global()
    if combined != expected:
        raise RuntimeError("recovered aggregate differs from deterministic source-of-truth")
    if total_events != WORKERS * EVENTS_PER_WORKER:
        raise RuntimeError(f"event count mismatch: {total_events}")
    expected_duplicates = WORKERS * ((EVENTS_PER_WORKER - 1) // 10 + 1)
    if total_duplicates != expected_duplicates:
        raise RuntimeError(f"duplicate suppression mismatch: {total_duplicates}")

    # Negative controls: corrupt bytes and missing ACK must both be rejected.
    with tempfile.TemporaryDirectory() as tmp:
        test_dir = Path(tmp)
        good_folder = folders[0]
        shard = int(next(good_folder.glob("shard-*.segment.json")).name.split("-")[1].split(".")[0])
        corrupted = json.loads((good_folder / f"shard-{shard:02d}.segment.json").read_text())
        corrupted["body"]["unique_events"] -= 1
        (test_dir / f"shard-{shard:02d}.segment.json").write_bytes(canonical_bytes(corrupted))
        (test_dir / f"shard-{shard:02d}.ack.json").write_bytes(
            (good_folder / f"shard-{shard:02d}.ack.json").read_bytes()
        )
        try:
            verify_bundle(test_dir, shard)
            raise RuntimeError("corrupt-segment negative control was not rejected")
        except (ValueError, json.JSONDecodeError):
            pass
        (test_dir / f"shard-{shard:02d}.segment.json").write_bytes(
            (good_folder / f"shard-{shard:02d}.segment.json").read_bytes()
        )
        (test_dir / f"shard-{shard:02d}.ack.json").unlink()
        try:
            verify_bundle(test_dir, shard)
            raise RuntimeError("missing-ACK negative control was not rejected")
        except ValueError:
            pass

    elapsed = time.perf_counter() - started
    digest = sha256(canonical_bytes(combined))
    print("=== SANAD ZERO EXPERIMENT 8 ===")
    print(f"Workers recovered: {len(seen_shards)}")
    print(f"Unique events applied: {total_events}")
    print(f"Duplicate deliveries safely ignored: {total_duplicates}")
    print(f"Final logical keys: {len(combined)}")
    print(f"Recovered state SHA-256: {digest}")
    print(f"Fresh-runner recovery time: {elapsed:.3f} seconds")
    print("Crash-after-write / restart-before-ACK: PASS")
    print("Idempotent retry / no duplicate effects: PASS")
    print("No event loss / deterministic state match: PASS")
    print("Corrupt segment rejected: PASS")
    print("Missing ACK rejected: PASS")
    print("INTEGRITY: PASS")


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("prepare", "acknowledge", "worker"):
        p = sub.add_parser(name)
        p.add_argument("--shard", type=int, required=True)
        p.add_argument("--output-dir", type=Path, required=True)
    p = sub.add_parser("recover")
    p.add_argument("--input-dir", type=Path, required=True)
    args = parser.parse_args()
    if args.command == "prepare":
        prepare(args.shard, args.output_dir)
    elif args.command == "acknowledge":
        acknowledge(args.shard, args.output_dir)
    elif args.command == "worker":
        worker(args.shard, args.output_dir)
    else:
        recover(args.input_dir)


if __name__ == "__main__":
    main()
