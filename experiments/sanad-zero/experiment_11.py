#!/usr/bin/env python3
"""SANAD ZERO experiment 11: verified compaction before source deletion.\n\nThe destructive step is gated by a full checksum and state-digest round trip.\n"""
import argparse, gzip, hashlib, json, shutil, tempfile, time
from pathlib import Path
SCHEMA="sanad-zero-e11-v1"; WORKERS=8; ITEMS=128; TOTAL=WORKERS*ITEMS; PARTS=16

def enc(x): return json.dumps(x,sort_keys=True,separators=(",",":")).encode()
def sha(b): return hashlib.sha256(b).hexdigest()
def events(n):
    u,p,c=f"user-{n:05d}",f"post-{n:05d}",f"comment-{n:05d}"
    return [{"t":"U","id":u,"name":f"member{n:05d}"},{"t":"P","id":p,"u":u,"v":f"Post {n}"},{"t":"C","id":c,"p":p,"u":u,"v":f"Reply {n}"},{"t":"L","p":p,"u":u}]
def shard(uid): return int(sha(uid.encode())[:8],16)%PARTS

def worker(w,out):
    if not 0<=w<WORKERS: raise ValueError("worker out of range")
    start=w*ITEMS; ev=[e for n in range(start,start+ITEMS) for e in events(n)]
    raw=enc({"schema":SCHEMA,"worker":w,"start":start,"events":ev})
    out.mkdir(parents=True,exist_ok=True); (out/f"worker-{w:02d}.json").write_bytes(raw)
    (out/f"worker-{w:02d}.sha256").write_text(sha(raw)+"\n")

def load_events(folder):
    files=sorted(folder.glob("worker-*.json"))
    if len(files)!=WORKERS: raise RuntimeError(f"expected {WORKERS} segments, got {len(files)}")
    result=[]; seen=set()
    for f in files:
        raw=f.read_bytes()
        if f.with_suffix(".sha256").read_text().strip()!=sha(raw): raise RuntimeError("source checksum mismatch")
        o=json.loads(raw); w=o["worker"]
        if o["schema"]!=SCHEMA or w in seen or o["start"]!=w*ITEMS: raise RuntimeError("invalid segment")
        expected=[e for n in range(w*ITEMS,(w+1)*ITEMS) for e in events(n)]
        if o["events"]!=expected: raise RuntimeError("source content mismatch")
        seen.add(w); result.extend(o["events"])
    if seen!=set(range(WORKERS)) or len(result)!=TOTAL*4: raise RuntimeError("source coverage mismatch")
    return result

def replay(ev):
    s={"users":{},"posts":{},"comments":{},"likes":[]}
    for e in ev:
        if e["t"]=="U": s["users"][e["id"]]={"name":e["name"]}
        elif e["t"]=="P":
            if e["u"] not in s["users"]: raise RuntimeError("post missing user")
            s["posts"][e["id"]]={"u":e["u"],"v":e["v"]}
        elif e["t"]=="C":
            if e["p"] not in s["posts"]: raise RuntimeError("comment missing post")
            s["comments"][e["id"]]={"p":e["p"],"u":e["u"],"v":e["v"]}
        elif e["t"]=="L":
            if e["p"] not in s["posts"] or e["u"] not in s["users"]: raise RuntimeError("like missing reference")
            s["likes"].append([e["p"],e["u"]])
    if not all(len(s[k])==TOTAL for k in s): raise RuntimeError("replay count mismatch")
    return s

def recover(folder):
    mr=(folder/"manifest.json").read_bytes()
    if (folder/"manifest.sha256").read_text().strip()!=sha(mr): raise RuntimeError("manifest checksum mismatch")
    m=json.loads(mr)
    if m["schema"]!=SCHEMA or len(m["shards"])!=PARTS: raise RuntimeError("invalid manifest")
    s={"users":{},"posts":{},"comments":{},"likes":[]}
    for ent in m["shards"]:
        blob=(folder/ent["file"]).read_bytes()
        if sha(blob)!=ent["sha256"]: raise RuntimeError("partition checksum mismatch")
        part=json.loads(gzip.decompress(blob))
        if part["partition"]!=ent["partition"]: raise RuntimeError("partition identity mismatch")
        for k in ("users","posts","comments"):
            for key,val in part[k].items():
                if key in s[k]: raise RuntimeError("duplicate key across partitions")
                s[k][key]=val
        s["likes"].extend(part["likes"])
    if not all(len(s[k])==TOTAL for k in s): raise RuntimeError("snapshot counts mismatch")
    # Likes are an unordered set semantically; normalize their order across shards.
    s["likes"].sort()
    if sha(enc(s))!=m["state_sha256"]: raise RuntimeError("state digest mismatch")
    return s

