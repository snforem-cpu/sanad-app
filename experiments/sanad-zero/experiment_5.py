#!/usr/bin/env python3
"""SANAD ZERO experiment 5: streaming log vs snapshot+tail vs coalesced delta.

This is a synthetic storage-engine benchmark, not a production database.
It deliberately streams the event log to disk instead of retaining 1M events
in a Python list. The logical dataset has 100k keys and 1M updates.
"""
import gzip
import hashlib
import json
import os
import random
import tempfile
import time
import tracemalloc

EVENTS = 1_000_000
KEYS = 100_000
BASE_AT = 900_000
SEED = 42


def canonical_hash(state):
    h = hashlib.sha256()
    for key in sorted(state):
        h.update(key.encode("utf-8"))
        h.update(b"\0")
        h.update(str(state[key]).encode("ascii"))
        h.update(b"\n")
    return h.hexdigest()


def write_json(path, value):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(value, f, separators=(",", ":"), sort_keys=True)


def read_json(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def size(path):
    return os.path.getsize(path)


def measured_restore(fn):
    tracemalloc.start()
    tracemalloc.reset_peak()
    started = time.perf_counter()
    state = fn()
    elapsed = time.perf_counter() - started
    current, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    return state, elapsed, peak


def replay(path):
    state = {}
    with gzip.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            event = json.loads(line)
            state[event["k"]] = event["v"]
    return state


def replay_tail(snapshot_path, tail_path):
    state = read_json(snapshot_path)
    with gzip.open(tail_path, "rt", encoding="utf-8") as f:
        for line in f:
            event = json.loads(line)
            state[event["k"]] = event["v"]
    return state


def apply_delta(snapshot_path, delta_path):
    state = read_json(snapshot_path)
    delta = read_json(delta_path)
    state.update(delta)
    return state


def main():
    rng = random.Random(SEED)
    with tempfile.TemporaryDirectory(prefix="sanad-zero-5-") as folder:
        full_log = os.path.join(folder, "all-events.jsonl.gz")
        tail_log = os.path.join(folder, "tail-events.jsonl.gz")
        snapshot_file = os.path.join(folder, "base-snapshot.json")
        delta_file = os.path.join(folder, "coalesced-delta.json")

        state = {}
        delta = {}
        started = time.perf_counter()
        with gzip.open(full_log, "wt", encoding="utf-8", compresslevel=6) as all_out:
            with gzip.open(tail_log, "wt", encoding="utf-8", compresslevel=6) as tail_out:
                for i in range(EVENTS):
                    key = "r" + str(i % KEYS)
                    value = rng.randrange(1_000_001)
                    event = {"k": key, "v": value}
                    line = json.dumps(event, separators=(",", ":")) + "\n"
                    all_out.write(line)
                    state[key] = value
                    if i == BASE_AT - 1:
                        write_json(snapshot_file, state)
                    elif i >= BASE_AT:
                        tail_out.write(line)
                        delta[key] = value

        build_seconds = time.perf_counter() - started
        expected = canonical_hash(state)
        # Delta is last-write-wins per key: repeated updates collapse.
        write_json(delta_file, delta)
        final_keys = len(state)
        delta_keys = len(delta)
        del state, delta

        full_state, full_seconds, full_peak = measured_restore(lambda: replay(full_log))
        full_ok = canonical_hash(full_state) == expected
        del full_state

        snap_state, snap_seconds, snap_peak = measured_restore(
            lambda: replay_tail(snapshot_file, tail_log)
        )
        snap_ok = canonical_hash(snap_state) == expected
        del snap_state

        delta_state, delta_seconds, delta_peak = measured_restore(
            lambda: apply_delta(snapshot_file, delta_file)
        )
        delta_ok = canonical_hash(delta_state) == expected
        del delta_state

        full_bytes = size(full_log)
        snapshot_plus_tail = size(snapshot_file) + size(tail_log)
        snapshot_plus_delta = size(snapshot_file) + size(delta_file)

        print("\n===== SANAD ZERO: EXPERIMENT 5 =====")
        print("Events:", EVENTS)
        print("Logical keys:", final_keys)
        print("Base checkpoint after events:", BASE_AT)
        print("Tail events:", EVENTS - BASE_AT)
        print("Keys represented in coalesced delta:", delta_keys)
        print("-----------------------------------")
        print("Build time:", round(build_seconds, 3), "seconds")
        print("Full replay:", round(full_seconds, 3), "seconds")
        print("Snapshot + tail replay:", round(snap_seconds, 3), "seconds")
        print("Snapshot + coalesced delta:", round(delta_seconds, 3), "seconds")
        print("-----------------------------------")
        print("Full log storage:", round(full_bytes / 1024 / 1024, 3), "MiB")
        print("Snapshot + tail storage:", round(snapshot_plus_tail / 1024 / 1024, 3), "MiB")
        print("Snapshot + delta storage:", round(snapshot_plus_delta / 1024 / 1024, 3), "MiB")
        print("Restore peak memory (full):", round(full_peak / 1024 / 1024, 2), "MiB")
        print("Restore peak memory (snapshot+tail):", round(snap_peak / 1024 / 1024, 2), "MiB")
        print("Restore peak memory (snapshot+delta):", round(delta_peak / 1024 / 1024, 2), "MiB")
        print("-----------------------------------")
        print("Full replay:", "PASS" if full_ok else "FAIL")
        print("Snapshot + tail:", "PASS" if snap_ok else "FAIL")
        print("Snapshot + delta:", "PASS" if delta_ok else "FAIL")
        print("EXPECTED SHA256:", expected)
        print("INTEGRITY:", "PASS" if full_ok and snap_ok and delta_ok else "FAIL")

        if not (full_ok and snap_ok and delta_ok):
            raise SystemExit("Integrity check failed")


if __name__ == "__main__":
    main()
