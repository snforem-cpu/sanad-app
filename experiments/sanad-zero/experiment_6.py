#!/usr/bin/env python3
"""SANAD ZERO experiment 6: adaptive coalescing + partitioned lazy restore.

Synthetic benchmark only. It tests whether repeated updates can be compacted,
and whether a client can restore just one partition instead of loading all data.
All durable artifacts are written to temporary files and read back after build.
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
BASE_AT = 800_000
SHARDS = 64
SEED = 20261225


def shard_for(key):
    # Stable partitioning; no process-randomized Python hash().
    n = int(key[1:])
    return n % SHARDS


def digest_state(state):
    h = hashlib.sha256()
    for key in sorted(state):
        h.update(key.encode())
        h.update(b"\0")
        h.update(str(state[key]).encode("ascii"))
        h.update(b"\n")
    return h.hexdigest()


def write_snapshot_shards(folder, state):
    handles = []
    try:
        for shard in range(SHARDS):
            handles.append(gzip.open(os.path.join(folder, f"base-{shard:02d}.jsonl.gz"),
                                     "wt", encoding="utf-8", compresslevel=6))
        for key, value in state.items():
            shard = shard_for(key)
            handles[shard].write(json.dumps([key, value], separators=(",", ":")) + "\n")
    finally:
        for handle in handles:
            handle.close()


def write_delta_shards(folder, delta):
    handles = []
    try:
        for shard in range(SHARDS):
            handles.append(gzip.open(os.path.join(folder, f"delta-{shard:02d}.jsonl.gz"),
                                     "wt", encoding="utf-8", compresslevel=6))
        for key, value in delta.items():
            shard = shard_for(key)
            handles[shard].write(json.dumps([key, value], separators=(",", ":")) + "\n")
    finally:
        for handle in handles:
            handle.close()


def read_shard(folder, prefix, shard, state=None):
    if state is None:
        state = {}
    path = os.path.join(folder, f"{prefix}-{shard:02d}.jsonl.gz")
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        for line in stream:
            key, value = json.loads(line)
            state[key] = value
    return state


def replay_full(path):
    state = {}
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        for line in stream:
            key, value = json.loads(line)
            state[key] = value
    return state


def restore_all_shards(folder):
    state = {}
    for shard in range(SHARDS):
        read_shard(folder, "base", shard, state)
        read_shard(folder, "delta", shard, state)
    return state


def measure(fn):
    tracemalloc.start()
    tracemalloc.reset_peak()
    started = time.perf_counter()
    result = fn()
    elapsed = time.perf_counter() - started
    current, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    return result, elapsed, peak


def directory_bytes(folder):
    return sum(os.path.getsize(os.path.join(folder, name))
               for name in os.listdir(folder) if os.path.isfile(os.path.join(folder, name)))


def main():
    rng = random.Random(SEED)
    with tempfile.TemporaryDirectory(prefix="sanad-zero-6-") as folder:
        log_path = os.path.join(folder, "events.jsonl.gz")
        state = {}
        delta = {}
        started = time.perf_counter()

        with gzip.open(log_path, "wt", encoding="utf-8", compresslevel=6) as log:
            for i in range(EVENTS):
                # 90% of updates target the same 10% hot keys.
                if rng.random() < 0.90:
                    key_num = rng.randrange(KEYS // 10)
                else:
                    key_num = rng.randrange(KEYS)
                key = "r" + str(key_num)
                value = rng.randrange(1_000_001)
                log.write(json.dumps([key, value], separators=(",", ":")) + "\n")
                state[key] = value

                if i == BASE_AT - 1:
                    write_snapshot_shards(folder, state)
                elif i >= BASE_AT:
                    delta[key] = value

        build_seconds = time.perf_counter() - started
        expected_hash = digest_state(state)
        final_key_count = len(state)
        delta_key_count = len(delta)
        del state

        write_delta_shards(folder, delta)
        del delta

        # Simulate a fresh process: every restore reads only persisted files.
        full_state, full_seconds, full_peak = measure(lambda: replay_full(log_path))
        full_ok = digest_state(full_state) == expected_hash
        del full_state

        all_state, all_seconds, all_peak = measure(lambda: restore_all_shards(folder))
        all_ok = digest_state(all_state) == expected_hash
        del all_state

        target_shard = 7
        lazy_state, lazy_seconds, lazy_peak = measure(
            lambda: read_shard(folder, "delta", target_shard,
                               read_shard(folder, "base", target_shard))
        )
        lazy_expected = {}
        # Independently derive expected target shard from complete log.
        with gzip.open(log_path, "rt", encoding="utf-8") as stream:
            for line in stream:
                key, value = json.loads(line)
                if shard_for(key) == target_shard:
                    lazy_expected[key] = value
        lazy_ok = lazy_state == lazy_expected
        lazy_count = len(lazy_state)
        del lazy_state, lazy_expected

        total_bytes = directory_bytes(folder)
        log_bytes = os.path.getsize(log_path)
        shard_bytes = total_bytes - log_bytes
        print("\n===== SANAD ZERO: EXPERIMENT 6 =====")
        print("Events:", EVENTS)
        print("Logical keys in final state:", final_key_count)
        print("Base checkpoint after events:", BASE_AT)
        print("Events after checkpoint:", EVENTS - BASE_AT)
        print("Unique keys in coalesced delta:", delta_key_count)
        print("Partitions:", SHARDS)
        print("-----------------------------------")
        print("Build + checkpoint time:", round(build_seconds, 3), "seconds")
        print("Full event replay:", round(full_seconds, 3), "seconds")
        print("All partition restore:", round(all_seconds, 3), "seconds")
        print("One partition lazy restore:", round(lazy_seconds, 3), "seconds")
        print("-----------------------------------")
        print("Compressed event log:", round(log_bytes / 1024 / 1024, 3), "MiB")
        print("Partitioned base + delta:", round(shard_bytes / 1024 / 1024, 3), "MiB")
        print("Total persisted files:", round(total_bytes / 1024 / 1024, 3), "MiB")
        print("Peak memory full replay:", round(full_peak / 1024 / 1024, 2), "MiB")
        print("Peak memory all partitions:", round(all_peak / 1024 / 1024, 2), "MiB")
        print("Peak memory one partition:", round(lazy_peak / 1024 / 1024, 2), "MiB")
        print("Keys loaded from one partition:", lazy_count)
        print("-----------------------------------")
        print("Full replay integrity:", "PASS" if full_ok else "FAIL")
        print("All partitions integrity:", "PASS" if all_ok else "FAIL")
        print("Lazy partition integrity:", "PASS" if lazy_ok else "FAIL")
        print("EXPECTED SHA256:", expected_hash)
        print("INTEGRITY:", "PASS" if full_ok and all_ok and lazy_ok else "FAIL")
        if not (full_ok and all_ok and lazy_ok):
            raise SystemExit("Integrity check failed")


if __name__ == "__main__":
    main()
