# SANAD — Exact Schema, Permissions & Behavior Parity Specification

**Reference:** immutable application commit `0441801924e13fc14f4e48fa61a1546764c43a1f`  
**Branch:** `migration/architecture-map-2026-12-22`  
**Purpose:** migration contract only. This file does not authorize UI redesign, feature removal, production changes, or Appwrite recovery attempts.

> The five trial accounts and their trial data are intentionally excluded from migration. All product capabilities and data semantics remain in scope.

## 1. How to read this specification

Three distinct things must not be conflated:

1. **Declared schema** — columns and constraints created by the four setup scripts.
2. **Runtime contract** — fields and values actually read/written by TypeScript modules and Functions.
3. **Authorization contract** — table-level defaults, row-level permissions, and server-side checks.

The setup scripts do not consistently express optionality. Where this document says **script-required**, it means the exact `required` flag inferred from the creation call, not a claim that every runtime path always supplies a meaningful value. The replacement schema must be designed from all three layers, then validated with tests.

## 2. All 22 physical tables and declared columns

Notation: `varchar(n)`, `text`, `boolean`, `integer`, `datetime`, `enum{...}`; `[]` means array. Requiredness is shown as **R** (required) or **O** (optional).

### Core listings, replies and interactions

| Table | Declared columns |
|---|---|
| `listings` | `ownerId varchar(36) R`; `ownerName varchar(100) O`; `postType varchar(20) O`; `kind enum{request,offer} R`; `title varchar(160) R`; `description text R`; `category varchar(120) R`; `skills varchar(100)[] O`; `city varchar(80) R`; `remote boolean R`; `availability varchar(80) R`; `terms varchar(120) R`; `createdAt datetime R`; `status enum{open,completed} O`. |
| `replies` | `listingId varchar(36) R`; `ownerId varchar(36) R`; `ownerName varchar(100) O`; `body text R`; `createdAt datetime R`. |
| `interactions` | `targetType enum{listing,reply} R`; `targetId varchar(36) R`; `userId varchar(36) R`; `reactionType enum{like,endorse} R`. |
| `question_followers` | `listingId varchar(36) R`; `userId varchar(36) R`. |

### Messaging and presence

| Table | Declared columns |
|---|---|
| `conversations` | `listingId varchar(36) R`; `listingTitle varchar(160) R`; `participantIds varchar(36)[] R`; `participantOneId varchar(36) O`; `participantTwoId varchar(36) O`; `createdAt datetime R`; `updatedAt datetime R`. |
| `messages` | `conversationId varchar(36) R`; `senderId varchar(36) R`; `body text R`; `createdAt datetime R`; `deliveredAt datetime O`; `readAt datetime O`. |
| `user_presence` | `userId varchar(36) R`; `lastSeenAt datetime R`. |

### Safety, collaboration and member notifications

| Table | Declared columns |
|---|---|
| `reports` | `reporterId varchar(36) R`; `targetType varchar(20) R`; `targetId varchar(36) R`; `targetOwnerId varchar(36) R`; `reason varchar(40) R`; `details text O`; `status varchar(20) R`; `createdAt datetime R`. |
| `user_blocks` | `blockerId varchar(36) R`; `blockedId varchar(36) R`; `createdAt datetime R`. |
| `collaborations` | `listingId varchar(36) R`; `listingTitle varchar(160) R`; `listingType varchar(20) O`; `requesterId varchar(36) R`; `ownerId varchar(36) R`; `updatedBy varchar(36) O`; `requesterCompleted boolean O`; `ownerCompleted boolean O`; `status varchar(24) R`; `startedAt datetime R`; `updatedAt datetime R`; `completedAt datetime O`. |
| `reviews` | `collaborationId varchar(36) R`; `reviewerId varchar(36) R`; `reviewedUserId varchar(36) R`; `rating integer R`; `comment text O`; `createdAt datetime R`. |
| `notifications` | `recipientId varchar(36) R`; `actorId varchar(36) R`; `type varchar(32) R`; `title varchar(140) R`; `body varchar(500) R`; `targetType varchar(24) R`; `targetId varchar(36) R`; `read boolean R`; `createdAt datetime R`. |

