# SANAD Backend Migration Map — Baseline 2026-12-22

## Purpose and preservation rules

This document maps the existing SANAD application to a replaceable backend. It is not permission to redesign, simplify, remove, or rewrite existing product behavior.

- Immutable reference commit: `0441801924e13fc14f4e48fa61a1546764c43a1f`.
- Immutable reference branch: `preserve/sanad-final-appwrite-baseline-2026-12-22`.
- This planning branch starts from the same commit: `migration/architecture-map-2026-12-22`.
- No application source, visual design, routes, workflows, assets, or current production branch were changed as part of this map.
- User records and trial content may start empty on the new backend. Product behavior and schema semantics must not be dropped.

## 1. Existing application inventory

### Runtime and build

- Next.js 15.1.6, React 19, TypeScript 5.7, Tailwind CSS 3.4.
- Static export / GitHub Pages deployment.
- Current browser SDK dependency: `appwrite@^30.1.0`.
- Current Appwrite project endpoint is configured in `src/lib/appwrite.ts`; database ID is `sanad`.
- Client-side modules instantiate Appwrite Account, TablesDB, Functions, Storage and Realtime subscriptions.

### Existing routes

Preserve all current route paths and their page composition:

- `/` — main community feed and home.
- `/admin/` — administration.
- `/advertising/` — advertising information.
- `/blocked/` — blocked members.
- `/collaborations/` — collaboration workflow.
- `/community/` — community listings/questions and replies.
- `/insights/` — member content insights.
- `/messages/` — messaging center.
- `/notifications/` — notification center.
- `/privacy/` — privacy policy.
- `/profile/` — member profile and personal space.
- `/search/` — search and filtering.
- `/services/` — service requests and offers.
- `/settings/` — settings.
- `/suggestions/` — member suggestions/matching.
- `/support/` — support center.
- `/terms/` — terms of use.

### Existing shared components

Preserve behavior and visual composition of:
`account-profile-button`, `auth-panel`, `city-picker`, `messaging-center`,
`messaging-notifications`, `notification-center`, `policy-page`,
`post-options-menu`, `presence-heartbeat`, `profile-identity`,
`sanad-feedback-host`, `social-post-composer`, `social-post-media`,
and `suggested-members`.

Brand assets include `public/sanad-mark.svg`, `src/app/icon.svg`, and the existing Arabic RTL styling and page layout. These are not migration targets and must remain byte-for-byte unchanged unless a separately approved bug fix is requested.

## 2. Complete physical data-table inventory

The four existing schema setup scripts define 22 distinct TablesDB tables. The new database schema must represent all 22; names may be mapped internally, but no entity or relationship may be lost.

### Core listings, answers, reactions and private messaging (6)

1. `listings`: `ownerId`, `ownerName`, `postType`, `kind`, `title`, `description`, `category`, `skills[]`, `city`, `remote`, `availability`, `terms`, `createdAt`, `status`.
2. `replies`: `listingId`, `ownerId`, `ownerName`, `body`, `createdAt`.
3. `interactions`: `targetType`, `targetId`, `userId`, `reactionType` (unique combination per target/user/reaction).
4. `question_followers`: `listingId`, `userId` (unique pair).
5. `conversations`: `listingId`, `listingTitle`, `participantIds[]`, `participantOneId`, `participantTwoId`, `createdAt`, `updatedAt`.
6. `messages`: `conversationId`, `senderId`, `body`, `createdAt`, `deliveredAt`, `readAt`.

### Member identity, safety, collaboration and notifications (6)

7. `user_presence`: `userId`, `lastSeenAt` (unique user).
8. `reports`: `reporterId`, `targetType`, `targetId`, `targetOwnerId`, `reason`, `details`, `status`, `createdAt`.
9. `user_blocks`: `blockerId`, `blockedId`, `createdAt`.
10. `collaborations`: `listingId`, `listingTitle`, `listingType`, `requesterId`, `ownerId`, `updatedBy`, `requesterCompleted`, `ownerCompleted`, `status`, `startedAt`, `updatedAt`, `completedAt`.
11. `reviews`: `collaborationId`, `reviewerId`, `reviewedUserId`, `rating`, `comment`, `createdAt`.
12. `notifications`: `recipientId`, `actorId`, `type`, `title`, `body`, `targetType`, `targetId`, `read`, `createdAt`.

