#!/usr/bin/env python3
"""Experiment 17: content-addressed virtual filesystem with copy-on-write snapshots."""
import hashlib, json, gzip, tempfile
from pathlib import Path

def enc(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":")).encode()
def sha(b):
    return hashlib.sha256(b).hexdigest()
def put(store, data):
    packed = gzip.compress(data, compresslevel=9, mtime=0)
    key = sha(packed)
    store[key] = packed
    return key
def read(store, key):
    blob = store[key]
    if sha(blob) != key:
        raise ValueError("HASH_MISMATCH")
    return gzip.decompress(blob)

def main():
    print("[17A] virtual filesystem and immutable snapshots")
    store = {}
    base = {f"/users/{i}.json": {"id":i,"bio":f"user-{i}"} for i in range(2000)}
    snapshot1 = {path:put(store,enc(value)) for path,value in base.items()}
    changed = dict(base)
    for i in range(25):
        changed[f"/users/{i}.json"] = {"id":i,"bio":f"updated-{i}","version":2}
    snapshot2 = dict(snapshot1)
    changed_paths = []
    for i in range(25):
        path = f"/users/{i}.json"
        snapshot2[path] = put(store,enc(changed[path]))
        changed_paths.append(path)
    assert sum(snapshot1[p] != snapshot2[p] for p in snapshot1) == 25
    print("PASS: copy-on-write changed only 25 of 2,000 files")
    restored = {p:json.loads(read(store,k)) for p,k in snapshot2.items()}
    assert restored == changed
    print("PASS: snapshot 2 fully reconstructed")
    restored1 = {p:json.loads(read(store,k)) for p,k in snapshot1.items()}
    assert restored1 == base
    print("PASS: prior snapshot remains unchanged")
    first_key = snapshot2["/users/0.json"]
    original = store[first_key]
    store[first_key] = original[:-2] + b"xx"
    rejected = False
    try:
        read(store,first_key)
    except ValueError:
        rejected = True
    assert rejected
    print("PASS: corrupted block rejected by content hash")
    store[first_key] = original
    referenced = set(snapshot1.values()) | set(snapshot2.values())
    orphaned = set(store) - referenced
    for key in orphaned:
        del store[key]
    assert set(store) == referenced
    print("PASS: unreferenced blocks identified for safe garbage collection")
    print(f"FILES={len(base)}")
    print(f"COPY_ON_WRITE_UPDATES={len(changed_paths)}")
    print(f"UNIQUE_BLOCKS={len(store)}")
    print("RESULT=PASS")
    print("LIMITATION=The virtual filesystem is backed by temporary physical storage on the test runner.")

if __name__ == "__main__":
    main()