### Social profiles, posts and feed personalization

The social schema helper computes requiredness with a conditional expression: all `text` fields and the listed exceptions are optional; other declared fields are required. `sharedPostId` is explicitly altered to optional after creation.

| Table | Declared columns |
|---|---|
| `social_posts` | `ownerId varchar(36) R`; `ownerName varchar(100) R`; `ownerType varchar(12) O`; `body text O`; `mediaId varchar(36) R`; `mediaType varchar(12) R`; `createdAt datetime R`; `sharedPostId varchar(36) O`. |
| `social_follows` | `ownerId varchar(36) R`; `followerId varchar(36) R`; `createdAt datetime R`. |
| `social_reactions` | `postId varchar(36) R`; `userId varchar(36) R`. |
| `social_comments` | `postId varchar(36) R`; `ownerId varchar(36) R`; `ownerName varchar(100) R`; `ownerType varchar(12) O`; `body text O`; `createdAt datetime R`. |
| `user_profiles` | `userId varchar(36) R`; `username varchar(24) O`; `displayName varchar(70) R`; `bio text O`; `city varchar(80) R`; `interests text O`; `website varchar(180) R`; `avatarId varchar(36) R`; `coverId varchar(36) R`; `phone varchar(30) O`; `email varchar(254) O`; `pinnedPostId varchar(36) O`. |
| `username_aliases` | `username varchar(24) O`; `userId varchar(36) R`; `createdAt datetime R`. |
| `feed_events` | `userId varchar(36) R`; `eventType varchar(20) R`; `targetType varchar(20) R`; `targetId varchar(36) R`; `ownerId varchar(36) R`; `city varchar(80) R`; `topics text O`; `createdAt datetime R`. |

### Private support desk

All three support tables have table-level permissions set to an empty array; all access is mediated by the server function.

| Table | Declared columns |
|---|---|
| `support_tickets` | `ticketNumber varchar(24) R`; `sourceReportId varchar(36) O`; `requesterId varchar(36) R`; `requesterName varchar(120) O`; `category enum{report,complaint,technical,suggestion} R`; `subject varchar(180) R`; `details text R`; `targetReference varchar(500) O`; `status enum{new,in_progress,waiting_user,resolved,closed} R`; `createdAt datetime R`; `updatedAt datetime R`. |
| `support_messages` | `ticketId varchar(36) R`; `senderType enum{user,admin} R`; `senderId varchar(36) O`; `body text R`; `createdAt datetime R`. |
| `support_events` | `ticketId varchar(36) R`; `actorType enum{user,admin,system} R`; `actorId varchar(36) O`; `eventType varchar(40) R`; `details varchar(500) O`; `createdAt datetime R`. |

## 3. Runtime-only fields and values that must not be lost

- `social_posts.mediaKeys`: JSON-encoded string array written on create/share and read for image display/deletion. It is absent from the original social schema script. Add it explicitly to the replacement schema (prefer a native JSON/text representation while preserving adapter compatibility).
- `social_posts.ownerType`: runtime writes `member`; retain and validate.
- `social_posts.mediaId` and `mediaType`: runtime often writes empty strings while B2 keys live in `mediaKeys`. Do not infer they can be dropped.
- `feed_events.city`: content-view analytics currently stores `source:<source-name>` in this field, while feed personalization uses city semantics. Preserve this dual-use behavior or introduce an equivalent explicit field with a compatibility mapping; never silently reinterpret old events.
- `notifications`: runtime values include `support_admin_reply`, `collaboration`, `question_update`, `question_answer`, `message`, `profile_follow`, `social_like`, `social_comment`, `social_share`, `listing_like`, `reply_like`, `question_follow`. The server's member-created notification allowlist is narrower than all internally generated system notifications; preserve both trusted internal events and the existing user-action validation.
- `conversations.listingId`: the sentinel `direct` identifies a direct member-to-member conversation.
- `collaborations.status`: runtime values are `proposed`, `in_progress`, `completed`, `cancelled`; the schema uses varchar rather than enum.
- `reports.status`: runtime report rows are converted into support tickets; legacy values include `open`, `resolved`, `closed` and transitional states.
- `username_aliases`: preserve historical username reservation/lookup semantics; do not simply delete aliases when a username changes.
- `feed_events.userId`: ordinary feed events use the account ID, but content-view events use a content-scoped SHA-256 pseudonym. Keep the distinction and privacy semantics.
- Appwrite system metadata such as row IDs, creation timestamps and permissions is not a domain field but is relied on by sorting, deduplication and stable links. The new adapter must provide stable IDs and timestamps.

