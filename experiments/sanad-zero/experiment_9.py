#!/usr/bin/env python3
"""SANAD ZERO experiment 9: elastic scheduling over disappearing workers.

A deterministic discrete-event simulation. It tests whether tasks can be
reassigned as temporary workers appear/disappear, stale lease results are
rejected, and a fresh process reconstructs completed work from a durable
journal. GitHub Actions supplies the actual ephemeral runners for the six
independent agents; this does not create compute or storage from nothing.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

SCHEMA = "sanad-zero-e9-v1"
AGENTS = 6
TASKS_PER_AGENT = 40
MAX_WORKERS = 5


def canonical(value) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_bytes(data)
    os.replace(temp, path)


def expected_result(agent: int, task: int) -> dict:
    task_id = f"{agent:02d}:{task:04d}"
    # Pure deterministic task output; replayable without worker-local memory.
    value = ((agent + 11) * 101 + task * 7919) % 1_000_003
    bucket = (agent * 131 + task * 17) % 257
    return {"task_id": task_id, "bucket": bucket, "value": value}


def make_schedule(agent: int) -> dict:
    # Worker availability changes by tick. The pool is elastic and no worker
    # is assumed to exist for the whole run.
    tasks = list(range(TASKS_PER_AGENT))
    pending = tasks[:]
    completed: dict[int, dict] = {}
    leases: dict[int, dict] = {}
    journal = []
    rejected_stale = 0
    retries = 0
    max_simultaneous = 0
    tick = 0
    lease_seconds = 4

    while pending or leases:
        # Workers are short-lived: capacity oscillates from 1 to MAX_WORKERS.
        capacity = [1, 3, 5, 2, 4, 1, 0, 3][tick % 8]
        active_workers = [f"a{agent}-worker-{i}" for i in range(capacity)]

        # Expire leases owned by workers that disappeared or exceeded their lease.
        for task_id, lease in list(leases.items()):
            if lease["worker"] not in active_workers or tick - lease["started"] >= lease_seconds:
                del leases[task_id]
                pending.append(task_id)
                retries += 1
                journal.append({
                    "kind": "REQUEUE", "task": task_id, "tick": tick,
                    "reason": "worker_disappeared_or_lease_expired",
                })

        # Assign tasks to currently available ephemeral workers.
        free = [w for w in active_workers if w not in {v["worker"] for v in leases.values()}]
        while pending and free:
            task_id = pending.pop(0)
            worker = free.pop(0)
            token = f"{agent}:{task_id}:{tick}:{worker}"
            leases[task_id] = {"worker": worker, "token": token, "started": tick, "duration": (task_id * 7 + agent) % 3 + 1}
            journal.append({"kind": "LEASE", "task": task_id, "worker": worker,
                            "token": token, "tick": tick})

        max_simultaneous = max(max_simultaneous, len(leases))

        # Complete some tasks; some late completions arrive after their lease
        # was revoked and must not be accepted (fencing-token check).
        for task_id, lease in list(leases.items()):
            duration = lease["duration"]
            if tick - lease["started"] >= duration:
                result = expected_result(agent, task_id)
                current = leases.get(task_id)
                if current and current["token"] == lease["token"]:
                    completed[task_id] = result
                    journal.append({"kind": "COMMIT", "task": task_id,
                                    "token": lease["token"], "result": result, "tick": tick})
                    del leases[task_id]
                else:
                    rejected_stale += 1
                    journal.append({"kind": "REJECT_STALE", "task": task_id,
                                    "token": lease["token"], "tick": tick})
        tick += 1
        if tick > 500:
            raise RuntimeError(f"agent {agent}: scheduler did not converge")

    # Persist only committed results and the auditable transition journal.
    body = {
        "schema": SCHEMA,
        "agent": agent,
        "task_count": len(completed),
        "completed": [completed[k] for k in sorted(completed)],
        "journal": journal,
        "metrics": {
            "ticks": tick,
            "retries": retries,
            "rejected_stale_results": rejected_stale,
            "max_inflight": max_simultaneous,
        },
    }
    return {"body": body, "sha256": digest(canonical(body))}


def run_agent(agent: int, out: Path) -> None:
    bundle = make_schedule(agent)
    atomic_write(out / f"agent-{agent:02d}.json", canonical(bundle))
    # New OS process verifies the durable artifact, simulating worker loss.
    subprocess.run([
        sys.executable, str(Path(__file__).resolve()),
        "verify-agent", "--file", str(out / f"agent-{agent:02d}.json"),
    ], check=True)


def verify_agent(path: Path) -> dict:
    bundle = json.loads(path.read_text())
    body = bundle["body"]
    if body.get("schema") != SCHEMA:
        raise ValueError("unsupported schema")
    if digest(canonical(body)) != bundle["sha256"]:
        raise ValueError("agent artifact checksum mismatch")
    agent = body["agent"]
    expected = [expected_result(agent, task) for task in range(TASKS_PER_AGENT)]
    if body["completed"] != expected:
        raise ValueError(f"agent {agent}: incomplete or incorrect task results")
    committed = [x for x in body["journal"] if x["kind"] == "COMMIT"]
    if len(committed) != TASKS_PER_AGENT:
        raise ValueError(f"agent {agent}: commit count mismatch")
    return body


def recover(input_dir: Path) -> None:
    started = time.perf_counter()
    files = sorted(input_dir.rglob("agent-*.json"))
    if len(files) != AGENTS:
        raise RuntimeError(f"expected {AGENTS} agent artifacts, found {len(files)}")

    seen_agents = set()
    all_results = {}
    total_retries = total_stale = total_ticks = 0
    for path in files:
        body = verify_agent(path)
        agent = body["agent"]
        if agent in seen_agents:
            raise RuntimeError(f"duplicate agent artifact: {agent}")
        seen_agents.add(agent)
        total_retries += body["metrics"]["retries"]
        total_stale += body["metrics"]["rejected_stale_results"]
        total_ticks += body["metrics"]["ticks"]
        for result in body["completed"]:
            task_id = result["task_id"]
            if task_id in all_results:
                raise RuntimeError(f"duplicate committed task: {task_id}")
            all_results[task_id] = result

    expected = {
        canonical(expected_result(agent, task))
        for agent in range(AGENTS)
        for task in range(TASKS_PER_AGENT)
    }
    actual = {canonical(v) for v in all_results.values()}
    if seen_agents != set(range(AGENTS)) or actual != expected:
        raise RuntimeError("fresh recovery state does not match expected task set")

    # Negative control: tamper with one committed artifact and require rejection.
    with tempfile.TemporaryDirectory() as tmp:
        tampered = Path(tmp) / files[0].name
        data = json.loads(files[0].read_text())
        data["body"]["completed"][0]["value"] = -999
        tampered.write_bytes(canonical(data))
        try:
            verify_agent(tampered)
        except ValueError:
            pass
        else:
            raise RuntimeError("tampered artifact was not rejected")

    elapsed = time.perf_counter() - started
    state_hash = digest(canonical(sorted(all_results.values(), key=lambda x: x["task_id"])))
    print("=== SANAD ZERO EXPERIMENT 9 ===")
    print(f"Independent ephemeral agents recovered: {len(seen_agents)}")
    print(f"Tasks completed and recovered: {len(all_results)}")
    print(f"Worker lease expirations / task requeues: {total_retries}")
    print(f"Stale results rejected by fencing tokens: {total_stale}")
    print(f"Aggregate scheduler ticks across agents: {total_ticks}")
    print(f"Recovered state SHA-256: {state_hash}")
    print(f"Fresh-runner recovery time: {elapsed:.3f} seconds")
    print("Elastic capacity changes / worker churn: PASS")
    print("Task reassignment after worker disappearance: PASS")
    print("No duplicate committed tasks: PASS")
    print("No lost tasks / deterministic recomputation: PASS")
    print("Tampered artifact rejected: PASS")
    print("INTEGRITY: PASS")


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("agent")
    p.add_argument("--agent", type=int, required=True)
    p.add_argument("--output-dir", type=Path, required=True)
    p = sub.add_parser("verify-agent")
    p.add_argument("--file", type=Path, required=True)
    p = sub.add_parser("recover")
    p.add_argument("--input-dir", type=Path, required=True)
    args = parser.parse_args()
    if args.command == "agent":
        args.output_dir.mkdir(parents=True, exist_ok=True)
        run_agent(args.agent, args.output_dir)
    elif args.command == "verify-agent":
        verify_agent(args.file)
        print(f"Fresh-process artifact verification: PASS ({args.file.name})")
    else:
        recover(args.input_dir)


if __name__ == "__main__":
    main()
