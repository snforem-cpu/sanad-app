# SANAD Zero — Experiment 72A: TLS library cross-build gate

This is a prerequisite gate, not an HTTPS success claim.

## Scope
- Pin upstream Mbed TLS to the immutable `mbedtls-3.6.4` release tag.
- Cross-compile its static crypto, X.509 and TLS libraries for the same 32-bit x86 target used by the SANAD Zero guest.
- Keep the existing Experiment 71 guest kernel buildable.
- Record the resulting archive formats and exported TLS/X.509 symbols.

## Explicitly not proven here
This gate does not link Mbed TLS into the guest, provide a secure entropy source, implement a reliable TCP byte stream, perform a TLS handshake, validate a certificate/hostname, or make an HTTPS request. Those require separate verified stages. No weak PRNG, disabled certificate verification, or self-signed trust bypass is acceptable.

## Next gates
72B: secure entropy provider and freestanding platform/memory hooks.
72C: TCP stream adapter with sequence validation, retransmission and bounded reassembly.
72D: guest-side TLS handshake with SNI, trusted CA chain, hostname and validity checks.
72E: HTTPS response verification, then a separately scoped Appwrite API probe.