## 4. Indexes and uniqueness constraints declared in scripts

| Table | Index key | Columns | Type |
|---|---|---|---|
| `replies` | `listingId_index` | listingId | key |
| `interactions` | `targetType_targetId_index` | targetType, targetId | key |
| `interactions` | `interaction_unique_index` | targetType, targetId, userId, reactionType | unique |
| `question_followers` | `question_follower_unique_index` | listingId, userId | unique |
| `question_followers` | `question_followers_listing_index` | listingId | key |
| `conversations` | `listingId_index` | listingId | key |
| `conversations` | `participantOneId_index` | participantOneId | key |
| `conversations` | `participantTwoId_index` | participantTwoId | key |
| `messages` | `conversationId_index` | conversationId | key |
| `user_presence` | `user_presence_user_unique` | userId | unique |
| `user_blocks` | `blocked_by_index` | blockedId | key |
| `reports` | `reporter_target_index` | reporterId, targetType, targetId | key |
| `collaborations` | `listing_index` | listingId | key |
| `collaborations` | `requester_index` | requesterId | key |
| `collaborations` | `owner_index` | ownerId | key |
| `reviews` | `collaboration_reviewer_unique` | collaborationId, reviewerId | unique |
| `reviews` | `reviewed_user_index` | reviewedUserId | key |
| `notifications` | `recipient_created_index` | recipientId, createdAt | key |
| `notifications` | `recipient_read_index` | recipientId, read | key |
| `social_posts` | `ownerId_createdAt` | ownerId, createdAt | key |
| `social_follows` | `follow_pair_unique` | ownerId, followerId | unique |
| `social_reactions` | `reaction_unique_v2` | postId, userId | unique |
| `social_comments` | `postId_createdAt` | postId, createdAt | key |
| `username_aliases` | `username_alias_unique` | username | unique |
| `username_aliases` | `username_alias_user` | userId | key |
| `feed_events` | `userId_createdAt` | userId, createdAt | key |
| `support_tickets` | `support_requester_index` | requesterId | key |
| `support_tickets` | `support_status_index` | status | key |
| `support_tickets` | `support_ticket_number_index` | ticketNumber | key |
| `support_messages` | `support_messages_ticket_index` | ticketId | key |
| `support_events` | `support_events_ticket_index` | ticketId | key |

**Additional unique rule:** `user_profiles.username_unique` is created after the script repairs duplicate/empty handles. Its uniqueness is a critical signup/profile invariant.

**Migration notes:** do not weaken unique constraints because a provider lacks a convenient index feature. In particular, use database-enforced uniqueness for usernames, follow pairs, reactions, question follows, presence keys, and review-per-collaboration/reviewer. Preserve query paths used by feed, counts, search, insights and inbox.

## 5. Table-level permission defaults from the scripts

All tables set row-level security on. The following are the table-level permissions passed by the setup scripts:

| Tables | Table-level permissions |
|---|---|
| `listings`, `replies` | public read; authenticated users may create; row security remains enabled |
| `interactions`, `question_followers` | public read; authenticated users may create, update and delete; row-level ownership rules still apply |
| `conversations`, `messages` | authenticated create only; row-level permissions grant participant access |
| `user_presence` | public read and authenticated create |
| `reports`, `user_blocks`, `collaborations`, `reviews` | authenticated create only |
| `notifications` | no table-level permissions; recipient-specific row permissions |
| `social_posts`, `social_follows`, `social_reactions`, `social_comments`, `user_profiles`, `username_aliases`, `feed_events` | public read and authenticated create |
| `support_tickets`, `support_messages`, `support_events` | no table-level permissions; trusted function/server access only |