### Personal social spaces and feed signals (7)

13. `social_posts`: `ownerId`, `ownerName`, `ownerType`, `body`, `mediaId`, `mediaType`, `createdAt`, `sharedPostId`; runtime code also writes `mediaKeys` and may hydrate shared originals.
14. `social_follows`: `ownerId`, `followerId`, `createdAt` (unique pair).
15. `social_reactions`: `postId`, `userId` (unique pair).
16. `social_comments`: `postId`, `ownerId`, `ownerName`, `ownerType`, `body`, `createdAt`.
17. `user_profiles`: `userId`, `username`, `displayName`, `bio`, `city`, `interests`, `website`, `avatarId`, `coverId`, `phone`, `email`, `pinnedPostId`.
18. `username_aliases`: `username`, `userId`, `createdAt`.
19. `feed_events`: `userId`, `eventType`, `targetType`, `targetId`, `ownerId`, `city`, `topics`, `createdAt`.

### Private support and audit trail (3)

20. `support_tickets`: `ticketNumber`, `sourceReportId`, `requesterId`, `requesterName`, `category`, `subject`, `details`, `targetReference`, `status`, `createdAt`, `updatedAt`.
21. `support_messages`: `ticketId`, `senderType`, `senderId`, `body`, `createdAt`.
22. `support_events`: `ticketId`, `actorType`, `actorId`, `eventType`, `details`, `createdAt`.

Important schema notes:
- `reports` is created by the community schema script and then consumed by the support workflow; it must not be accidentally counted as a second table.
- `social_posts.mediaKeys` is written by runtime code even though it is not present in the original social schema definition. New schema must include it.
- `social_posts.ownerType` is written as `member`; retain it and validate it at the server boundary.
- The support schema intentionally uses private table-level permissions and server-mediated access.
- Existing Appwrite row permissions are part of the effective authorization behavior. They must become explicit server-side policies, not be discarded.

## 3. Existing algorithms and behavioral invariants

### Request/offer matching

The current matching weights documented in `PRODUCT.md` are:
- Skills: 35%.
- Category/domain: 25%.
- Location / remote-work compatibility: 15%.
- Availability: 15%.
- Collaboration terms: 10%.

Missing values are not automatically treated as incompatibility. Suggestions use interests, city and remote-work compatibility and show understandable reasons for a match. Preserve these weights and explanation semantics in the first migration. Do not silently retune them.

### Feed ranking

The current `feed.ts` includes:
- recency scoring with time windows;
- topic/interest scoring;
- engagement volume and recent momentum;
- a modest following preference;
- unseen-content exploration;
- creator-exposure balancing;
- deterministic daily exploration tie-breaking;
- creator diversification to avoid repeated consecutive posts;
- separate ranking behavior for social posts, listings and mixed community feed entries.

The exact source implementation is the specification. Port the existing functions and tests before considering optimization.

### Collaboration and review rules

The current code enforces a collaboration lifecycle: proposed → in progress → completed or cancelled. Completion requires confirmation by both parties. Reviews are allowed only after completion and, in the current business rule, are restricted to the owner of an offer being reviewed by the requester. Do not broaden ratings to all member profiles.

### Social and safety rules

Preserve:
- unique usernames and historical username aliases;
- follow/unfollow, post reactions, comments, shares, and pinned post;
- blocking in both directions hides member content and prevents contact/collaboration where applicable;
- reports are converted into private support tickets;
- member presence and notification read state;
- private conversations restricted to their participants;
- ownership checks for editing/deleting posts and content.

### Authentication UX

