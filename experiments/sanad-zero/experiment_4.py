import json
import hashlib
import time
import random
import os
import tempfile
import tracemalloc

class ZeroDatabase:
    def __init__(self, interval=10000):
        self.state = {}
        self.events = []
        self.snapshots = []
        self.interval = interval

    def add(self, event):
        self.events.append(event)
        self.state[event["id"]] = event["value"]

    def create_snapshot(self):
        self.snapshots.append({
            "position": len(self.events),
            "state": self.state.copy()
        })

    def restore_full(self):
        state = {}
        for event in self.events:
            state[event["id"]] = event["value"]
        return state

    def restore_snapshot(self):
        if not self.snapshots:
            return self.restore_full()

        snap = self.snapshots[-1]
        state = snap["state"].copy()

        for event in self.events[snap["position"]:]:
            state[event["id"]] = event["value"]

        return state

def fingerprint(state):
    data = json.dumps(
        state, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")
    return hashlib.sha256(data).hexdigest()

def run_test(count=1_000_000):
    random.seed(42)
    db = ZeroDatabase(interval=10000)

    tracemalloc.start()
    start = time.perf_counter()

    for i in range(count - 10000):
        db.add({
            "id": f"record-{i % 100000}",
            "value": random.randint(0, 1000000)
        })

    db.create_snapshot()

    for i in range(count - 10000, count):
        db.add({
            "id": f"record-{i % 100000}",
            "value": random.randint(0, 1000000)
        })

    build_time = time.perf_counter() - start
    expected_hash = fingerprint(db.state)

    start = time.perf_counter()
    full = db.restore_full()
    full_time = time.perf_counter() - start

    start = time.perf_counter()
    restored = db.restore_snapshot()
    snapshot_time = time.perf_counter() - start

    full_ok = fingerprint(full) == expected_hash
    snapshot_ok = fingerprint(restored) == expected_hash

    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, "database.json")

        with open(path, "w", encoding="utf-8") as f:
            json.dump({
                "events": db.events,
                "snapshot": db.snapshots[-1]
            }, f)

        with open(path, "r", encoding="utf-8") as f:
            saved = json.load(f)

        restarted = ZeroDatabase()
        restarted.events = saved["events"]
        restarted.snapshots = [saved["snapshot"]]

        after_restart = restarted.restore_snapshot()
        restart_ok = fingerprint(after_restart) == expected_hash

        file_size = os.path.getsize(path)

    current, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    print("\\n===== SANAD ZERO: EXPERIMENT 4 =====")
    print("Events:", len(db.events))
    print("Snapshot position:", db.snapshots[-1]["position"])
    print("Events after snapshot:",
          len(db.events) - db.snapshots[-1]["position"])
    print("-----------------------------------")
    print("Build time:", round(build_time, 3), "seconds")
    print("Full restore:", round(full_time, 3), "seconds")
    print("Snapshot restore:", round(snapshot_time, 3), "seconds")
    print("-----------------------------------")
    print("Full restoration:", "PASS" if full_ok else "FAIL")
    print("Snapshot restoration:", "PASS" if snapshot_ok else "FAIL")
    print("Restart restoration:", "PASS" if restart_ok else "FAIL")
    print("-----------------------------------")
    print("Storage file:", round(file_size / 1024 / 1024, 2), "MB")
    print("Peak memory:", round(peak / 1024 / 1024, 2), "MB")
    print("-----------------------------------")
    print("INTEGRITY:",
          "PASS" if full_ok and snapshot_ok and restart_ok else "FAIL")

if __name__ == "__main__":
    run_test()
print("SANAD ZERO TEST FINISHED")