### Row-level rules evidenced in runtime code

- Listings, replies and social posts: public read; owner can update/delete their own content. Reply/post image cleanup must also check media ownership.
- Reactions, follows and question followers: public counts/reads as implemented; a member can remove only their own interaction/follow. Enforce unique pair/target constraints server-side.
- Conversations: only the two participants can read/update; messages are readable by participants and deletable/updatable by sender as configured. Never expose message bodies to unrelated members.
- Presence: public read; a member may update their own user-keyed row.
- Blocks: blocker can read/delete their own block row. Blocking is mutual for interaction prevention and hides both directions in feeds/search/contact/collaboration.
- Collaborations: only requester and owner can read/update; completion requires both confirmations. Reviews are only allowed after completed eligible offers, from requester to owner, once per collaboration.
- Reviews: public read, creator may delete their own review. Ratings are service/collaboration ratings, not public profile ratings.
- Notifications: only recipient can read/update/delete their row.
- Profiles: public profile reads; owner-only updates; username uniqueness and alias history are enforced.
- Feed events: private to the member for normal events; content-view events are readable by content owner and viewer. Do not expose raw pseudonymous view records publicly.
- Support: never public. Member can only access their own tickets; admin access uses a separately signed, expiring admin token; all replies/status changes create audit events.

**Security migration requirement:** the browser currently performs many checks but those are not a security boundary. The new server must independently enforce authentication, ownership, participants, blocks, recipient identity, admin role, rate limits, and state transitions.

## 6. Complete backend callsite and workflow map

### Browser-side direct SDK imports found

- `src/components/auth-panel.tsx`: Appwrite Account signup, email/password session, current user and logout.
- `src/components/account-profile-button.tsx`, `src/app/profile/page.tsx`, `src/app/collaborations/page.tsx`, `src/app/support/page.tsx`, `src/app/notifications/page.tsx`, `src/components/messaging-center.tsx`, `src/components/notification-center.tsx`, `src/components/messaging-notifications.tsx`: direct auth or Realtime/Push consumption.
- `src/components/suggested-members.tsx`: direct TablesDB reads for profiles, follows, feed events and blocks; must be moved behind a domain API.
- `src/lib/community.ts`, `content-views.ts`, `feed.ts`, `insights.ts`, `interactions.ts`, `listings.ts`, `messaging.ts`, `replies.ts`, `social.ts`: direct TablesDB queries and mutations.
- `src/lib/support.ts`, `community.ts`, `messaging.ts`, `media-storage.ts`: Functions invocation.
- `src/lib/social.ts`: Appwrite Storage legacy file view/delete plus B2-backed post media.
- `src/lib/messaging.ts`, `src/components/notification-center.tsx`, `src/app/notifications/page.tsx`, `src/components/messaging-notifications.tsx`: Realtime/Push behavior.

Pages and components that call domain adapters rather than importing the SDK directly still need their behavior tested; no route is exempt from parity testing.

### GitHub Actions / operational workflows

- `ci.yml`: installs dependencies and builds Next.js; keep a backend-independent build check.
- `deploy-pages.yml`: static GitHub Pages deployment; preserve URL paths, asset base path and deployment behavior.
- `appwrite-production-platform.yml`: registers the production GitHub Pages hostname in Appwrite. This becomes obsolete only after the replacement auth/backend hostname/origin allowlist is configured.
- `appwrite-schema.yml`, `community-schema.yml`, `support-schema.yml`: provision Appwrite tables/columns/indexes. Replace with idempotent schema migrations; do not run these against the blocked Appwrite project.
- `configure-appwrite-push.yml`: configures function event triggers and Appwrite Push provider. Replace with durable event/outbox + realtime/push delivery adapter.
- `verify-appwrite-function.yml`: diagnostics for function deployment and Appwrite health, tables, bucket and account. Replace with provider health and end-to-end checks; never use it to repeatedly probe the suspended Appwrite API.
- `configure-support-admin.yml`: sets `SANAD_ADMIN_PASSWORD` and `SANAD_ADMIN_SESSION_SECRET` as private function variables. Keep both as protected secrets in the replacement runtime; never print values.
- `deploy-backblaze-function.yml`: B2 CORS setup, deploys `sanad-media-storage`, tests upload/public-view, and cleans orphaned media weekly (cron `17 3 * * 0`). Replace the function host while preserving the bucket, credentials, CORS policy, upload signing, ownership checks, public rendering, orphan cleanup and weekly maintenance. Existing B2 secrets are `B2_KEY_ID` and `B2_APPLICATION_KEY`; never expose them to client code or logs.