The current signup/login experience uses email + password, a display name on signup, policy acceptance, and a minimum eight-character password. The backend adapter must preserve the same visible UX and dispatch the same app-level auth-change behavior so existing components remain functional.

## 4. Existing backend dependencies to replace

- Appwrite Account: signup, email/password sessions, current-user lookup, logout.
- Appwrite TablesDB: all 22 tables, indexes, list/get/create/update/delete operations and row permissions.
- Appwrite Functions: messaging actions and notification creation; support actions; signed media upload/view/delete actions.
- Appwrite Realtime: incoming messages and notification updates.
- Appwrite Storage: legacy social media/profile media paths.
- Backblaze B2: current signed upload path for new social-post images via the `sanad-media-storage` Appwrite Function.

The current media code is split: social-post uploads use a signed B2 upload flow; older media IDs and profile/avatar/cover paths still use Appwrite Storage. A migration must account for both paths and preserve existing image display semantics. The new design should make B2 or R2 independently addressable by opaque media keys, with a stable media URL resolver.

## 5. Target architecture — provisional, not yet approved

The application should depend on a provider-neutral server API and repository layer, not directly on any cloud vendor SDK from page components.

Proposed logical components:
1. Static frontend: retain GitHub Pages and current Next.js export.
2. API/auth layer: Cloudflare Worker endpoints; server-only validation and authorization.
3. Relational data layer: initially evaluate Cloudflare D1 for the first launch, but do not assume one database can hold the long-term million-user dataset. Design a database routing/sharding abstraction and measure D1's actual per-database storage, query and transaction constraints before locking the provider.
4. Object storage: preserve Backblaze B2 as an independent media/backup target; evaluate R2 for primary image delivery and storage only after comparing free quotas, egress, request charges and no-card eligibility.
5. Realtime: WebSocket/push gateway (Durable Objects is a candidate) with durable messages and notification records stored in the database. Realtime delivery is a signal, not the only copy.
6. Background work: queue for notification fan-out, image lifecycle, feed events and retries. All jobs must be idempotent.
7. Backups: automated encrypted database snapshots/exports to a separate provider/account where possible, plus a documented restore test. A backup is not accepted until restoration is tested.

Provider selection is not final until current official limits, free-plan eligibility without a payment card, suspension behavior, data export, and recovery procedures are verified. Do not promise millions of active or concurrent users on free tiers. The architecture must be able to scale by adding capacity and partitions, but operating millions of active users will eventually require paid capacity or self-hosted infrastructure.

## 6. Required backend contract

Build an adapter with stable operations grouped by domain:
- auth: preserve the currently observed email/password signup, login, logout, current-user lookup and session behavior. Do not add or remove visible auth flows during backend migration; password reset/email verification are not confirmed in the inspected current UI.
- profiles: create/read/update profile, unique username availability/claim/rename, avatar/cover, pinned post;
- listings/replies: create/read/update/delete, search, city/type/remote filters, pagination;
- interactions: toggle/list reactions and question followers with unique constraints;
- social: posts, image media, comments, shares, follows, blocks, reports;
- matching/feed: matching score + reasons, candidate selection, feed context/events, ranking and diversification;
- messaging: start direct/listing conversation, participant authorization, send, delivered/read markers, history, presence and realtime subscription;
- notifications: durable create/list/unread/read-all and realtime invalidation;
- collaborations/reviews: lifecycle transitions and eligibility validation;
- support/admin/insights: private tickets/messages/audit events, reports, analytics and moderation actions.

The frontend should call these domain operations through a small client adapter. Page and component markup should not be rewritten merely to change backend providers.

## 7. Security requirements (must be server-side)

- Never expose database admin credentials or storage secret keys in browser code.
- Validate current session on every protected mutation.
- Enforce ownership, participant, block, report, collaboration and review rules in server handlers.
- Enforce unique username/follow/reaction constraints in the database as well as in application logic.
- Rate-limit signup, login, messaging, posting, reactions and report creation.
- Validate image MIME type, size and file ownership; use short-lived signed upload URLs and safe public-view URLs.
- Keep support tickets, support messages, audit events and private conversations private.
- Use pagination/cursors; avoid unbounded full-table scans and per-item query loops.
- Use idempotency keys for retries and queue processing.

