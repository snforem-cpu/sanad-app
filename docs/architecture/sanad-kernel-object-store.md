# SANAD Kernel Object Store — Experiment 73

## Implemented in this branch

The object store is a persistent append-only object log layered over the expandable block fabric.

- Uses 64-bit logical sector positions supplied by the fabric.
- Uses two alternating superblock sectors with generation counters and checksums.
- Writes object payload sectors before the record header, then flushes the record header before acknowledging the object.
- Replays committed record headers on mount, so a damaged newest superblock can be recovered from the log.
- Verifies record-header and payload checksums when reading.
- Has no compile-time object-count table: the number of records is bounded by available logical sectors.
- Can use newly attached fabric capacity after the fabric is extended; records may cross device boundaries.

## Current test target

The native CI test creates a store on one memory-backed device, writes an object, attaches a second device, writes a 40 KB object across the logical device boundary, damages the newest superblock, remounts, and verifies both objects.

Workflow: `.github/workflows/sanad-block-device-v2.yml`.

## Explicit limitations

This is an experimental storage primitive, not yet SANAD's production database.

- Append-only: deletion, compaction, garbage collection, and free-space reuse are not implemented.
- No concurrent-writer locking or crash-safe multi-writer coordination.
- The record scan is linear at mount and object lookup is linear.
- No automatic device discovery: the kernel/storage manager must register a device with the fabric.
- No distributed replication, erasure coding, node membership, or remote storage transport.
- Current sector I/O adapters still need hardware-specific integration and capacity discovery.
- Object lengths are currently limited by the 32-bit record length field.

## Next required layers

1. Persistent index pages and cursor-based lookup.
2. Copy-on-write metadata and a reclaimable extent allocator.
3. Device discovery/health management and safe online expansion.
4. Replication and recovery protocol across independent SANAD nodes.
5. API integration for profile media, posts, comments, messages, and notifications.

No claim of unlimited physical capacity or millions of active users is made by this experiment. The design avoids a fixed object-count ceiling while keeping storage exhaustion and I/O failures explicit.