### Server function action compatibility contracts

**Messaging/notification/support function** (current function ID `6b26a094002b222b2ef7`):
- Notifications: `create-notification`.
- Conversations/messages: `start-direct-conversation`, `start-conversation`, `send-message`, `mark-delivered`, `mark-read`.
- Admin support: `admin-login`, `admin-list`, `admin-users`, `admin-get`, `admin-reply`, `admin-status`.
- Member support: `support-create`, `support-my-list`, `support-my-get`, `support-user-reply`.
- Event-driven work: collaboration state notifications; question edits and new answers to question followers; new-message push. These are database-event paths, not merely HTTP actions.

**Media function** (current function ID `sanad-media-storage`):
- `create-upload`: authenticated user, purpose `post`, JPEG/PNG/WebP/GIF/AVIF, signed B2 PUT URL expiring in 300 seconds, owner/purpose metadata.
- `create-view`: verifies the post is public and the key is attached to its `mediaKeys`, then returns a signed GET URL expiring in 3600 seconds.
- `delete`: authenticated user may delete only keys under their own `<userId>/post/` prefix.

The post composer allows up to five images, each at most 15 MiB, total at most 35 MiB. The media function's individual object ceiling is 35 MiB; preserve both layers and accepted MIME types.

## 7. Behavior-parity test matrix (required before cutover)

Every test must be run against the preserved reference implementation where possible, then against the replacement. Store sanitized fixtures and expected outputs; do not use trial accounts or personal content as fixtures.

| Domain | Required tests / invariants |
|---|---|
| Authentication | signup with display name/email/password and policy acceptance; password minimum; duplicate email; login; current-user refresh; logout; auth-change events; session expiry; unauthorized calls rejected. |
| Profile & username | profile create/read/edit; unique username availability while typing; case/normalization rules; alias reservation/history; city/interests/website/contact/avatar/cover; pinned post; profile links and member identity across every page. |
| Listings/services | create request/offer/question; public list/search; city/remote/type/status filters; update/delete owner-only; pagination; completed state; question cannot start private service chat. |
| Replies & reactions | only questions accept replies; body 2–2000 chars; public read; like/endorse toggles and counts; duplicate prevention; question follows; block rules. |
| Social spaces | create text/image posts; max five images; image type and size limits; edit/delete own post; share original and caption; shared-original hydration; pin/unpin; comments; likes; follower/following lists and counts; public visibility. |
| Media | upload URL signature; ownership metadata; public post-image viewing by an unrelated logged-out visitor; signed URL expiry/refresh; reject unattached/private key; owner-only deletion; avatar/cover/legacy media URL and deletion; orphan cleanup; failed upload cleanup; B2 unavailable graceful error. |
| Feed & matching | snapshot exact outputs from current functions for a fixed clock/seed/data fixture; recency, interests, engagement, momentum, following, unseen exploration, creator exposure, diversification; mixed feed; completed listing ordering; match weights/reasons/threshold and missing-field behavior. No retuning. |
| Messaging | direct conversation stable pair; listing conversation; no self-message; no question chat; no chat across either-direction block; participant-only read; 1–3000 chars; conversation ordering; latest-message preview; delivered/read timestamps; real-time incoming messages; reconnect and duplicate push suppression. |
| Notifications | every type; unread dedupe; recipient-only access; mark one/all read; durable in-app inbox; badge count; realtime updates; browser permission denied/unsupported; push disabled fallback; collaboration/question/message event notifications. |
| Presence | create first heartbeat; update same user row; public last-seen read; stale/offline presentation; errors must not break messaging UI. |
| Collaboration & reviews | proposed → in_progress → completed/cancelled; only owner accepts proposed; both participants confirm completion; one confirmation does not complete; completed/cancelled immutable; reviews only after completion and eligible offer; requester reviews owner once; 1–5 rating; no public profile rating. |
| Safety & moderation | block/unblock; mutual hide and contact prevention; reports create private support ticket; duplicate active report prevention; report target ownership; no access to another user's private data. |
| Support/admin | ticket categories and validation; own-ticket list/get; member reply reopens/updates status; admin login rate limit and timing-safe password compare; signed 8-hour admin token; invalid/expired token rejected; admin list/users/get/reply/status; audit event on every change; support notification to requester. |
| Insights/content views | view recorded once per content per 30-minute window; own content excluded; pseudonymous viewer key; owner-only insights; pagination; insights totals and breakdowns. |
| Deployment & resilience | GitHub Pages static build and route smoke tests; API CORS/origin; provider outage and retry behavior; rate limits; quota warning before hard cap; backups encrypted and stored separately; restore into a clean database; media object inventory and orphan cleanup; no secrets in bundle, source maps or logs. |

