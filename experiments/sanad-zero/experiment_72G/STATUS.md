# Experiment 72G status

- Pinned Mbed TLS 3.6.4 static libraries linked into the freestanding i386 guest: PASS.
- Guest hardware entropy and RTC time initialized: PASS (inherited 72F gates).
- TLS 1.2 client handshake with the local test server: PASS.
- Server certificate chain verified against the embedded test CA: PASS.
- Hostname verification for `sanad.local`: PASS.
- Encrypted HTTP request sent from the guest and decrypted HTTPS response marker verified: PASS.
- Successful workflow: https://github.com/snforem-cpu/sanad-app/actions/runs/51942345378

## Scope and limitations

The TLS endpoint is a deterministic local server running on the GitHub Actions host and reached through QEMU user networking. This does not yet prove public Internet HTTPS or Appwrite connectivity. Negative certificate tests (wrong CA, hostname mismatch, expired certificate), public endpoint tests, and complete TCP conformance remain. This is not yet a replacement for Appwrite or a production backend.
