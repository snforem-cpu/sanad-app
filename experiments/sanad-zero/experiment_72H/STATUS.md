# Experiment 72H status

- Positive TLS 1.2 handshake and encrypted HTTPS response: PASS.
- Wrong CA certificate rejected with an unknown-CA alert: PASS.
- Hostname mismatch rejected with a bad-certificate alert: PASS.
- Expired certificate rejected with a certificate-expired alert: PASS.
- All four test servers accepted the guest connections.
- Successful workflow: https://github.com/snforem-cpu/sanad-app/actions/runs/51942891080

These tests ran against controlled local TLS servers in QEMU/GitHub Actions. They establish correct behavior for the tested certificate failures but do not yet establish public Internet HTTPS or Appwrite API access.