## 8. Migration sequence and acceptance gates

Phase A — freeze and inventory:
- Preserve baseline branch and commit.
- Complete route/component/backend dependency inventory.
- Extract exact column types, required flags, indexes, uniqueness and permission semantics for all 22 tables.
- Inventory every Appwrite callsite, function action, subscription and media path.

Phase B — architecture validation:
- Benchmark D1 read/write/query patterns using representative SANAD operations.
- Verify free account creation without payment card and confirm what happens at quota exhaustion.
- Decide whether D1 is suitable as the initial database or whether a different provider-neutral SQL backend is needed.
- Confirm independent B2 access and backup/restore design.

Phase C — backend implementation on migration branch:
- Implement provider-neutral domain adapters and API.
- Create schema and indexes for all 22 tables.
- Port matching/feed algorithms exactly.
- Implement auth, authorization, realtime, queue and media adapters.
- Keep UI files untouched unless a minimal integration change is necessary and separately reviewed.

Phase D — tests:
- Signup/login/logout/session restoration.
- Username uniqueness and rename/alias behavior.
- Listings, questions, replies, city filters and search.
- Likes, endorsements, question follows, social follows, comments, shares and pinning.
- Match weights, missing-field behavior, explanation text, feed scores and creator diversification.
- Image upload, public display, deletion and recovery.
- Messaging, participant privacy, delivery/read markers, presence and realtime updates.
- Notifications, unread counts, read-all and push behavior where supported.
- Blocks, reports, support tickets, admin access, collaboration lifecycle and review restrictions.
- Mobile RTL visual regression on the same routes and key states.

Phase E — release:
- Deploy only from the migration branch after all acceptance gates pass.
- Preserve the current GitHub Pages URL and route paths.
- Keep the immutable baseline branch.
- Verify live production with two fresh accounts and real end-to-end actions.
- Do not declare completion based on a successful build alone.

## 9. Known gaps to resolve before implementation

- Confirm every runtime table/column used outside the four schema scripts, especially `mediaKeys`, and compare against all schema declarations.
- Inspect every component/page for direct Appwrite calls, not just the `src/lib` modules.
- Inspect the full push function action contract and support function actions.
- Decide how avatars, cover images and legacy `mediaId` files are resolved after Appwrite Storage is retired.
- Confirm browser-only GitHub Pages origin and CORS/session cookie strategy. Cross-origin cookies may be problematic; choose secure token/session handling before implementing auth.
- Decide whether the current app should continue to support anonymous browsing and exactly which actions require login.
- Add tests for existing algorithm outputs before porting so the new backend can be compared against the original behavior.

## Current status

This is an inventory and architecture plan only. No backend has been provisioned, no data schema has been deployed, and no application behavior has been changed. The immutable baseline branch remains the rollback point.


## 10. Provider quota review — official pages checked 2026-12-22

This section prevents an optimistic free-tier choice from becoming a second hard outage.

### Cloudflare D1 / Workers / Queues / Durable Objects

- D1 Workers Free: 10 databases per account; maximum 500 MB per database; 5 GB total account storage; 5 million rows read/day; 100,000 rows written/day. The 5 GB total must not be described as 5 GB in one database.
- Workers Free: 100,000 requests/day and 10 ms CPU per invocation. This is an account-wide daily request ceiling across Worker scripts.
- Queues Free: 10,000 operations/day; 24-hour message retention on Free. One delivered message normally consumes write + read + delete operations, so queue operations are not equivalent to user notifications.
- Durable Objects Free: SQLite-backed only; 100,000 requests/day; 5 GB total storage; 100,000 rows written/day and 5 million rows read/day. The docs warn that operations may fail after a free limit is exceeded.
- D1 Time Travel: 7-day restore window on Free. This is useful rollback protection but not an independent backup because it remains within the same provider/account.
- R2 lists 10 GB-month, 1 million Class A, 10 million Class B and free egress as monthly free allowances. However, the official getting-started flow requires an R2 subscription checkout. A payment method may be required to activate a subscription; do not make R2 a dependency until no-card activation is verified in the user's account.

