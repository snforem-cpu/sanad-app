#!/usr/bin/env python3
"""SANAD ZERO experiment 15: self-contained software infrastructure primitives.

This is a deterministic local simulation. It does not create physical compute or
storage, and it does not claim to replace the machine running this test.
"""
import gzip
import hashlib
import json
import os
import tempfile
import time
from pathlib import Path

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()

def sha(data):
    return hashlib.sha256(data).hexdigest()

def check(condition, message):
    if not condition:
        raise AssertionError(message)
    print(f"PASS: {message}")

def experiment_a_content_addressed_storage(root):
    root.mkdir(parents=True, exist_ok=True)
    print("\n[15A] Content-addressed storage and reconstruction")
    records = [{"id": i, "kind": ("post", "comment", "profile")[i % 3],
                "payload": {"value": f"record-{i}", "version": i % 7}}
               for i in range(5000)]
    chunks = [records[i:i+100] for i in range(0, len(records), 100)]
    manifest = []
    for index, chunk in enumerate(chunks):
        raw = canonical(chunk)
        packed = gzip.compress(raw, compresslevel=9, mtime=0)
        digest = sha(packed)
        (root / digest).write_bytes(packed)
        manifest.append({"index": index, "hash": digest, "count": len(chunk)})
    rebuilt = []
    for item in manifest:
        packed = (root / item["hash"]).read_bytes()
        check(sha(packed) == item["hash"], f"chunk {item['index']} integrity")
        rebuilt.extend(json.loads(gzip.decompress(packed)))
    check(rebuilt == records, "5,000 records reconstructed from immutable chunks")
    check(len({x["hash"] for x in manifest}) == len(manifest), "content-addressed chunk identities unique")
    victim = manifest[7]["hash"]
    original = (root / victim).read_bytes()
    (root / victim).write_bytes(original[:-3] + b"bad")
    rejected = False
    try:
        check(sha((root / victim).read_bytes()) == victim, "tampered chunk rejected")
    except AssertionError:
        rejected = True
    check(rejected, "corrupted content is detected before decoding")
    (root / victim).write_bytes(original)
    return len(manifest), sum((root / x["hash"]).stat().st_size for x in manifest)

def experiment_b_ephemeral_compute():
    print("\n[15B] Request-scoped deterministic compute")
    task_count = 20000
    inputs = [{"task": i, "seed": (i * 2654435761) & 0xffffffff} for i in range(task_count)]
    def execute(task):
        value = task["seed"]
        for _ in range(40):
            value = (value * 1664525 + 1013904223) & 0xffffffff
        return {"task": task["task"], "result": value}
    first = [execute(task) for task in inputs]
    # Simulate a fresh process: no worker state is carried into the second pass.
    second = [execute(task) for task in inputs]
    check(first == second, "20,000 tasks recompute identically in a fresh pass")
    check(len({x["task"] for x in second}) == task_count, "all task IDs are unique")
    check(sha(canonical(first)) == sha(canonical(second)), "deterministic output digest matches")
    return task_count, sha(canonical(second))

def experiment_c_journal_recovery(root):
    root.mkdir(parents=True, exist_ok=True)
    print("\n[15C] Recovery after loss of derived state")
    journal = root / "journal.bin"
    events = [{"seq": i, "key": f"k{i % 257}", "value": i * 17}
              for i in range(12000)]
    with journal.open("wb") as stream:
        for event in events:
            raw = canonical(event)
            stream.write(len(raw).to_bytes(4, "big") + raw)
    expected = {}
    for event in events:
        expected[event["key"]] = event["value"]
    # Deliberately create and then remove a disposable derived cache.
    cache = root / "derived-cache.json"
    cache.write_bytes(canonical(expected))
    cache.unlink()
    recovered = {}
    count = 0
    with journal.open("rb") as stream:
        while True:
            size = stream.read(4)
            if not size:
                break
            length = int.from_bytes(size, "big")
            raw = stream.read(length)
            if len(raw) != length:
                raise ValueError("truncated journal record")
            event = json.loads(raw)
            recovered[event["key"]] = event["value"]
            count += 1
    check(count == len(events), "12,000 journal events replayed")
    check(recovered == expected, "state rebuilt after derived cache deletion")
    # A truncated copy must be rejected, not silently accepted.
    damaged = root / "journal-truncated.bin"
    damaged.write_bytes(journal.read_bytes()[:-2])
    rejected = False
    try:
        with damaged.open("rb") as stream:
            while True:
                size = stream.read(4)
                if not size:
                    break
                length = int.from_bytes(size, "big")
                raw = stream.read(length)
                if len(raw) != length:
                    raise ValueError("truncated journal record")
    except ValueError:
        rejected = True
    check(rejected, "truncated journal is detected")
    return count, len(recovered), journal.stat().st_size

def main():
    started = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix="sanad-zero-15-") as tmp:
        root = Path(tmp)
        chunks, storage_bytes = experiment_a_content_addressed_storage(root / "chunks")
        tasks, digest = experiment_b_ephemeral_compute()
        events, keys, journal_bytes = experiment_c_journal_recovery(root / "recovery")
    elapsed = time.perf_counter() - started
    print("\n=== SANAD ZERO EXPERIMENT 15 SUMMARY ===")
    print(f"CONTENT_CHUNKS={chunks}")
    print(f"CONTENT_STORAGE_BYTES={storage_bytes}")
    print(f"DETERMINISTIC_TASKS={tasks}")
    print(f"TASK_OUTPUT_SHA256={digest}")
    print(f"JOURNAL_EVENTS={events}")
    print(f"RECOVERED_KEYS={keys}")
    print(f"JOURNAL_BYTES={journal_bytes}")
    print(f"ELAPSED_SECONDS={elapsed:.4f}")
    print("RESULT=PASS")
    print("LIMITATION=The test runner supplies physical CPU and temporary storage; this is not hardware-free infrastructure.")

if __name__ == "__main__":
    main()