### Algorithm parity rules

- Treat `src/lib/feed.ts` and `src/lib/matching.ts` as authoritative reference implementations.
- Before refactoring, capture deterministic fixtures and outputs. Feed functions use `Date.now()` and a daily date tie-break. The pure ranking functions now live in `src/lib/feed-ranking.ts`, which is the exact module called by the app; Node.js mock timers freeze `Date` in regression tests without altering production scoring or adding a runtime clock parameter.
- Matching weights remain: skills 35%, category/domain 25%, location/remote 15%, availability 15%, terms 10%; retain current normalization, missing-field weighting, reason labels and 20-point minimum.
- Feed scoring, creator diversification and ordering must match exactly for the same fixture and time.

## 8. Newly identified risks / inconsistencies to resolve explicitly

1. **Social schema requiredness is likely too strict for actual writes.** The helper makes many varchar columns required even though runtime creates profiles/posts with empty values or omits fields. In particular `user_profiles.username` is optional at column creation but protected by a separate unique index; `website`, `avatarId`, `coverId`, `social_posts.mediaId` and `mediaType` are declared required although new-user or text-only paths may send empty strings. The replacement must distinguish nullable/optional from empty-string defaults, based on actual form paths, and preserve existing valid behavior.
2. **`social_reactions` unique index covers only `postId,userId`**, while runtime model is social post like only, so this is consistent; do not confuse with the separate `interactions` table, whose unique key includes targetType and reactionType.
3. **Media view URLs are signed for one hour**, despite the UI expectation that public images appear to everyone. Ensure URL refresh/caching works for old posts and shared posts; a one-time URL stored in the database would expire and break images.
4. **Profile/cover and older media still call Appwrite Storage**, while post uploads use B2. The existing B2 function only supports `purpose:post`; it does not yet provide avatar/cover upload/view/delete. Extend the media contract without altering UI semantics.
5. **Notification types are not a single enum.** User-originated create-notification action allowlists only selected types, while trusted function paths create collaboration, question-update and support-admin-reply records. Preserve separate trusted internal event paths.
6. **Realtime is not a single feature.** Messages use Appwrite Realtime plus Push; notification pages use Realtime and polling; durable notification rows are the source of truth. Recreate each path and fallback independently.
7. **Support tickets are deliberately private** and admin authentication is separate from member authentication. Never expose admin secrets or ticket tables to browser-side direct database access.
8. **Schema setup scripts may not reflect the current live schema**, and Appwrite is suspended. This specification is the best available source-derived contract, not a verified live-schema export. Never claim exact live column metadata until an authorized export or independent evidence exists.
9. **Domain parity coverage is partial.** The executable suite covers algorithms, schema invariants, collaboration/reviews, messaging rules, support rules, username rules and media limits (109 test cases). Full end-to-end suites remain outstanding for auth sessions, full profile/post/reply/notification/privacy/moderation/insights workflows and provider authorization. The migration branch also runs targeted lint and a static build check; repository-wide lint has four pre-existing errors in legacy Appwrite schema scripts. No replacement backend has been deployed.