Official references:
- https://developers.cloudflare.com/d1/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/d1/reference/time-travel/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/queues/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/r2/pricing/
- https://developers.cloudflare.com/r2/get-started/

### Turso

- Official pricing currently advertises Free with no credit card, 100 databases, 5 GB storage, 500 million rows read/month, 10 million rows written/month, and 1 day point-in-time restore.
- Turso's Free tier is not an outage-proof fallback: exceeding a Free metric blocks databases until upgrade. It therefore must not be the only live production database if the user cannot pay.
- Its 100-database model may be useful for tenant or shard experiments, but the total storage and hard quota behavior still need to be accounted for. Do not assume that adding databases multiplies the 5 GB account-wide allowance.

Official references:
- https://turso.tech/pricing
- https://turso.tech/blog/turso-now-supports-database-branching-and-point-in-time-restore-eaadb8c4dce5

### Neon

- Neon Free currently advertises 1 GB storage per project and 5 GB public network transfer per project/month. When the 5 GB transfer quota is exceeded, the project's compute is suspended and HTTP requests return 402 until the next billing period or upgrade.
- This is too similar to the outage pattern that prompted this migration; exclude Neon as the sole primary database.

Official reference:
- https://neon.com/docs/introduction/plans

### Decision implication

No examined no-card Free plan provides a guarantee of unlimited operation or millions of concurrent users. Cloudflare remains a candidate for the stateless API and edge delivery, but D1's Free 500 MB per-database ceiling and Workers' 100,000-request daily ceiling mean the free stack is a launch/validation tier, not a promise of million-user production capacity.

Turso offers a larger advertised free SQL allowance but has a hard block when any Free quota is exceeded. It is not an acceptable single point of failure for this user's stated reliability requirement.

The production architecture must therefore:
1. retain a provider-neutral SQL repository interface;
2. keep durable exports/backups outside the primary database provider;
3. define quota monitoring and early warning thresholds well below provider caps;
4. have tested export/import and restore procedures;
5. allow a planned move to a paid or self-hosted SQL service when scale requires it;
6. never silently claim that splitting data across free providers creates unlimited capacity.

R2 is optional until account activation without a card is proven. Existing Backblaze B2 remains the preferred current object-storage candidate because the user has already created and configured its bucket; its exact free allowance and current account status must be verified before launch.


## 11. Exact existing function action contracts found in source

The current `functions/message-push/index.js` dispatches these action names:
- `create-notification`
- `start-conversation`
- `start-direct-conversation`
- `send-message`
- `mark-delivered`
- `mark-read`

The current `functions/media-storage/index.js` dispatches:
- `create-upload`
- `create-view`
- `delete`

These are separate server-side contracts and must be ported with their existing validation/error semantics. The support client wrapper `src/lib/support.ts` is a separate integration and must be traced to its invoked action contract before the final endpoint map is considered complete.

## 12. Current inspection completeness

Confirmed from repository source:
- all 17 current route paths listed above;
- all 14 shared component files listed above;
- all 22 physical tables across the four schema setup scripts;
- the main matching and feed algorithms;
- the existing messaging/media function action names;
- direct use of Appwrite Account, TablesDB, Functions, Realtime and Storage in the current application.

Still required before implementation:
- a complete automated scan of every TS/TSX source file and every Appwrite callsite, including page-level calls;
- exact extraction of every column type, required/optional setting, index, unique constraint and permission from all setup scripts and runtime assumptions;
- full support function invocation contract and full push/presence behavior;
- screenshot-based visual baseline for each important route and mobile interaction state.

The map is therefore a detailed working inventory, not yet a signed-off implementation specification. Do not start destructive backend replacement until the remaining checks are complete.
