# Experiment 72J — SANAD Core API with ATA persistence

A kernel-side REST API proof of concept on TCP port 8080. It exposes:
- `GET /health`
- `POST /v1/posts` (stores the JSON request body in an append-only ATA record sector)
- `GET /v1/posts/{id}` (reads the stored JSON body)

The API uses double-copy metadata at LBA 1800/1801 and fixed-size checksummed records beginning at LBA 2000. The workflow runs the kernel, creates a post, reads it back, cold-reboots QEMU with the same disk image, then reads the same post again.

This is an early kernel API/database proof, not an Appwrite-compatible backend, not TLS server deployment, and not production-ready authentication, permissions, concurrency, media storage or messaging.

The dedicated workflow compiles this kernel and exercises the API through QEMU, including a cold reboot with the same ATA disk image.
