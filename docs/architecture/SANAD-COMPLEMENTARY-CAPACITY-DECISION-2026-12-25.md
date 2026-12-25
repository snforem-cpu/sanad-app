# SANAD Complementary Capacity Decision — 25 December 2026

## Decision

Keep the current Appwrite-backed production application and existing GitHub Pages frontend unchanged. Keep Backblaze B2 as the media store. Do not add a second live database, deploy a new API gateway, or change production data paths in this phase.

This is a deliberate safety decision, not a claim that the current free tier can serve millions of active users.

## Why no auxiliary database is being activated now

A second database does not increase the capacity of Appwrite unless production traffic is actually routed to it. Routing traffic safely requires a trusted server-side API, authorization, replication or ownership rules, retry/idempotency handling, reconciliation, backups, and a rollback path.

The current frontend is a static GitHub Pages application. It cannot safely hold database credentials or write directly to an auxiliary database. A browser-side dual-write would risk lost or divergent records and expose credentials. A GitHub Actions job is not a request-time API and cannot safely serve interactive feed, messaging, profile, or search requests.

The repository contains earlier Cloudflare/D1/Firebase migration artifacts, but those are not the current production backend and must not be activated. Previous Cloudflare/Netlify/Nhost attempts are not treated as a viable route for this decision.

Turso remains a possible future database candidate, not an approved production add-on. A Turso database by itself supplies neither the authenticated API runtime nor a safe synchronization path to Appwrite. Using it as a second source for feed events, profiles, messages, or interactions would risk changing behavior and data consistency.

## Current stable foundation

- Appwrite remains authoritative for accounts, profiles, posts, listings, replies, interactions, messages, notifications, moderation, and matching.
- GitHub Pages remains the frontend host.
- Backblaze B2 remains the object store for newly uploaded post/profile/cover media, with legacy Appwrite media still readable.
- The Appwrite optimization work through PR #30 is complete: cursor pagination is in place for the targeted collection paths; do not redo that work.
- Feed ranking, candidate selection, matching weights, visibility rules, and interaction semantics are protected invariants.

## What actually adds capacity without risking the live app

1. **Media delivery:** Continue using B2 for new media and avoid routing image bytes through Appwrite. Keep legacy Appwrite images readable. Monitor B2 storage and egress separately; B2 is not unlimited.
2. **Client-side reuse:** Consider short-lived browser caching only for public, non-personalized reference data (for example, static city/category dictionaries). Never cache private messages, notifications, presence, feed preferences, or user-specific results as shared/public data.
3. **Database workload:** Do not create a second writable copy of core data. Any future auxiliary data domain must be independently useful and explicitly isolated from the existing ranking/matching logic.
4. **Measurement before routing:** Capture current Appwrite reads/writes/bandwidth/functions/MAU, B2 storage/egress, and representative latency for feed, search, inbox, profile, and posting. The user-provided dashboard snapshot from 25 Dec 2026 was low-volume, but it does not identify the historical quota that previously stopped the earlier project.
5. **Capacity gate:** Before any new provider is connected, verify no-card signup, exact free quotas, over-limit behavior, account availability from Sudan, backup/export, restore, and a realistic load test. Reject any provider that requires a card, enables paid overages by default, or has an unbounded billing path.

## Explicitly rejected in this phase

- No Cloudflare Worker/D1/R2 activation.
- No Netlify or Nhost route.
- No Turso dual-write or shadow-write to production.
- No Appwrite data migration, schema rewrite, or deletion.
- No changes to the UI, routes, feed ranking, matching, or user-facing behavior.
- No promise that a free-tier stack can sustain millions of simultaneous active users.

## Next safe engineering step

Run a read-only, repeatable capacity measurement against the current live Appwrite project and B2 account, then produce a workload profile. The existing `scripts/audit-appwrite-capacity.mjs` only reports table/column/index metadata and row counts; it does not measure live request rates, latency, quota consumption by endpoint, or load capacity. Extend the audit in a separate branch to record only aggregate counts and timings, never message bodies, profile data, tokens, or secrets.

Only after the workload profile exists should a specific auxiliary service be selected. If no free no-card service can provide the required API/runtime without moving core data, the honest result is that Appwrite Free is the current operational ceiling until a sponsored or funded capacity source is available.

## Rollback and production safety

This decision record changes documentation only. It does not change production code, Appwrite, B2, GitHub Pages settings, secrets, user records, or storage. The branch can be closed without affecting the live application.
