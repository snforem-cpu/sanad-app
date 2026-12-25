#!/usr/bin/env python3
"""Experiment 18: reconstruct a runnable environment from a declarative manifest."""
import hashlib, json, os, subprocess, sys, tempfile
from pathlib import Path

def canonical(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":")).encode()
def sha(b):
    return hashlib.sha256(b).hexdigest()
def require(ok, msg):
    if not ok: raise AssertionError(msg)
    print("PASS:", msg)

def main():
    print("[18] Declarative environment reconstruction")
    source_files = {
        "app/main.py": "from core.runtime import run\nprint(run({'seed': 41}))\n",
        "core/runtime.py": "def run(state):\n    return {'value': state['seed'] * 2 + 1}\n",
        "config/runtime.json": json.dumps({"runtime":"sanad-vm-demo","version":1,"entrypoint":"app/main.py"},sort_keys=True)+"\n"
    }
    manifest = {"format":1,"files":[]}
    for path, text in sorted(source_files.items()):
        raw = text.encode()
        manifest["files"].append({"path":path,"sha256":sha(raw),"size":len(raw)})
    manifest_bytes = canonical(manifest)
    # Simulate a portable bundle containing only the manifest and file payloads.
    bundle = {"manifest":manifest_bytes.hex(),"payloads":{p:t.encode().hex() for p,t in source_files.items()}}
    with tempfile.TemporaryDirectory(prefix="sanad18-") as tmp:
        root = Path(tmp)
        bundle_path = root / "bundle.json"
        bundle_path.write_bytes(canonical(bundle))
        decoded = json.loads(bundle_path.read_bytes())
        rebuilt_manifest = json.loads(bytes.fromhex(decoded["manifest"]))
        target = root / "fresh-runtime"
        target.mkdir()
        for item in rebuilt_manifest["files"]:
            raw = bytes.fromhex(decoded["payloads"][item["path"]])
            require(sha(raw) == item["sha256"], f"source integrity: {item['path']}")
            require(len(raw) == item["size"], f"source size: {item['path']}")
            out = target / item["path"]
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(raw)
        env = dict(os.environ)
        env["PYTHONPATH"] = str(target)
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        run = subprocess.run([sys.executable, str(target/"app/main.py")],capture_output=True,text=True,env=env,check=True)
        require(run.stdout.strip() == "{'value': 83}", "fresh environment executes rebuilt entrypoint")
        # Rebuild again into another empty directory and compare tree digest.
        second = root / "second-runtime"
        second.mkdir()
        for item in rebuilt_manifest["files"]:
            out = second / item["path"]
            out.parent.mkdir(parents=True,exist_ok=True)
            out.write_bytes(bytes.fromhex(decoded["payloads"][item["path"]]))
        tree1 = [(p.relative_to(target).as_posix(),sha(p.read_bytes())) for p in sorted(target.rglob("*")) if p.is_file()]
        tree2 = [(p.relative_to(second).as_posix(),sha(p.read_bytes())) for p in sorted(second.rglob("*")) if p.is_file()]
        require(tree1 == tree2, "two clean reconstructions are byte-identical")
        tampered = dict(decoded["payloads"])
        tampered["core/runtime.py"] = tampered["core/runtime.py"][:-2] + "00"
        bad = bytes.fromhex(tampered["core/runtime.py"])
        require(sha(bad) != next(x["sha256"] for x in rebuilt_manifest["files"] if x["path"]=="core/runtime.py"),
                "tampered source rejected by manifest digest")
    print("FILES_REBUILT=3")
    print("RESULT=PASS")
    print("LIMITATION=The interpreter and CPU are supplied by the host; only the application environment is reconstructed.")

if __name__ == "__main__":
    main()