## 9. Exit criteria before implementation/cutover

- [ ] Reconcile all 22 tables and every runtime field with the original source and any accessible schema evidence.
- [ ] Review every workflow, function event trigger, secret, CORS rule, scheduled cleanup and external integration.
- [x] Add fixtures and executable regression tests for algorithms, SQL schema, collaboration, messaging, support, usernames and media limits (109 test cases; fixed mock clock for time-dependent feed behavior).
- [ ] Define the complete provider-neutral API contract and authorization matrix.
- [ ] Validate no-card provider signup, quotas, limits, outage behavior, backup and restore.
- [ ] Confirm B2 read/write/delete/list permissions, bucket CORS and public-image delivery without leaking keys.
- [ ] Implement backend and compatibility adapter on this branch only; no UI redesign and no feature removal.
- [ ] Run build, static checks, domain tests, security tests, browser E2E and two-fresh-account live tests.
- [ ] Only after all checks pass, ask for explicit cutover approval. Keep the original baseline branch immutable and retain rollback.

**Current status:** source/schema/behavior specification drafted from repository files. This is not a deployed schema, not a tested replacement, and not a declaration that the blocked Appwrite service is operational.


## 10. Executable regression baseline

The following algorithm behaviors are now covered by the Node.js test runner:

- `rankMatches` and `rankProfileMatches`: complementary request/offer filtering, question/self/same-kind exclusion, missing comparison dimensions, remote fit, threshold, score ordering, interest/city fit and six-result cap.
- `rankSocialFeed`: null-context fallback, recency buckets, follow preference without gating, topic affinity, unseen-post exploration, creator exposure balancing, followed-original share preference, recent engagement momentum and best-effort creator diversification.
- `rankListingFeed`: active/completed ordering, followed member/listing preference, city and remote preference without filtering, and visitor fallback ordering.
- `rankCommunityFeed`: mixed post/question ranking, followed-question preference, and visitor fallback.

The feed tests freeze the system clock through Node's test mock timers. They do not modify the algorithm's production clock, weights, daily tie-break, or diversification implementation. The production app imports the same pure functions tested here.

See `docs/architecture/SANAD-ALGORITHM-REGRESSION-TESTS.md` for the exact coverage and workflow. The current provider assessment is in `docs/architecture/SANAD-NO-CARD-PROVIDER-ASSESSMENT.md`.

## 11. Current migration gates

- [x] Matching, feed, schema, collaboration/reviews, messaging, support, username and media regression suites added (109 test cases; latest workflow passed).
- [x] Targeted lint of migration-touched files passing.
- [ ] GitHub Pages static build must pass on the current migration head after the feed type-preservation correction.
- [ ] Add domain-level test suites for all remaining features and authorization boundaries.
- [ ] Validate actual no-card provider accounts and quota behavior; no provider has been provisioned.
- [ ] Verify B2 public image delivery, private write/delete permissions, backups and restore.
- [ ] Complete browser E2E, security and two-fresh-account tests before any production cutover.


## 12. Portable SQL schema

The provider-neutral initial schema is `backend/migrations/0001_initial.sql`. It defines the 22 application tables using SQLite-compatible types, keeps backend metadata timestamps separate from existing domain `createdAt` values, stores `skills`, `participantIds` and `mediaKeys` as validated JSON text, and includes unique constraints and indexes for current runtime query patterns. It intentionally does not add foreign-key cascade behavior that the current app did not have.

The migration is executed in an in-memory SQLite regression test. It creates all 22 domain tables, is safe to execute twice, validates JSON defaults and checks unique username/alias, reaction, follow, block, presence, review and active-collaboration constraints. The selected hosted database is still pending no-card account validation.


## 13. Internal reliability tables

`backend/migrations/0002_internal_reliability.sql` supplements the 22 domain tables with seven server-only tables for atomic username reservations, notification outbox, rate limits, idempotency, media upload intents, push subscriptions and background jobs. The in-memory SQLite tests apply both migrations and verify uniqueness, JSON validation, declared state values and upload bounds. The latest completed workflow passed 109 test cases.
