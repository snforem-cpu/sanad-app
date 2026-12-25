#!/usr/bin/env python3
"""SANAD ZERO experiment 7: short-lived workers and clean-room recovery."""
import argparse, gzip, hashlib, json, random, time, tracemalloc
from pathlib import Path

SEED = 7312026
SHARDS = 16
EVENTS_PER_SHARD = 62500
KEYS_PER_SHARD = 4096

def canonical_digest(state):
    h = hashlib.sha256()
    for key in sorted(state):
        h.update(key.encode()); h.update(b"\0")
        h.update(str(state[key]).encode()); h.update(b"\n")
    return h.hexdigest()

def build_shard_state(shard):
    rng = random.Random(SEED + shard)
    state = {}
    for seq in range(EVENTS_PER_SHARD):
        key_id = rng.randrange(KEYS_PER_SHARD)
        state[f"s{shard:02d}:k{key_id:05d}"] = shard * EVENTS_PER_SHARD + seq
    return state

def worker(shard, out_dir):
    out = Path(out_dir); out.mkdir(parents=True, exist_ok=True)
    tracemalloc.start(); started = time.perf_counter()
    state = build_shard_state(shard); state_hash = canonical_digest(state)
    data_path = out / f"shard-{shard:02d}.jsonl.gz"
    with gzip.open(data_path, "wt", encoding="utf-8", newline="\n", compresslevel=6) as f:
        for key in sorted(state):
            f.write(json.dumps([key, state[key]], separators=(",", ":")) + "\n")
    elapsed = time.perf_counter() - started
    _, peak = tracemalloc.get_traced_memory(); tracemalloc.stop()
    file_hash = hashlib.sha256(data_path.read_bytes()).hexdigest()
    manifest = {
        "shard": shard, "events": EVENTS_PER_SHARD, "keys": len(state),
        "state_sha256": state_hash, "file": data_path.name,
        "file_sha256": file_hash, "compressed_bytes": data_path.stat().st_size,
        "worker_seconds": round(elapsed, 6),
        "peak_memory_mib": round(peak / (1024 * 1024), 4)
    }
    (out / f"shard-{shard:02d}.manifest.json").write_text(
        json.dumps(manifest, sort_keys=True, indent=2), encoding="utf-8")
    print(json.dumps(manifest, sort_keys=True))

def recover(input_dir):
    root = Path(input_dir); tracemalloc.start(); started = time.perf_counter()
    combined = {}; total_events = 0; total_bytes = 0; shard_hashes = []
    for shard in range(SHARDS):
        mp = root / f"shard-{shard:02d}.manifest.json"
        dp = root / f"shard-{shard:02d}.jsonl.gz"
        if not mp.exists() or not dp.exists():
            raise RuntimeError(f"Missing artifact for shard {shard}")
        manifest = json.loads(mp.read_text(encoding="utf-8"))
        if hashlib.sha256(dp.read_bytes()).hexdigest() != manifest["file_sha256"]:
            raise RuntimeError(f"File checksum mismatch: shard {shard}")
        shard_state = {}
        with gzip.open(dp, "rt", encoding="utf-8") as f:
            for line in f:
                key, value = json.loads(line)
                if key in shard_state: raise RuntimeError(f"Duplicate key: {key}")
                shard_state[key] = value
        digest = canonical_digest(shard_state)
        if digest != manifest["state_sha256"]:
            raise RuntimeError(f"State checksum mismatch: shard {shard}")
        # Recompute from the deterministic input in this fresh runner.
        if build_shard_state(shard) != shard_state:
            raise RuntimeError(f"Independent recomputation mismatch: shard {shard}")
        if set(combined).intersection(shard_state):
            raise RuntimeError(f"Cross-shard key collision: shard {shard}")
        combined.update(shard_state); total_events += manifest["events"]
        total_bytes += dp.stat().st_size; shard_hashes.append(digest)
    global_hash = canonical_digest(combined)
    manifest_set_hash = canonical_digest({f"shard:{i:02d}": shard_hashes[i] for i in range(SHARDS)})
    elapsed = time.perf_counter() - started
    _, peak = tracemalloc.get_traced_memory(); tracemalloc.stop()
    report = {
        "experiment": 7, "architecture": "16 short-lived workers + fresh recovery job",
        "workers": SHARDS, "events_recovered": total_events, "keys_recovered": len(combined),
        "artifact_payload_mib": round(total_bytes / (1024 * 1024), 4),
        "recovery_seconds": round(elapsed, 6),
        "recovery_peak_memory_mib": round(peak / (1024 * 1024), 4),
        "global_state_sha256": global_hash, "manifest_set_sha256": manifest_set_hash,
        "checks": {"all_artifacts_present": "PASS", "all_file_sha256": "PASS",
                   "all_state_sha256": "PASS", "independent_recomputation": "PASS",
                   "no_cross_shard_collisions": "PASS", "fresh_process_recovery": "PASS"},
        "integrity": "PASS"
    }
    print("=== SANAD ZERO EXPERIMENT 7 RESULTS ===")
    print(json.dumps(report, indent=2, sort_keys=True))
    Path("experiment-7-recovery-report.json").write_text(json.dumps(report, indent=2, sort_keys=True))

def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="mode", required=True)
    w = sub.add_parser("worker"); w.add_argument("--shard", type=int, required=True); w.add_argument("--out", default="out")
    r = sub.add_parser("recover"); r.add_argument("--input-dir", default="artifacts")
    args = parser.parse_args()
    if args.mode == "worker":
        if not 0 <= args.shard < SHARDS: raise SystemExit("shard must be 0..15")
        worker(args.shard, args.out)
    else: recover(args.input_dir)

if __name__ == "__main__": main()

# Trigger workflow after adding the workflow definition.
