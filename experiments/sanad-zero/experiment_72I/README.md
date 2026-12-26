# Experiment 72I — public Appwrite HTTPS probe from the guest

This stage resolves the Appwrite Cloud hostname in CI, verifies the presented public certificate chain against the matching system root, embeds only that root certificate and the resolved IPv4 address, then connects from the freestanding QEMU guest using the SANAD TCP transport and Mbed TLS.

The guest performs TLS 1.2 with SNI and hostname verification for `fra.cloud.appwrite.io`, sends an unauthenticated `GET /v1/account` request with the known public project ID, and expects the Appwrite API to reject the missing user session with HTTP 401 or 403. This proves the guest reached the real Appwrite API over verified HTTPS; it does not authenticate a user or modify project data.

The workflow fails closed if the public chain cannot be verified or the guest cannot validate the certificate. No API key or other secret is embedded.
