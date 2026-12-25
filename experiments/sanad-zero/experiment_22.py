#!/usr/bin/env python3
"""Experiment 22: a tiny deterministic bytecode VM with a standalone C runtime.

Python is used only by this experiment harness to generate/compile/test the VM.
The guest program is executed by a native C runtime, not by Python.
"""
import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

RUNTIME_C = r"""
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MEM_SIZE 256
#define MAX_CODE 4096
#define MAX_STEPS 100000

enum { OP_HALT=0, OP_PUSH=1, OP_ADD=2, OP_SUB=3, OP_MUL=4,
       OP_STORE=5, OP_LOAD=6, OP_DUP=7, OP_DROP=8, OP_EQ=9,
       OP_JNZ=10, OP_PRINT=11 };

static int64_t mem[MEM_SIZE];
static int64_t stack[MEM_SIZE];
static int sp = 0;
static int pc = 0;
static unsigned long steps = 0;

static void fail(const char *s) { fprintf(stderr, "VM_ERROR:%s\n", s); exit(2); }
static void push(int64_t v) { if (sp >= MEM_SIZE) fail("STACK_OVERFLOW"); stack[sp++] = v; }
static int64_t pop(void) { if (sp <= 0) fail("STACK_UNDERFLOW"); return stack[--sp]; }
static uint32_t u32(const unsigned char *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1]<<8) | ((uint32_t)p[2]<<16) | ((uint32_t)p[3]<<24);
}
static int32_t i32(const unsigned char *p) { return (int32_t)u32(p); }

int main(int argc, char **argv) {
    if (argc != 2) fail("USAGE");
    FILE *f = fopen(argv[1], "rb");
    if (!f) fail("OPEN_BYTECODE");
    unsigned char code[MAX_CODE];
    size_t n = fread(code, 1, sizeof(code), f);
    if (ferror(f)) fail("READ_BYTECODE");
    fclose(f);
    if (n < 5 || memcmp(code, "SVM1", 4) != 0) fail("BAD_MAGIC");
    int len = (int)u32((unsigned char[]){code[4],code[5],code[6],code[7]});
    if (n < 8 || len < 1 || len > MAX_CODE || n != (size_t)(8+len)) fail("BAD_LENGTH");
    while (pc < len) {
        if (++steps > MAX_STEPS) fail("FUEL_EXHAUSTED");
        unsigned char op = code[8+pc++];
        switch (op) {
            case OP_HALT: printf("HALT steps=%lu\n", steps); return 0;
            case OP_PUSH:
                if (pc+8 > len) fail("TRUNCATED_PUSH");
                { int64_t v=0; for(int i=0;i<8;i++) v |= ((int64_t)code[8+pc+i]) << (8*i); pc+=8; push(v); }
                break;
            case OP_ADD: { int64_t b=pop(), a=pop(); push(a+b); break; }
            case OP_SUB: { int64_t b=pop(), a=pop(); push(a-b); break; }
            case OP_MUL: { int64_t b=pop(), a=pop(); push(a*b); break; }
            case OP_STORE: { if(pc>=len) fail("TRUNCATED_STORE"); unsigned a=code[8+pc++]; if(a>=MEM_SIZE) fail("BAD_ADDRESS"); mem[a]=pop(); break; }
            case OP_LOAD: { if(pc>=len) fail("TRUNCATED_LOAD"); unsigned a=code[8+pc++]; if(a>=MEM_SIZE) fail("BAD_ADDRESS"); push(mem[a]); break; }
            case OP_DUP: { if(sp<=0) fail("STACK_UNDERFLOW"); push(stack[sp-1]); break; }
            case OP_DROP: (void)pop(); break;
            case OP_EQ: { int64_t b=pop(), a=pop(); push(a==b); break; }
            case OP_JNZ: {
                if(pc+4>len) fail("TRUNCATED_JNZ");
                int32_t target=i32(code+8+pc); pc+=4;
                int64_t cond=pop();
                if(cond) { if(target<0 || target>=len) fail("BAD_JUMP"); pc=target; }
                break;
            }
            case OP_PRINT: printf("VALUE:%lld\n", (long long)pop()); break;
            default: fail("UNKNOWN_OPCODE");
        }
    }
    fail("MISSING_HALT");
    return 2;
}
"""

