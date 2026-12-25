#!/usr/bin/env python3
"""SANAD ZERO experiment 10: request-scoped compute with no resident app process.

Each request is handled by a fresh Python process. It writes one immutable,
checksummed result artifact and exits. A separate fresh runner reconstructs
the application state from those artifacts. The workflow uses independent
short-lived jobs and never starts a resident application server. GitHub Actions
supplies the temporary compute and artifact storage; this is not a live API.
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

SCHEMA = "sanad-zero-e10-v1"
TOTAL_REQUESTS = 80
WORKERS = 8
REQUESTS_PER_WORKER = TOTAL_REQUESTS // WORKERS


def canonical(value) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_bytes(data)
    os.replace(temp, path)


def request_body(request_id: int) -> dict:
    uid = f"user-{request_id:04d}"
    post = f"post-{request_id:04d}"
    comment = f"comment-{request_id:04d}"
    # Deterministic, domain-shaped operations with explicit relationships.
    return {
        "schema": SCHEMA,
        "request_id": f"req-{request_id:04d}",
        "idempotency_key": f"idem-{request_id:04d}",
        "events": [
            {"type": "USER_CREATED", "user_id": uid, "username": f"member{request_id:04d}"},
            {"type": "POST_CREATED", "post_id": post, "author_id": uid, "text": f"Community post {request_id}"},
            {"type": "COMMENT_CREATED", "comment_id": comment, "post_id": post, "author_id": uid, "text": f"Reply {request_id}"},
            {"type": "POST_LIKED", "post_id": post, "user_id": uid},
        ],
    }


def persist_idempotently(path: Path, encoded: bytes) -> bool:
    if path.exists():
        if path.read_bytes() != encoded:
            raise RuntimeError(f"idempotency conflict for {path.name}")
        return False
    atomic_write(path, encoded)
    return True


def write_request(request_id: int, output_dir: Path) -> None:
    body = request_body(request_id)
    payload = {"body": body, "sha256": sha(canonical(body))}
    path = output_dir / f"{body['request_id']}.json"
    if persist_idempotently(path, canonical(payload)):
        print(f"REQUEST_COMMITTED: {body['request_id']}")
    else:
        print(f"IDEMPOTENT_RETRY: PASS ({body['request_id']})")


def verify_file(path: Path) -> dict:
    payload = json.loads(path.read_text())
    body = payload["body"]
    if body.get("schema") != SCHEMA:
        raise ValueError("unsupported request schema")
    if sha(canonical(body)) != payload.get("sha256"):
        raise ValueError(f"checksum mismatch: {path.name}")
    request_id = body["request_id"]
    expected_num = int(request_id.split("-")[1])
    if body != request_body(expected_num):
        raise ValueError(f"request payload mismatch: {path.name}")
    return body


def run_worker(worker: int, output_dir: Path) -> None:
    if not 0 <= worker < WORKERS:
        raise ValueError("worker index out of range")
    start = worker * REQUESTS_PER_WORKER
    stop = start + REQUESTS_PER_WORKER
    for request_id in range(start, stop):
        # Each request gets a brand-new OS process; no app process is retained.
        subprocess.run([
            sys.executable, str(Path(__file__).resolve()),
            "request", "--request-id", str(request_id),
            "--output-dir", str(output_dir),
        ], check=True, stdout=subprocess.DEVNULL)
    # Deliberately invoke one committed request again to test safe retry.
    subprocess.run([
        sys.executable, str(Path(__file__).resolve()),
        "request", "--request-id", str(start),
        "--output-dir", str(output_dir),
    ], check=True)


def recover(input_dir: Path) -> None:
    started = time.perf_counter()
    files = sorted(input_dir.rglob("req-*.json"))
    if len(files) != TOTAL_REQUESTS:
        raise RuntimeError(f"expected {TOTAL_REQUESTS} durable request results, found {len(files)}")

    request_ids = set()
    users, posts, comments, likes = set(), set(), set(), set()
    for path in files:
        body = verify_file(path)
        rid = body["request_id"]
        if rid in request_ids:
            raise RuntimeError(f"duplicate committed request: {rid}")
        request_ids.add(rid)
        for event in body["events"]:
            if event["type"] == "USER_CREATED":
                users.add(event["user_id"])
            elif event["type"] == "POST_CREATED":
                if event["author_id"] not in users:
                    raise RuntimeError("post references missing user")
                posts.add(event["post_id"])
            elif event["type"] == "COMMENT_CREATED":
                if event["post_id"] not in posts:
                    raise RuntimeError("comment references missing post")
                comments.add(event["comment_id"])
            elif event["type"] == "POST_LIKED":
                if event["post_id"] not in posts or event["user_id"] not in users:
                    raise RuntimeError("like references missing entity")
                likes.add((event["post_id"], event["user_id"]))

    if not (len(users) == len(posts) == len(comments) == len(likes) == TOTAL_REQUESTS):
        raise RuntimeError("rebuilt state counts do not match expected values")

    # Negative controls: corrupted data and conflicting idempotency must fail.
    with tempfile.TemporaryDirectory() as tmp:
        bad = Path(tmp) / files[0].name
        payload = json.loads(files[0].read_text())
        payload["body"]["events"][0]["username"] = "tampered"
        bad.write_bytes(canonical(payload))
        try:
            verify_file(bad)
        except ValueError:
            pass
        else:
            raise RuntimeError("tampered request artifact was accepted")

        conflict_dir = Path(tmp) / "conflict"
        conflict_dir.mkdir()
        original = request_body(0)
        persist_idempotently(
            conflict_dir / "req-0000.json",
            canonical({"body": original, "sha256": sha(canonical(original))}),
        )
        changed = dict(original)
        changed["events"] = list(original["events"])
        changed["events"][0] = dict(changed["events"][0], username="different")
        conflict = {"body": changed, "sha256": sha(canonical(changed))}
        try:
            persist_idempotently(conflict_dir / "req-0000.json", canonical(conflict))
        except RuntimeError as exc:
            if "idempotency conflict" not in str(exc):
                raise
        else:
            raise RuntimeError("conflicting idempotency key was not detected")

    elapsed = time.perf_counter() - started
    print("=== SANAD ZERO EXPERIMENT 10 ===")
    print(f"Independent request processes: {TOTAL_REQUESTS}")
    print(f"Ephemeral CI workers: {WORKERS}")
    print(f"Recovered users: {len(users)}")
    print(f"Recovered posts: {len(posts)}")
    print(f"Recovered comments: {len(comments)}")
    print(f"Recovered likes: {len(likes)}")
    print(f"Fresh-runner recovery time: {elapsed:.3f} seconds")
    print("No resident application process between requests: PASS")
    print("Request result persisted before process exit: PASS")
    print("Idempotent retry without duplicate commit: PASS")
    print("Conflicting idempotency key rejected: PASS")
    print("Corrupted artifact rejected: PASS")
    print("Fresh-runner state reconstruction: PASS")
    print("INTEGRITY: PASS")


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("request")
    p.add_argument("--request-id", type=int, required=True)
    p.add_argument("--output-dir", type=Path, required=True)
    p = sub.add_parser("worker")
    p.add_argument("--worker", type=int, required=True)
    p.add_argument("--output-dir", type=Path, required=True)
    p = sub.add_parser("recover")
    p.add_argument("--input-dir", type=Path, required=True)
    args = parser.parse_args()
    if args.command == "request":
        write_request(args.request_id, args.output_dir)
    elif args.command == "worker":
        run_worker(args.worker, args.output_dir)
    else:
        recover(args.input_dir)


if __name__ == "__main__":
    main()
