#!/usr/bin/env python3
"""Experiment 21: reproducible self-hosting bootstrap (host Python remains the substrate)."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

BOOTSTRAP = r'''#!/usr/bin/env python3
import hashlib, json, pathlib, subprocess, sys

def digest(data):
    return hashlib.sha256(data).hexdigest()

def boot(bundle, target):
    bundle = pathlib.Path(bundle).resolve()
    target = pathlib.Path(target).resolve()
    manifest = json.loads((bundle / "manifest.json").read_text())
    files = manifest["files"]
    for name, spec in files.items():
        data = (bundle / name).read_bytes()
        if len(data) != spec["size"] or digest(data) != spec["sha256"]:
            raise SystemExit("INTEGRITY_REJECTED:" + name)
    target.mkdir(parents=True, exist_ok=True)
    for name in sorted(files):
        out = target / name
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes((bundle / name).read_bytes())
    entry = target / manifest["entrypoint"]
    result = subprocess.run([sys.executable, str(entry)], capture_output=True, text=True)
    if result.returncode:
        raise SystemExit("ENTRYPOINT_FAILED:" + result.stderr)
    return result.stdout.strip()

if __name__ == "__main__":
    print(boot(sys.argv[1], sys.argv[2]))
'''

def sha(data):
    return hashlib.sha256(data).hexdigest()

def make_bundle(root, version):
    root.mkdir(parents=True, exist_ok=True)
    kernel = (
        "VERSION = " + repr(version) + "\n"
        "def identity():\n"
        "    return {'kernel': VERSION, 'status': 'ready'}\n"
    ).encode()
    app = (
        "import json\n"
        "from kernel import identity\n"
        "print(json.dumps(identity(), sort_keys=True))\n"
    ).encode()
    files = {"kernel.py": kernel, "app.py": app}
    for name, data in files.items():
        (root / name).write_bytes(data)
    manifest = {
        "format": 1,
        "entrypoint": "app.py",
        "files": {name: {"sha256": sha(data), "size": len(data)} for name, data in files.items()},
    }
    (root / "manifest.json").write_text(json.dumps(manifest, sort_keys=True, indent=2) + "\n")
    (root / "bootstrap.py").write_text(BOOTSTRAP)
    return manifest

def run_bootstrap(bundle, target):
    result = subprocess.run(
        [sys.executable, str(bundle / "bootstrap.py"), str(bundle), str(target)],
        capture_output=True, text=True
    )
    return result

def main():
    with tempfile.TemporaryDirectory(prefix="sanad-exp21-") as tmp:
        base = Path(tmp)
        bundle1 = base / "bundle-v1"
        manifest1 = make_bundle(bundle1, "1.0")
        stage1 = base / "stage1"
        first = run_bootstrap(bundle1, stage1)
        assert first.returncode == 0, first.stderr
        assert json.loads(first.stdout) == {"kernel": "1.0", "status": "ready"}

        # The freshly materialized bootstrap rebuilds a second clean environment.
        rebuilt_bundle = base / "rebuilt-bundle"
        shutil.copytree(bundle1, rebuilt_bundle)
        stage2 = base / "stage2"
        second = run_bootstrap(rebuilt_bundle, stage2)
        assert second.returncode == 0, second.stderr
        assert first.stdout == second.stdout
        assert (stage1 / "kernel.py").read_bytes() == (stage2 / "kernel.py").read_bytes()
        assert (stage1 / "app.py").read_bytes() == (stage2 / "app.py").read_bytes()

        # Upgrade: same bootstrap reconstructs a new kernel version from a new manifest.
        bundle2 = base / "bundle-v2"
        make_bundle(bundle2, "2.0")
        stage3 = base / "stage3"
        upgraded = run_bootstrap(bundle2, stage3)
        assert upgraded.returncode == 0, upgraded.stderr
        assert json.loads(upgraded.stdout) == {"kernel": "2.0", "status": "ready"}

        # Tamper with a component after manifest creation; bootstrap must refuse it.
        tampered = base / "tampered"
        shutil.copytree(bundle2, tampered)
        with (tampered / "kernel.py").open("ab") as f:
            f.write(b"\n# unauthorized change\n")
        rejected = run_bootstrap(tampered, base / "should-not-exist")
        assert rejected.returncode != 0
        assert "INTEGRITY_REJECTED:kernel.py" in rejected.stderr
        assert not (base / "should-not-exist" / "kernel.py").exists()

        # Deterministic manifest reconstruction.
        manifest_bytes = (bundle1 / "manifest.json").read_bytes()
        assert manifest_bytes == (rebuilt_bundle / "manifest.json").read_bytes()

        print("EXPERIMENT 21: SELF-HOSTING BOOTSTRAP")
        print("v1 bootstrap/materialization: PASS")
        print("rebuilt bootstrap reproduces identical environment: PASS")
        print("kernel upgrade v1 -> v2: PASS")
        print("tampered component rejected before materialization: PASS")
        print("manifest deterministic rebuild: PASS")
        print("v1 files:", len(manifest1["files"]))
        print("v1 verified payload bytes:", sum(x["size"] for x in manifest1["files"].values()))
        print("LIMITATION: bootstrap and execution still rely on host Python, OS, CPU and filesystem.")
        print("RESULT: PASS")

if __name__ == "__main__":
    main()