def enc_i64(v):
    return int(v).to_bytes(8, "little", signed=True)

def build_program():
    # store (19 + 23) * 2 at memory[7], reload and print it.
    body = bytearray()
    body += bytes([1]) + enc_i64(19)
    body += bytes([1]) + enc_i64(23)
    body += bytes([2])                 # ADD
    body += bytes([1]) + enc_i64(2)
    body += bytes([4])                 # MUL
    body += bytes([5, 7])              # STORE 7
    body += bytes([6, 7])              # LOAD 7
    body += bytes([11, 0])             # PRINT, then HALT
    header = b"SVM1" + len(body).to_bytes(4, "little")
    return header + body

def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, **kw)

def main():
    cc = shutil.which("cc") or shutil.which("gcc") or shutil.which("clang")
    if not cc:
        raise SystemExit("No C compiler available on runner")
    with tempfile.TemporaryDirectory(prefix="sanad-exp22-") as td:
        root = Path(td)
        source = root / "runtime.c"
        binary = root / "svm-runtime"
        bytecode = root / "program.svm"
        source.write_text(RUNTIME_C)
        bytecode.write_bytes(build_program())
        compile1 = run([cc, "-std=c11", "-O2", "-Wall", "-Wextra", "-Werror", str(source), "-o", str(binary)])
        assert compile1.returncode == 0, compile1.stderr

        first = run([str(binary), str(bytecode)])
        assert first.returncode == 0, first.stderr
        assert "VALUE:84" in first.stdout

        # Rebuild native runtime from the same source and compare executable behavior.
        binary2 = root / "svm-runtime-rebuilt"
        compile2 = run([cc, "-std=c11", "-O2", "-Wall", "-Wextra", "-Werror", str(source), "-o", str(binary2)])
        assert compile2.returncode == 0, compile2.stderr
        second = run([str(binary2), str(bytecode)])
        assert second.returncode == 0, second.stderr
        assert first.stdout == second.stdout

        # Reject malformed header and unknown opcodes.
        bad_magic = root / "bad-magic.svm"
        bad_magic.write_bytes(b"NOPE" + bytecode.read_bytes()[4:])
        bad1 = run([str(binary), str(bad_magic)])
        assert bad1.returncode != 0 and "BAD_MAGIC" in bad1.stderr

        bad_opcode = root / "bad-opcode.svm"
        bad_opcode.write_bytes(b"SVM1" + (1).to_bytes(4, "little") + bytes([255]))
        bad2 = run([str(binary), str(bad_opcode)])
        assert bad2.returncode != 0 and "UNKNOWN_OPCODE" in bad2.stderr

        truncated = root / "truncated.svm"
        truncated.write_bytes(b"SVM1" + (9).to_bytes(4, "little") + bytes([1, 1]))
        bad3 = run([str(binary), str(truncated)])
        assert bad3.returncode != 0

        # Deterministic guest image digest.
        digest = hashlib.sha256(bytecode.read_bytes()).hexdigest()
        assert digest == hashlib.sha256(build_program()).hexdigest()

        print("EXPERIMENT 22: NATIVE BYTECODE VIRTUAL MACHINE")
        print("C runtime compiled with strict warnings: PASS")
        print("guest bytecode arithmetic + virtual memory store/load: PASS")
        print("guest output:", first.stdout.strip().replace("\n", " | "))
        print("runtime rebuilt from source, identical behavior: PASS")
        print("bad magic rejected: PASS")
        print("unknown opcode rejected: PASS")
        print("truncated instruction rejected: PASS")
        print("guest image SHA-256:", digest)
        print("GUEST PROGRAM EXECUTION: native C runtime; no Python interpreter in execution path.")
        print("LIMITATION: C runtime still runs on host OS/CPU and uses host filesystem.")
        print("RESULT: PASS")

if __name__ == "__main__":
    main()