def compact(source,target):
    started=time.perf_counter(); ev=load_events(source); state=replay(ev); state_sha=sha(enc(state))
    target.mkdir(parents=True,exist_ok=True); entries=[]
    for i in range(PARTS):
        part={"partition":i,"users":{},"posts":{},"comments":{},"likes":[]}
        for uid,v in state["users"].items():
            if shard(uid)==i: part["users"][uid]=v
        for pid,v in state["posts"].items():
            if shard(v["u"])==i: part["posts"][pid]=v
        for cid,v in state["comments"].items():
            if shard(v["u"])==i: part["comments"][cid]=v
        part["likes"]=[x for x in state["likes"] if shard(x[1])==i]
        blob=gzip.compress(enc(part),compresslevel=9,mtime=0); name=f"partition-{i:02d}.json.gz"
        (target/name).write_bytes(blob); entries.append({"partition":i,"file":name,"sha256":sha(blob),"bytes":len(blob)})
    manifest=enc({"schema":SCHEMA,"shards":entries,"state_sha256":state_sha})
    (target/"manifest.json").write_bytes(manifest); (target/"manifest.sha256").write_text(sha(manifest)+"\n")
    # Destructive cleanup is permitted only after full reconstruction and digest equality.
    if sha(enc(recover(target)))!=state_sha: raise RuntimeError("compaction verification failed")
    originals=list(source.glob("worker-*"))
    if len(originals)!=WORKERS*2: raise RuntimeError("unexpected source file count")
    for f in originals: f.unlink()
    if list(source.glob("worker-*")): raise RuntimeError("source deletion incomplete")
    print("=== SANAD ZERO EXPERIMENT 11 / COMPACTION ===")
    print(f"Source events replayed: {len(ev)}")
    print(f"Users/posts/comments/likes: {TOTAL}/{TOTAL}/{TOTAL}/{TOTAL}")
    print(f"Verified compressed partitions: {PARTS}")
    print(f"Compacted snapshot bytes: {sum(x['bytes'] for x in entries)}")
    print(f"State SHA-256: {state_sha}")
    print("Partition checksums verified before deletion: PASS")
    print("Compacted state equals source replay: PASS")
    print("Original source segments deleted after verification: PASS")
    print(f"Compaction and deletion time: {time.perf_counter()-started:.3f} seconds")
    print("COMPACTION: PASS")

def cold(folder):
    started=time.perf_counter()
    if list(folder.glob("worker-*")): raise RuntimeError("raw segments unexpectedly present")
    s=recover(folder)
    with tempfile.TemporaryDirectory() as tmp:
        damaged=Path(tmp); shutil.copytree(folder,damaged,dirs_exist_ok=True)
        f=next(damaged.glob("partition-*.json.gz")); b=bytearray(f.read_bytes()); b[-1]^=1; f.write_bytes(b)
        try: recover(damaged)
        except (RuntimeError,OSError,EOFError): pass
        else: raise RuntimeError("corrupt partition accepted")
    print("=== SANAD ZERO EXPERIMENT 11 / COLD RECOVERY ===")
    print(f"Fresh-runner partitions: {PARTS}")
    print(f"Users/posts/comments/likes: {len(s['users'])}/{len(s['posts'])}/{len(s['comments'])}/{len(s['likes'])}")
    print(f"Compacted-only recovery time: {time.perf_counter()-started:.3f} seconds")
    print("Recovery without original event segments: PASS")
    print("Recovered state matches manifest: PASS")
    print("Corrupted partition rejected: PASS")
    print("INTEGRITY: PASS")

def main():
    p=argparse.ArgumentParser(); sub=p.add_subparsers(dest="cmd",required=True)
    w=sub.add_parser("worker"); w.add_argument("--worker",type=int,required=True); w.add_argument("--output-dir",type=Path,required=True)
    c=sub.add_parser("compact"); c.add_argument("--input-dir",type=Path,required=True); c.add_argument("--output-dir",type=Path,required=True)
    r=sub.add_parser("recover"); r.add_argument("--input-dir",type=Path,required=True)
    a=p.parse_args()
    if a.cmd=="worker": worker(a.worker,a.output_dir)
    elif a.cmd=="compact": compact(a.input_dir,a.output_dir)
    else: cold(a.input_dir)
if __name__=="__main__": main()
