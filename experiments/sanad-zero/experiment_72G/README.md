# Experiment 72G — TLS handshake and HTTPS over SANAD TCP

This stage connects the freestanding SANAD guest to a deterministic TLS 1.2 server on the GitHub Actions runner using the guest TCP transport. Mbed TLS uses the hardware entropy callback, RTC time conversion, an embedded test CA trust anchor, required certificate verification, and hostname validation for `sanad.local`. The guest sends an encrypted HTTP request and verifies the decrypted response marker.

The local runner server is a test endpoint only. A successful result does not establish public Internet HTTPS, Appwrite API compatibility, production clock trust, full TCP conformance, or Appwrite replacement readiness.
