# SANAD kernel-owned domain store

This experiment adds a persistent domain-record layer above the SANAD block fabric and append-only object store. It is independent of Appwrite and is intended to become the storage service used by the kernel API.

## Implemented in this branch

- Typed records for accounts, profiles, posts, comments, answers, reactions, messages, notifications, and media metadata.
- Stable logical record IDs. Updating a record appends a new immutable version; the newest valid version is authoritative.
- Owner checks for reads and writes, with an explicit public-read flag.
- Tombstone deletion so deleted records stay deleted after remount.
- Payload and header checksums.
- Listing by record type and logical ID cursor.
- Reuses the object store's persistent replay after reboot; there is no fixed record-count table.

## Current constraints

- This is a storage/domain API, not yet wired into the HTTP listener or the live SANAD frontend.
- The object store is append-only. Tombstones do not reclaim old sectors yet.
- Lookup and listing currently scan the object log; there is no persistent B-tree/index, so this is not yet suitable for million-user traffic.
- Callers supply scratch memory. A record must fit in the caller's scratch buffer plus the 44-byte envelope.
- Media records currently mean metadata records; upload streaming, chunking, thumbnails, and delivery are not implemented here.
- No concurrency control, multi-core locking, replication, or crash-safe compaction yet.
- Do not merge this experiment into production or switch the live frontend to it until the HTTP integration and end-to-end tests pass.

## Test coverage added

The domain_store_test.c test checks public/private visibility, owner enforcement, update versioning, deletion tombstones, listing, and remount recovery. The block-device workflow now compiles and runs this test alongside the lower storage tests.
