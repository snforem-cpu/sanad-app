# SANAD Capacity Audit — 24 December 2026

## Scope and safety

This is a source-code and architecture audit of the current `main` branch. It is not a live load test and does not measure the actual Appwrite project's current usage, data volume, or quota consumption.

No production service, database, bucket, credential, secret, DNS route, or user data was changed during this audit. The audit is isolated on `capacity/audit-2026-12-24`.

Preservation requirements:
- Keep the current Appwrite project, authentication, UI, routes, product behavior, matching logic, feed ranking, and media URLs working.
- Do not delete or migrate user data.
- Do not expose provider secrets to the browser.
- No paid billing or payment-card dependency.
- Any future database/storage adapter must be introduced behind existing application interfaces, with backups, parity tests, rollback, and staged verification before production use.

## Executive finding

The current `main` branch is still the Appwrite-backed application. The repository also contains a separate Cloudflare/Firebase migration implementation and planning documents, but those artifacts are not proof that the live app has switched to that backend. The existing architecture documents explicitly describe the migration Worker as staging-only/incomplete and the frontend adapter as not connected to a live API origin. Therefore, this audit does not activate or reuse that migration.

The immediate scale problem is not just storage capacity. Several read paths fetch entire collections, then rank/filter/sort them in the browser. This creates growing read volume, latency, memory use, and quota consumption as records accumulate. Increasing storage alone will not solve those issues.

## Confirmed bottlenecks in current source

### 1. Home feed reads all posts and all listings

- `src/lib/social.ts:listSocialPosts()` loops through `social_posts` in pages of 100 until the collection is exhausted.
- `src/lib/listings.ts:listListings()` does the same for `listings`.
- `src/app/page.tsx` loads both collections when the home page mounts, then ranks them in the browser.
- The UI initially displays a limited number of feed entries, but that display limit is applied after the full collections have already been downloaded.

**Impact:** request count and transferred rows grow with the total lifetime content volume, not just the number of items displayed. Offset pagination can also become increasingly expensive on large collections.

**Compatibility constraint:** simply fetching only the newest page would change the candidate set presented to the existing ranking/diversification algorithm. That could change feed ordering and fairness. Do not make that change without a ranking-preserving candidate strategy and regression tests.

### 2. Member search scans all profiles

- `src/lib/social.ts:searchMemberProfiles()` paginates through every `user_profiles` row, then loads up to 500 username aliases and filters names, usernames, and bios in browser memory.

**Impact:** search cost grows with all registered profiles; the alias cap can also omit older aliases.

**Safe direction:** indexed server-side search or a dedicated search index with exact parity for username, display name, bio, and legacy aliases. Do not silently narrow search behavior.

### 3. Social counts are capped query windows

- `getSocialCountsBatch()` reads reactions and comments with a maximum of 500 rows per query and derives counts in the client. Share totals are also limited to 500 matching rows.
- The displayed totals can therefore stop reflecting the true total once an item exceeds those query windows.

**Impact:** incorrect counts at scale and repeated reads for every displayed batch.

**Safe direction:** maintain transactional or idempotent aggregate counters, with reconciliation jobs and parity tests. Existing counts must be backfilled/reconciled before switching reads.

### 4. Messaging has bounded and N+1 reads

- `listMessages()` loads at most 100 messages for a conversation and sorts them client-side.
- `listLatestMessages()` makes one query per conversation, each reading up to 100 messages, then sorts in the browser.
- Conversation lists query participant-one and participant-two separately and merge/sort client-side.

**Impact:** large histories can be incomplete, and inbox query volume grows with the number of conversations.

**Safe direction:** indexed keyset pagination by conversation and timestamp; server-side latest-message summaries or a maintained conversation preview. Preserve read/delivered semantics and message ordering.

### 5. Feed personalization writes many event rows

- `src/lib/feed.ts:recordFeedEvent()` creates one `feed_events` row per distinct user/event/target in a browser session (with only an in-memory deduplication set).
- The home page records impressions and content views as users scroll.

**Impact:** high write amplification and potentially rapid growth of behavioral event data. Browser memory deduplication does not prevent duplicate writes across sessions/devices.

**Safe direction:** server-enforced idempotency, bounded retention/aggregation for old events, and batch writes. Any retention policy must preserve the current matching and ranking semantics; test before deleting or compacting events.

### 6. Media storage is split

- Post images use signed uploads to the existing private Backblaze B2 bucket through `functions/media-storage/index.js`.
- Profile avatars and covers still use Appwrite Storage through `uploadProfileImage()` and `socialMediaUrl()`.

