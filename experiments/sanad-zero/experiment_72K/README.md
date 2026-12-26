# Experiment 72K — SANAD identity and authorization primitives

This experiment adds a portable identity foundation for the kernel API:
- PBKDF2-HMAC-SHA256 password derivation through the pinned Mbed TLS crypto library (210,000 iterations for account records).
- Random per-user salts and 256-bit session tokens supplied by an injected cryptographic random source.
- Strict username/password input bounds, constant-time password-hash and token comparisons, session expiry, and resource-owner checks.
- Fail-closed behavior when the random source or password KDF fails.

The test program validates a published PBKDF2-HMAC-SHA256 test vector and positive/negative identity and authorization cases.

**Scope boundary:** this is a tested identity primitive module, not yet wired into the 72J HTTP routes or ATA account/session persistence. Until those integrations and network-level tests pass, 72J's anonymous post API remains a prototype and must not be exposed as a public service. The next integration work must persist account records, authenticate each request, bind post ownership to the authenticated user, and persist/revoke sessions safely.
