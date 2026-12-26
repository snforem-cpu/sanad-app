# SANAD Zero — Experiment 72B: freestanding integration and entropy gate

This gate is deliberately fail-closed. It prepares and audits the Mbed TLS integration boundary; it does not claim that TLS runs in the guest.

## What this stage verifies
- Rebuilds the pinned Mbed TLS 3.6.4 static archives for i386 using the 72A configuration.
- Compiles a freestanding entropy-provider contract against the pinned public headers.
- Verifies the contract reports `MBEDTLS_ERR_ENTROPY_SOURCE_FAILED` and never emits bytes when no trusted entropy source has been installed.
- Inventories undefined symbols in each archive so libc/platform dependencies are visible before attempting a guest link.
- Rechecks that the Experiment 71 kernel still builds.

## Security decision
There is currently no verified hardware or platform entropy source implemented for SANAD Zero. The adapter therefore fails closed. It does not use timestamps, counters, uninitialized memory, a deterministic PRNG, or an assumed RDRAND instruction. No TLS handshake may be attempted until a real entropy source is implemented, feature-checked, tested, and reviewed for the target environment.

## Not proven
This is not an Mbed TLS guest link, TLS handshake, TCP stream implementation, certificate validation, HTTPS request, or Appwrite replacement. Undefined-symbol inventory is an audit aid, not proof that all dependencies are resolved. The 72C TCP stream gate and a separately verified entropy implementation remain prerequisites for 72D.

## Next
- 72C: reliable TCP stream transport (sequence validation, reassembly, retransmission, bounded buffers and window handling).
- Entropy implementation: secure source plus fail-closed health/error behavior.
- 72D: guest TLS handshake with SNI and strict CA, hostname and validity verification.
- 72E: HTTPS response verification, then an isolated Appwrite API probe.
