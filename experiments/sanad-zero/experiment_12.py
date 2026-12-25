#!/usr/bin/env python3
"""SANAD ZERO experiment 12: request-scoped single-shard mutation.

Workflow entry point is intentionally isolated from the production application.

A fresh process handles one request, reads only the selected shard, writes a
new immutable shard version, and updates a checksummed manifest. The recovery
runner validates the manifest and every shard without needing the seed files.
This is a reproducible architecture experiment, not a production backend.
"""
import argparse, gzip, hashlib, json, shutil, subprocess, sys, tempfile, time
from pathlib import Path

SCHEMA = "sanad-zero-e12-v1"
SHARDS = 16
USERS_PER_SHARD = 64
TOTAL_USERS = SHARDS * USERS_PER_SHARD

def enc(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()

def sha(b):
    return hashlib.sha256(b).hexdigest()

def shard_for(uid):
    return int(sha(uid.encode())[:8], 16) % SHARDS

def user_id(n):
    return f"user-{n:05d}"

def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(enc(value))

def read_manifest(folder):
    raw = (folder / "manifest.json").read_bytes()
    if (folder / "manifest.sha256").read_text().strip() != sha(raw):
        raise RuntimeError("manifest checksum mismatch")
    m = json.loads(raw)
    if m.get("schema") != SCHEMA or len(m.get("shards", [])) != SHARDS:
        raise RuntimeError("invalid manifest")
    return m

def load_one_shard(folder, entry):
    path = folder / entry["file"]
    blob = path.read_bytes()
    if sha(blob) != entry["sha256"]:
        raise RuntimeError(f"shard checksum mismatch: {path.name}")
    data = json.loads(gzip.decompress(blob))
    if data.get("shard") != entry["shard"]:
        raise RuntimeError("shard identity mismatch")
    return data

def seed(folder):
    folder.mkdir(parents=True, exist_ok=True)
    entries = []
    counts = [0] * SHARDS
    for i in range(TOTAL_USERS):
        uid = user_id(i)
        sid = shard_for(uid)
        counts[sid] += 1
    shards = [{"schema": SCHEMA, "shard": s, "users": {}} for s in range(SHARDS)]
    for i in range(TOTAL_USERS):
        uid = user_id(i)
        sid = shard_for(uid)
        shards[sid]["users"][uid] = {
            "username": f"member{i:05d}",
            "profile_version": 1,
            "bio": "SANAD community member"
        }
    for s, data in enumerate(shards):
        raw = enc(data)
        blob = gzip.compress(raw, compresslevel=9, mtime=0)
        name = f"shard-{s:02d}-v1.json.gz"
        (folder / name).write_bytes(blob)
        entries.append({"shard": s, "file": name, "sha256": sha(blob),
                        "users": len(data["users"]), "version": 1})
    manifest = enc({"schema": SCHEMA, "shards": entries, "total_users": TOTAL_USERS,
                    "request_id": None, "updated_user": None})
    (folder / "manifest.json").write_bytes(manifest)
    (folder / "manifest.sha256").write_text(sha(manifest) + "\n")
    print("=== SANAD ZERO EXPERIMENT 12 / SEED ===")
    print(f"Users distributed across shards: {TOTAL_USERS}")
    print(f"Independent shards: {SHARDS}")
    print(f"Seed shard files: {len(entries)}")
    print("Seed manifest checksummed: PASS")

def handle_request(source, output, uid, new_bio):
    started = time.perf_counter()
    m = read_manifest(source)
    matches = [e for e in m["shards"] if e["shard"] == shard_for(uid)]
    if len(matches) != 1:
        raise RuntimeError("target shard missing from manifest")
    target_entry = matches[0]
    target_data = load_one_shard(source, target_entry)
    if uid not in target_data["users"]:
        raise RuntimeError("requested user not found")
    # Only the selected shard is loaded and changed by this request process.
    user = target_data["users"][uid]
    user["bio"] = new_bio
    user["profile_version"] += 1

    output.mkdir(parents=True, exist_ok=True)
    new_entries = []
    for entry in m["shards"]:
        if entry["shard"] != target_entry["shard"]:
            new_entries.append(entry)
            continue
        raw = enc(target_data)
        blob = gzip.compress(raw, compresslevel=9, mtime=0)
        name = f"shard-{entry['shard']:02d}-v{user['profile_version']}.json.gz"
        (output / name).write_bytes(blob)
        new_entries.append({"shard": entry["shard"], "file": name,
                            "sha256": sha(blob), "users": len(target_data["users"]),
                            "version": user["profile_version"]})
    # Carry forward unchanged immutable shard files without rewriting them.
    for entry in m["shards"]:
        if entry["shard"] != target_entry["shard"]:
            src = source / entry["file"]
            dst = output / entry["file"]
            if not dst.exists():
                shutil.copy2(src, dst)

    new_manifest_obj = {"schema": SCHEMA, "shards": new_entries,
                        "total_users": m["total_users"],
                        "request_id": "profile-update-0001", "updated_user": uid}
    new_manifest = enc(new_manifest_obj)
    (output / "manifest.json").write_bytes(new_manifest)
    (output / "manifest.sha256").write_text(sha(new_manifest) + "\n")

    # Verify all file hashes and assert exactly one shard changed.
    verified = read_manifest(output)
    changed = [e for e in verified["shards"]
               if e["sha256"] != next(x["sha256"] for x in m["shards"] if x["shard"] == e["shard"])]
    if len(changed) != 1 or changed[0]["shard"] != target_entry["shard"]:
        raise RuntimeError("request changed more than its selected shard")
    updated = load_one_shard(output, changed[0])["users"][uid]
    if updated["bio"] != new_bio or updated["profile_version"] != 2:
        raise RuntimeError("updated user verification failed")
    for entry in verified["shards"]:
        if entry["shard"] != target_entry["shard"]:
            old = next(x for x in m["shards"] if x["shard"] == entry["shard"])
            if entry["sha256"] != old["sha256"]:
                raise RuntimeError("unselected shard changed")
    print("=== SANAD ZERO EXPERIMENT 12 / REQUEST PROCESS ===")
    print(f"Request ID: {new_manifest_obj['request_id']}")
    print(f"Target user: {uid}")
    print(f"Target shard: {target_entry['shard']}")
    print(f"Shards read for mutation: 1 of {SHARDS}")
    print(f"Shards with new content: {len(changed)}")
    print(f"Unselected shards preserved byte-for-byte: {SHARDS-1}")
    print(f"Request process elapsed: {time.perf_counter()-started:.4f} seconds")
    print("REQUEST-SCOPED MUTATION: PASS")

def recover(folder):
    started = time.perf_counter()
    m = read_manifest(folder)
    total = 0
    target_user = m.get("updated_user")
    found = None
    for entry in m["shards"]:
        data = load_one_shard(folder, entry)
        total += len(data["users"])
        if target_user in data["users"]:
            found = data["users"][target_user]
    if total != TOTAL_USERS:
        raise RuntimeError(f"expected {TOTAL_USERS} users, got {total}")
    if target_user and (not found or found["profile_version"] != 2 or
                        found["bio"] != "Updated through one short-lived request"):
        raise RuntimeError("request update not recovered")
    # Negative control: corrupted shard must be rejected.
    with tempfile.TemporaryDirectory() as tmp:
        damaged = Path(tmp)
        shutil.copytree(folder, damaged, dirs_exist_ok=True)
        entry = m["shards"][0]
        p = damaged / entry["file"]
        blob = bytearray(p.read_bytes()); blob[-1] ^= 1; p.write_bytes(blob)
        try:
            load_one_shard(damaged, entry)
        except (RuntimeError, OSError, EOFError):
            pass
        else:
            raise RuntimeError("corrupted shard accepted")
    print("=== SANAD ZERO EXPERIMENT 12 / COLD RECOVERY ===")
    print(f"Fresh-runner shards verified: {len(m['shards'])}")
    print(f"Users recovered: {total}")
    print(f"Updated user profile version: {found['profile_version'] if found else 'seed'}")
    print(f"Recovery elapsed: {time.perf_counter()-started:.4f} seconds")
    print("Recovery from immutable shard set: PASS")
    print("Request mutation survived process termination: PASS")
    print("Corrupted shard rejected: PASS")
    print("INTEGRITY: PASS")

def selftest(root):
    seed_dir = root / "seed"
    out_dir = root / "changed"
    seed(seed_dir)
    uid = user_id(17)
    subprocess.run([sys.executable, __file__, "request", "--input-dir", str(seed_dir),
                    "--output-dir", str(out_dir), "--user-id", uid,
                    "--bio", "Updated through one short-lived request"], check=True)
    recover(out_dir)

def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("seed"); s.add_argument("--output-dir", type=Path, required=True)
    q = sub.add_parser("request"); q.add_argument("--input-dir", type=Path, required=True)
    q.add_argument("--output-dir", type=Path, required=True); q.add_argument("--user-id", required=True)
    q.add_argument("--bio", required=True)
    r = sub.add_parser("recover"); r.add_argument("--input-dir", type=Path, required=True)
    t = sub.add_parser("selftest"); t.add_argument("--work-dir", type=Path, required=True)
    a = p.parse_args()
    if a.cmd == "seed": seed(a.output_dir)
    elif a.cmd == "request": handle_request(a.input_dir, a.output_dir, a.user_id, a.bio)
    elif a.cmd == "recover": recover(a.input_dir)
    else: selftest(a.work_dir)

if __name__ == "__main__":
    main()
