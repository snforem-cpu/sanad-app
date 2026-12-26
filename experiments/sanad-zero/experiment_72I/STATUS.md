# Experiment 72I status

- Public DNS resolution for `fra.cloud.appwrite.io`: PASS.
- Host-side OpenSSL verification of the live certificate chain against the matching system root: PASS.
- Root trust anchor identified: Starfield Root Certificate Authority - G2.
- Guest QEMU network path through RTL8139 and the gateway: PASS.
- Guest TLS 1.2 handshake to Appwrite Cloud with SNI and hostname verification: PASS.
- Guest verified the Appwrite server certificate chain: PASS.
- Guest sent `GET /v1/account` with the active SANAD project ID `6b2d2fbc00318dc7526e`.
- Appwrite returned `HTTP/1.1 401 Unauthorized`, as expected without a user session: PASS.
- The older project ID `6b263b09001dc986c50a` returned HTTP 404; repository source `src/lib/appwrite.ts` identifies `6b2d2fbc00318dc7526e` as the active project.
- Successful workflow: https://github.com/snforem-cpu/sanad-app/actions/runs/51943804674

This proves the SANAD guest can reach the real Appwrite REST API over publicly trusted HTTPS and receive the expected authentication boundary. It does not yet replace Appwrite or provide a complete independent SANAD backend.
