# Experiment 79 — ZERO-COMPUTE boundary gate

## Purpose

This is a falsification/boundary test, not a claim that software can execute without physical computation.

It asks a measurable question about the current SANAD prototype:

> After the QEMU kernel and the local web process have both stopped, does the SANAD API still answer a fresh request?

## Procedure

1. Run the existing 72J integration test, which starts SANAD inside QEMU and verifies ATA persistence and browser-to-kernel requests.
2. The 72J test terminates QEMU and the Next.js test process before its step exits.
3. A separate Actions step checks for a remaining QEMU process and a listener on TCP port 18080.
4. It attempts a fresh TCP connection to the former API endpoint.
5. Expected boundary result: connection refused and no listener.

## Interpretation

- If the endpoint answers after QEMU and the web process are gone, identify the remaining process; this is not evidence of zero computation.
- If the endpoint refuses the connection, this confirms that the current prototype does not continue serving requests after its execution process stops.
- GitHub Actions itself runs on physical compute. The runner is a test instrument, not a zero-compute implementation.
- This experiment cannot prove execution of a real service with no physical computing device anywhere. It will not label an unavailable endpoint as a successful running service.

## Pass criterion

Pass only when no QEMU process remains, no process listens on TCP 18080, and a new connection attempt is refused.

A pass means **SANAD stopped when its compute process stopped**. It is not a pass for the literal zero-compute objective.
