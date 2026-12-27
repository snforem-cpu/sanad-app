# SANAD: Horizontal Scalability and Storage Architecture

Status: architecture specification for the experimental branch. This document is not a claim that clustering, replication, or million-user capacity has been implemented or load-tested.

## Product objective

SANAD must not have artificial product limits such as a fixed maximum number of users, posts, messages, comments, notifications, or media objects. Capacity must grow by adding storage and compute nodes. "Unlimited" is treated as an engineering objective of no hard-coded application quota; physical capacity, bandwidth, failure domains, and operating cost remain finite.

The current kernel/API experiment is a proof of core primitives, not a production deployment architecture. It must not be exposed as a public multi-million-user service in its present form.

## Current architectural blockers

The inspected `experiment_72J/kernel.c` currently has:
- ATA PIO access using 28-bit LBA task-file registers and single-sector operations.
- Fixed API record area beginning at LBA 2000 with `API_MAX_RECORDS = 512`.
- API records with a 484-byte payload.
- A small fixed allocator bitmap (32 blocks) used by an earlier storage experiment.
- A single request-at-a-time TCP server loop, request buffer around 1 KiB, response buffer 1.2 KiB.
- Eight in-memory authentication session slots.
- File metadata and data structures whose current test implementation is limited to two owners and two file IDs.

These are experimental limits and must be removed or replaced before scale claims are made.

## Target architecture

### 1. Storage abstraction and block layer

Introduce a block-device interface independent of ATA:
- Device discovery and capacity reporting.
- 64-bit logical block addresses and explicit device geometry/capabilities.
- Multi-sector reads/writes, bounded DMA where supported, and a safe fallback path.
- Device identifiers so metadata can refer to more than one disk.
- Timeouts, retries, error reporting, flush/barrier semantics, and health state.

The allocator must use an on-disk extent/bitmap tree with 64-bit block addresses and hierarchical summaries. Metadata updates must be journaled or copy-on-write with checksums and generation numbers. Recovery must be deterministic after power loss. Free-space metadata must itself be extensible; no single fixed bitmap or fixed-size in-memory array may represent the whole volume.

### 2. Object and record storage

Store variable-length records and media as immutable or append-oriented objects:
- User, post, comment, answer, reaction, follow, message, and notification records have stable 64-bit identifiers.
- Large bodies and attachments live outside metadata records.
- Objects are split into bounded chunks; reads and writes stream chunks without buffering a whole video or large file in RAM.
- Per-object metadata includes owner, visibility, length, content type, checksum, creation version, and deletion/tombstone state.
- Quotas, if ever introduced, are configurable policy controls, not compile-time storage ceilings.

### 3. Indexes and query model

Build persistent indexes rather than scanning every record:
- Unique username index.
- User-to-post and timeline indexes.
- Post-to-comment/answer/reaction indexes.
- User-to-notification and conversation indexes.
- Media ownership and reference indexes.

All list endpoints use cursor pagination with stable ordering. Feed and notification reads must be bounded by page size. No request may scan the complete database as its normal path.

### 4. Horizontal partitioning

Partition data by stable key ranges or a hash of user ID:
- Each shard owns a range of users and their primary records.
- Indexes identify the owning shard.
- Rebalancing moves shard ranges without changing public IDs.
- Hot users, popular posts, and global discovery indexes require separate load distribution and caching strategies.

The API layer must be stateless across requests. Authentication/session state must be verifiable across nodes using signed, expiring credentials or a shared revocation mechanism; a fixed eight-entry RAM-only session table is not acceptable.

### 5. Replication and recovery

For durable user data:
- Replicate shard writes across independent failure domains.
- Define write acknowledgement only after the configured durability policy is met.
- Use a documented consensus/leader or quorum protocol for metadata ownership and membership.
- Detect stale replicas and provide repair/rebuild workflows.
- Backups and restore drills are mandatory; replication alone is not a backup.

Do not invent a bespoke consensus protocol inside the first kernel iteration. Implement and verify the storage and node interfaces first, then select a well-reviewed replication design.

### 6. Media pipeline

Media upload must be resumable and chunked:
- Validate type, declared size, actual size, and ownership.
- Stream chunks to object storage with per-chunk and whole-object checksums.
- Support upload sessions, retry, cancellation, and garbage collection of abandoned uploads.
- Serve media through bounded range reads and access checks.
- Store thumbnails/transcodes as derived objects; never embed binary media in a post JSON record.

### 7. Network and service boundary

The current synchronous TCP listener is a test harness, not a scalable edge server. Before public deployment:
- Add bounded concurrent connection handling, backpressure, timeouts, and request limits.
- Separate network ingress from storage execution.
- Support TLS with certificate validation and renewal strategy.
- Add rate limiting, abuse controls, observability, and health/readiness checks.
- Keep the public API contract stable while internal nodes are added or replaced.

## Implementation sequence and acceptance gates

1. **Block device v2:** capacity discovery, 64-bit LBA, multi-sector I/O, device abstraction, fault injection tests.
2. **Extensible volume allocator:** hierarchical free-space index, 64-bit extents, journal/COW metadata, crash-recovery and fragmentation tests over a disk image substantially larger than the current 16 MiB test image.
3. **Object store:** variable-size chunked objects, streaming reads/writes, checksums, ownership/ACL, deletion and garbage collection.
4. **Persistent indexes:** bounded cursor queries for users, feeds, comments, answers, messages, and notifications; verify query work does not grow linearly with total record count for indexed access.
5. **API service:** request concurrency, pagination, resumable media upload, stable API responses, authentication usable across multiple nodes.
6. **Multi-node cluster:** shard placement, replication, failover, rebalancing, repair, backup and restore.
7. **Application migration:** switch the existing SANAD frontend to the new API only after endpoint parity and end-to-end tests; do not alter the production site during experiments.
8. **Capacity validation:** benchmark on documented hardware with realistic read/write mixes, concurrent users, media traffic, failure injection, and sustained tests. Publish measured throughput, latency, storage growth, and tested user-equivalent workload. Do not equate registered accounts with concurrent active users.

## Non-negotiable correctness rules

- Never report a successful write until the durability policy has actually completed.
- Never trust client-supplied owner IDs; derive identity from verified credentials.
- Never allow one user's object, media, message, or notification to be read by another without an explicit visibility rule.
- Never claim "millions of users" from a unit test or synthetic record-count benchmark alone.
- Never deploy experimental storage migrations to the live SANAD app without explicit approval and a tested rollback.