**Impact:** two storage systems and different operational/quota boundaries. Moving profile media may reduce Appwrite storage pressure, but must preserve legacy Appwrite file reads and avoid deleting old files before verified migration.

**Safe direction:** add a provider-neutral media reference/URL resolver that reads both legacy Appwrite IDs and new B2 keys. Migrate only new profile uploads first after staging validation; retain legacy reads and implement explicit rollback. Do not bulk-move or delete existing files in the first phase.

### 7. Index coverage must be verified against the live schema

The schema setup scripts create some indexes (for example, listing replies, interaction targets, question followers, and unique reaction/follow keys), but the source contains many additional filter/sort combinations across profiles, posts, comments, follows, messages, conversations, notifications, blocks, and feed events.

The source repository alone cannot prove which indexes currently exist or are healthy in the live Appwrite database. A read-only schema inventory is required before proposing index changes.

## Existing alternative-backend artifacts

The repository includes `backend/worker`, D1 migrations, Firebase auth setup, provider-neutral API contracts, and a detailed migration map. These are separate from the current Appwrite runtime.

The existing no-card provider assessment documents:
- Cloudflare Workers Free + D1 as a possible no-card API/database route, but with hard daily quotas (including Worker request and D1 read/write limits) that can cause requests to fail until reset.
- Turso as a possible database candidate with higher advertised free read/write allowances, but signup, hard-limit behavior, and no-billing enforcement must be verified in the actual account before selection.
- Existing Backblaze B2 as the current media store; first 10GB free is not unlimited capacity.
- R2 should not be assumed available without a card; the assessment explicitly says not to make it a prerequisite.
- No free-tier combination guarantees millions of simultaneous active users.

No additional database should be provisioned merely to add nominal gigabytes or to bypass quotas. Splitting one logical dataset across providers creates consistency, backup, authorization, and incident-recovery risks. Select one authoritative relational store for each data domain and use a tested outbox for asynchronous replication/events if later justified.

## Priority plan

### Phase 0 — Measure, no production changes
1. Read-only inventory of live Appwrite tables, columns, indexes, row counts, and storage usage.
2. Capture actual Appwrite quota/usage data and B2 storage/egress data where the provider exposes it.
3. Record baseline latency and request counts for home feed, search, inbox, profile, and posting.
4. Export and encrypt backups; prove restoration into a separate empty test environment.

### Phase 1 — Low-risk application improvements
1. Add query/index coverage only after comparing source query patterns with the live index inventory.
2. Add keyset/cursor pagination to messages and other naturally chronological views, preserving existing sort order and read state.
3. Replace repeated latest-message N+1 queries with a maintained preview only after parity and concurrency tests.
4. Add server-side idempotency/batching for feed events without changing event weights or ranking.
5. Add aggregate counters with reconciliation before using them for displayed counts.
6. Keep the feed's current ranking candidate semantics until a separately tested ranking-preserving strategy is ready.

### Phase 2 — Storage expansion
1. Keep B2 as the existing post-media store.
2. Prototype profile avatar/cover uploads to B2 in a staging branch, with legacy Appwrite reads intact.
3. Verify upload, view, replacement, deletion, access control, orphan cleanup, and rollback with two fresh test accounts.
4. Only then enable new uploads to the new path; do not bulk migrate or delete legacy media without a verified backup and explicit migration plan.

### Phase 3 — Database capacity expansion
1. Compare D1 and Turso against a representative SANAD workload, including query latency, read/write volume, export/restore, and hard-limit behavior.
2. Verify no-card signup and no paid overage/billing behavior in the actual account.
3. Keep Appwrite authoritative while prototyping an auxiliary store only for a domain that can be cleanly isolated. Do not dual-write core records until retries, idempotency, reconciliation, and rollback are proven.
4. A production cutover requires full feature-parity tests, security review, two-account browser E2E, load tests, backup/restore proof, and a documented rollback.

## Scale statement

Millions of registered accounts, tens of thousands of monthly active users, thousands of concurrent users, and millions of simultaneous active users are materially different capacity targets. This audit has not load-tested any of them.

The present Appwrite Free quotas are not a millions-active-user production guarantee. Free auxiliary providers can extend the pilot envelope, but each has hard limits and potential outage behavior. A design can be made portable and progressively scalable; sustained millions of active users require funded or sponsored compute, database, and bandwidth capacity.

## Not changed in this audit

- No Appwrite project/database/table/index was changed.
- No user or application data was read from or modified in the live project.
- No credentials or GitHub secrets were added, printed, or changed.
- No Worker, D1 database, Firebase Auth provider, R2 bucket, or production endpoint was enabled.
- No application code, UI, ranking algorithm, matching algorithm, or media file was changed.
