#!/usr/bin/env python3
"""Experiment 16: a deterministic, fuel-metered virtual compute core."""
import hashlib, json, time

def digest(x):
    return hashlib.sha256(json.dumps(x, sort_keys=True, separators=(",", ":")).encode()).hexdigest()

class TinyVM:
    # The VM has no filesystem, network, clock, randomness, or host callbacks.
    def run(self, program, fuel=1000):
        r = {}
        output = []
        used = 0
        pc = 0
        while pc < len(program):
            op = program[pc]
            used += 1
            if used > fuel:
                raise RuntimeError("FUEL_EXHAUSTED")
            code = op[0]
            if code == "CONST":
                r[op[1]] = int(op[2])
            elif code == "ADD":
                r[op[1]] = int(r[op[2]]) + int(r[op[3]])
            elif code == "MUL":
                r[op[1]] = int(r[op[2]]) * int(r[op[3]])
            elif code == "EMIT":
                output.append(r[op[1]])
            elif code == "HALT":
                return {"output": output, "fuel_used": used}
            else:
                raise ValueError("INVALID_OPCODE")
            pc += 1
        return {"output": output, "fuel_used": used}

def main():
    print("[16A] deterministic virtual machine")
    vm = TinyVM()
    program = [
        ("CONST","a",7), ("CONST","b",9), ("MUL","c","a","b"),
        ("CONST","d",13), ("ADD","e","c","d"), ("EMIT","e"), ("HALT",)
    ]
    baseline = vm.run(program)
    assert baseline["output"] == [76]
    outputs = [vm.run(program) for _ in range(10000)]
    assert all(x == baseline for x in outputs)
    print("PASS: 10,000 independent executions are identical")
    assert digest(outputs) == digest([baseline] * 10000)
    print("PASS: deterministic execution digest")
    try:
        vm.run([("CALL_HOST","network")])
        raise AssertionError("host call unexpectedly accepted")
    except ValueError as e:
        assert str(e) == "INVALID_OPCODE"
    print("PASS: unsupported host operation rejected")
    try:
        vm.run([("CONST","x",1)] * 100, fuel=10)
        raise AssertionError("fuel limit unexpectedly ignored")
    except RuntimeError as e:
        assert str(e) == "FUEL_EXHAUSTED"
    print("PASS: fuel limit stops unbounded execution")
    print("RESULT=PASS")
    print("LIMITATION=This VM still runs on a physical host CPU; it is a software execution model.")

if __name__ == "__main__":
    main()
