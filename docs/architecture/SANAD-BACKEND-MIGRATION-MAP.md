# SANAD Backend Migration Map — Baseline 2026-12-22

## Migration implementation status — 2026-12-23

The baseline below documents the original Appwrite application and remains the preservation reference. Since that baseline was recorded, the migration branch has replaced the frontend Appwrite service layer with Firebase-authenticated SANAD API adapters and removed the Appwrite SDK dependency. Existing route composition and visual components are retained. CI on commit `a67b52c335cb1c5a2a4253dac06462afd6c434ab` passed: 242 tests, zero failures, and a successful Next.js static build; migration quality checks also passed.

The frontend source now calls the new API for listings, replies, interactions, community actions, collaborations, messaging/presence, notifications, social posts/comments/follows, profiles, suggestions, feed context, content views, insights, media and support/admin actions. The migration branch is not connected to a live API origin: `NEXT_PUBLIC_SANAD_API_URL` remains unset, and the deployed staging Worker still contains only the initial session/profile/username slice. B2/admin secrets and real staging end-to-end tests remain outstanding. Do not merge, enable a public Worker endpoint, or switch production traffic based on source-level CI alone.

## Purpose and preservation rules

This document maps the existing SANAD application to a replaceable backend. It is not permission to redesign, simplify, remove, or rewrite existing product behavior.

- Immutable reference commit: `0441801924e13fc14f4e48fa61a1546764c43a1f`.
- Immutable reference branch: `preserve/sanad-final-appwrite-baseline-2026-12-22`.
- This planning branch starts from the same commit: `migration/architecture-map-2026-12-22`.
- The original baseline map itself did not change application source. Subsequent migration implementation is isolated to this branch; the visual design, route composition and assets are preserved.
- User records and trial content may start empty on the new backend. Product behavior and schema semantics must not be dropped.

## 1. Existing application inventory

### Runtime and build

- Next.js 15.1.6, React 19, TypeScript 5.7, Tailwind CSS 3.4.
- Static export / GitHub Pages deployment.
- Baseline browser SDK dependency: `appwrite@^30.1.0`; this dependency has since been removed from the migration branch.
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


## 9. Source-level dependency audit — 2026-12-22

This section records the additional source audit completed after the initial route/table inventory. It is a source inspection only; no application source or production deployment was changed.

### Direct Appwrite client dependencies confirmed

The current browser-side Appwrite coupling is broader than the small `src/lib/appwrite.ts` initializer. The following modules instantiate or call Appwrite services directly and must be included in the migration boundary:

- Authentication: `src/components/auth-panel.tsx` calls Account create, email/password session creation, current-user lookup and session deletion. The same auth state is consumed by profile/header, support, messaging and presence components.
- Domain data access: `src/lib/community.ts`, `content-views.ts`, `feed.ts`, `insights.ts`, `interactions.ts`, `listings.ts`, `messaging.ts`, `replies.ts`, and `social.ts` use TablesDB operations and Appwrite Query/ID/Permission/Role helpers.
- Secondary data access: `src/components/suggested-members.tsx` directly queries profiles, follows, feed events and blocks; it must be moved behind the same domain API rather than overlooked as a UI-only component.
- Realtime and notifications: `src/components/notification-center.tsx`, `src/app/notifications/page.tsx`, `src/lib/messaging.ts`, and `src/components/messaging-notifications.tsx` depend on Appwrite Realtime and/or Push. The latter subscribes to Push and retains Realtime as a fallback.
- Media: `src/lib/social.ts` still uses Appwrite Storage for legacy file deletion and view URLs; `src/lib/media-storage.ts` calls the Appwrite Function named `sanad-media-storage` to create signed B2 uploads, create public-view URLs and delete objects. The post composer accepts images only, with per-image and total-post size checks; preserve those existing limits and public display behavior unless separately approved.
- Support: `src/lib/support.ts` invokes the Function ID `6b26a094002b222b2ef7`. The support page and admin page rely on its response contract. The same function ID is also used by messaging and notification creation.

### Function action contracts and behavior

The inspected `functions/message-push/index.js` is a multi-purpose server function, not just a push sender. Its actions and event handling include:

- `create-notification`: authenticated actor, recipient/type/target validation, duplicate suppression for unread matching notices, private recipient row permissions.
- User messaging actions: `start-direct-conversation`, `start-conversation`, `send-message`, `mark-delivered`, and `mark-read`. These enforce participant membership, prevent self-contact, prohibit private messaging from question posts, enforce mutual block checks, maintain delivery/read timestamps, update conversation activity, and create durable message notifications.
- Support actions: `admin-login`, `admin-list`, `admin-users`, `admin-get`, `admin-reply`, `admin-status`, `support-create`, `support-my-list`, `support-my-get`, and `support-user-reply`. Admin access uses a separately signed expiring token, independent of ordinary member accounts. Support tickets, messages and audit events are private and must remain server-mediated.
- Event-triggered notification handling: collaboration lifecycle changes; question edits and new answers to followed questions; and new direct messages. Durable notification rows are stored before/alongside Appwrite Messaging push delivery. Push delivery is supplemental and cannot replace durable in-app notifications.
- Push notification paths use Appwrite Messaging `createPush`; the browser Push subscription has Realtime fallback. A replacement must preserve both the in-app durable record and best-effort device/browser push semantics, including a graceful fallback when push is unavailable.

The inspected `functions/media-storage/index.js` action contract is `create-upload`, `create-view`, and `delete`. Upload signing is restricted to authenticated users and the `post` purpose; accepted image MIME types are JPEG, PNG, WebP, GIF and AVIF; the current function enforces a 35 MiB object ceiling. The browser composer additionally applies its own per-image and aggregate limits. It signs B2 S3 operations server-side and returns public-view URLs. The migration must not expose B2 secret credentials to the browser.

### Important integration findings

1. The same Appwrite Function ID currently routes messaging, support and notification actions. Replacing only the messaging module or only the support page would leave hidden dependencies broken. The migration needs a complete action-to-endpoint map and explicit compatibility tests.
2. The current message function also has a database-event path that creates push notifications for messages, question answers/updates and collaboration state changes. This event-trigger behavior is separate from direct HTTP actions and must be recreated through a durable event/outbox mechanism.
3. Push is not the source of truth. Notifications are persisted in the `notifications` table and surfaced in-app; preserve durable storage, unread deduplication, recipient authorization and realtime invalidation even if a device cannot receive push.
4. The app currently has both B2-backed post images and Appwrite Storage-backed legacy/profile media. The media migration must cover avatar, cover, post media, URL resolution, delete cleanup and ownership checks as one cohesive contract.
5. Presence is currently a persisted `user_presence` row with a unique user key and heartbeat timestamp; it is not merely an ephemeral socket indicator.
6. Several domain modules currently perform authorization checks in browser code as well as relying on Appwrite row permissions. The replacement must move enforcement to trusted server handlers and database constraints, not assume the client checks are sufficient.
7. The current app has a few direct data reads in components (notably suggested members, auth/profile header and notification views). The intended adapter boundary must include these paths too.

### Audit status and remaining gates

- [x] Route and shared-component inventory.
- [x] 22 physical tables identified and cross-checked against four schema scripts.
- [x] Direct Appwrite dependencies identified across core domain libraries and important UI consumers.
- [x] Messaging/support/media function action contracts inspected.
- [x] Push, Realtime fallback, durable notification and presence behavior identified.
- [x] Finish source-derived column metadata extraction for all 22 tables, including types, lengths, array/enum shapes, indexes and declared permissions. Live Appwrite metadata remains unverified because its API is suspended.
- [x] Complete a route/component/library/workflow source sweep for direct and indirect backend dependencies.
- [x] Add a behavior matrix for auth, feed ranking, matching, social, messaging, collaboration, support, notifications, media and moderation.
- [x] Add executable regression coverage for matching, feed ranking, SQLite schema, collaboration/reviews, messaging, support, usernames and media rules: 109 test cases pass in GitHub Actions; time-dependent feed tests use a fixed mock clock.
- [x] Isolate exact production feed-ranking, collaboration/review, username, social-post media, profile-image, B2 media and messaging/support rules into pure testable modules without changing the current UI.
- [x] Research no-card API, database, identity, email and media options; see `docs/architecture/SANAD-NO-CARD-PROVIDER-ASSESSMENT.md`.
- [x] GitHub Pages static build and targeted ESLint passed on multiple migration commits; rerun them after the latest support/profile-media test additions. Repository-wide lint reports four existing `require()` errors in legacy schema scripts, which remain unchanged.
- [ ] Verify no-card signup and actual quotas in the user's Cloudflare/Firebase/Turso accounts; no external account can be provisioned or authenticated from this repository connection.
- [ ] Verify B2 key permissions/public reads, independent backups and a tested restore.
- [ ] Implement and test the replacement API/database adapter only after the account and provider gates. No provider has been provisioned and production still uses the original baseline.

**Preservation gate:** do not remove Appwrite dependencies, alter UI components, change routes, modify the main branch, deploy a replacement, or delete any source feature until the full inventory and behavior matrix are complete and the replacement passes parity tests on this migration branch. The five trial accounts and their trial data are not migration targets, as explicitly requested; all new member activity will begin on the replacement backend.


## 11. Detailed schema and parity specification completed

A dedicated source-derived contract is now available at:

`docs/architecture/SANAD-SCHEMA-AND-PARITY-SPEC.md`

It records:
- all 22 tables and declared column types, lengths, arrays/enums and required/optional flags as inferred from the exact setup-script calls;
- all declared indexes and unique constraints;
- table-level permission defaults and runtime row-level authorization rules;
- runtime-only fields and special values, including `social_posts.mediaKeys`, the `direct` conversation sentinel, pseudonymous content-view identifiers and all notification types;
- browser SDK callsites, routes/components that consume them, operational workflows, function action names, push event triggers, B2 media signing/cleanup, and secrets that must remain private;
- a domain-by-domain behavior parity matrix covering all current application capabilities and critical negative/security cases.

### Additional source-audit conclusions

- Every route, component, library and workflow visible in the repository tree has now been reviewed for direct Appwrite SDK/API coupling or indirect use of the backend-facing domain modules. The remaining non-Appwrite modules (`matching.ts`, `feedback.ts`, `sample-data.ts`, layout and presentational components) do not instantiate a backend client.
- `src/components/suggested-members.tsx` was a direct TablesDB consumer hidden in the UI layer; it is explicitly included in the replacement boundary.
- The `admin` page keeps its signed admin session in browser `sessionStorage`; the replacement must preserve the current session behavior while protecting the server-side secret and token signing key.
- The Appwrite push function is triggered by six database events: message row create, reply row create, listing row update, notification row create, collaboration row create and collaboration row update. The replacement event system must cover each event, and retain durable in-app notification rows independently of push delivery.
- The current weekly orphan cleanup runs on Sunday at 03:17 UTC and deletes only unreferenced post images older than seven days after the workflow's configured checks. A replacement cleanup job must retain conservative dry-run/retention safeguards.
- The existing social bucket allowlist includes video extensions, but the actual current composer rejects non-image files. Preserve the current product behavior (images only); do not re-enable video merely because the bucket accepts those extensions.
- The repository's `package.json` currently has build/lint scripts but no test runner or test script. The parity matrix is therefore a specification; executable regression tests still need to be added before any backend implementation.

### Checklist update

- [x] Exact declared columns/types/lengths/arrays/enums/requiredness extracted from all four schema scripts.
- [x] Declared indexes and unique constraints extracted.
- [x] Table permission defaults and runtime row-level permission patterns documented.
- [x] Runtime-only columns, values and cross-table assumptions documented.
- [x] Direct SDK/API callsites reviewed across routes, components, libraries and workflows.
- [x] Messaging, support, media, push triggers, scheduled cleanup and admin-secret handling traced.
- [x] Behavior-parity test matrix drafted for all existing domains.
- [x] Add executable regression fixtures across algorithms, schema, collaboration, messaging, support, usernames and media (109 test cases pass; remaining end-to-end suites are listed below).
- [ ] Capture visual screenshots of current reference routes/states (source audit only; no visual baseline captured).
- [x] Research no-card providers and quota behavior (decision record added).\n- [ ] Validate actual no-card signup, quota exhaustion behavior, B2 permissions, backups and restore.
- [ ] Select/provision the final database after no-card account verification; implement the provider-neutral adapter only after remaining validation gates.

**Important limitation:** because the Appwrite project API is suspended, the schema above is extracted from repository setup scripts and runtime source, not queried from the live Appwrite database. Existing deployed columns/indexes may differ from the scripts. The live schema remains unverified and must not be represented as verified.


## 12. Executable algorithm regression suite and current validation

The matching, feed, SQL schema, collaboration/review, messaging, support, username and media rule suites now run through `npm run test` on the migration branch. The latest completed quality workflow passed all 109 test cases, targeted ESLint on migration-touched files and the GitHub Pages static export build. The suite uses Node.js mock timers to make recency and daily exploration behavior repeatable without changing the production scoring algorithm.

The feed-ranking implementation used by the app now lives in `src/lib/feed-ranking.ts`; `src/lib/feed.ts` retains the Appwrite-backed context/event functions and delegates ranking to the pure module. Generic signatures preserve the full original post/listing types for all UI callers. No route or visual component was redesigned.

The migration quality workflow now runs:
1. dependency installation;
2. algorithm regression tests;
3. ESLint on migration-touched source and test files;
4. GitHub Pages static export build.

Targeted ESLint passed. A full repository lint attempt identified four pre-existing `require()`-style lint errors in the four legacy Appwrite schema scripts; those files were not changed. The static build is being rechecked after the first type-preservation correction.

No-card provider research is documented separately. The current shortlist is Cloudflare Workers + D1, Firebase Authentication Spark for identity only, the existing Backblaze B2 bucket for media, and Turso as an alternative database to evaluate. The decision record explicitly documents daily/monthly quotas and service interruption behavior. No provider account, database, secret, or deployment has been created.


### Portable SQL schema and additional rules

- Added `backend/migrations/0001_initial.sql`: a portable SQLite migration defining the 22 SANAD domain tables plus `schema_migrations`, runtime-only `media_keys_json`, JSON array storage, required uniqueness constraints and hot-query indexes. No foreign-key cascades were introduced because the original app did not have cascade-delete behavior; the API must enforce references and safe cleanup explicitly.
- Added an in-memory SQLite test that executes the migration twice, checks all 22 tables, JSON defaults, unique constraints, active-collaboration uniqueness and follower/block indexes.
- Added pure rule modules and tests for collaboration state transitions, review eligibility, messaging validation and dispatch, support validation, username uniqueness, post image limits, profile image limits and B2 upload/view/delete authorization.
- The messaging action dispatcher now includes `mark-read` and `mark-delivered`. Source inspection found that their branches existed inside a condition that previously admitted only start/send actions; the dispatcher now routes them correctly. This fix is on the migration branch only.
- The API contract and no-card provider assessment are documented at `SANAD-PROVIDER-NEUTRAL-API-CONTRACT.md` and `SANAD-NO-CARD-PROVIDER-ASSESSMENT.md`.


### Internal reliability schema

A second portable migration, `backend/migrations/0002_internal_reliability.sql`, adds seven server-only tables: `username_reservations`, `notification_outbox`, `api_rate_limits`, `idempotency_keys`, `media_upload_intents`, `push_subscriptions` and `background_jobs`. The in-memory SQL tests apply both migrations and validate the critical uniqueness, JSON, status and size constraints. The latest completed quality workflow passed 109 tests, targeted lint and static build.


## 13. Verified staging execution update — 23 December 2026

This operational update supersedes earlier statements below that are now outdated. Historical sections above describe the original plan and source inventory.

### Provisioned resources and identity

- Firebase project `sanad-cb730` has a registered Web App named SANAD. Email/Password sign-in is enabled and requires passwords; GitHub Actions run `51278322634` completed successfully and verified the provider configuration. Firebase Hosting was not enabled.
- The GitHub repository secret `FIREBASE_SERVICE_ACCOUNT_JSON` is present and must remain secret; never print or copy its value into source or browser code.
- Cloudflare D1 `sanad-app-staging` has both SQL migrations applied and recorded. The 22 domain tables and internal reliability tables were verified.
- Staging Worker `sanad-api-staging` was deployed earlier with D1, CORS and Firebase project ID bindings. Its public `workers.dev` hostname remains disabled; there is no production route or custom domain.
- Backblaze B2 bucket `sanad-community-media` remains private. B2 keys are not to be placed in frontend code or committed files.

### Worker source implementation on the migration branch

The migration branch source now contains:

- Health check and Firebase ID-token session verification.
- Public-safe profile lookup, username availability and own-profile update.
- Member profile content queries for owned listings and replies, with two-way block filtering.
- Listings feed with bounded pagination and city/status/type filters; optional authenticated two-way block filtering.
- Authenticated listing creation with server-derived owner identity, strict field validation and IP/per-user rate limits.
- Owner-only listing status changes with rate limits.
- Question replies with question-only validation, block enforcement, and persistent answer notifications.
- Like/endorse interaction summaries and toggles, with block checks and persisted like notifications.
- Question-follow summaries and toggles, question-only validation, block checks and persisted follow notifications.
- Listing-based and direct conversations with unique participant pairs, participant-only message access, block enforcement, send/read/delivery timestamps, latest-message summaries, unread counts, and persisted new-message notifications.
- Authenticated polling fallback for recent participant-scoped messages and recipient-scoped notifications; push/WebSocket delivery remains outstanding.
- Presence heartbeat upsert and public presence lookup for bounded user-ID lists.
- Private notification inbox, unread counts, recipient-only read updates and mark-all-read, plus verified member-created notifications with server-checked underlying interactions and unread duplicate suppression.
- Collaboration proposals, owner acceptance, dual-party completion confirmation, cancellation, participant-scoped lists, and reviews restricted to completed offers and the requester; one review per collaboration.
- Public aggregate member ratings without exposing private profile fields.
- Private member block list with authenticated block/unblock operations and self-block prevention.
- Cross-domain search for public profiles, open listings and social text, with two-way block filtering and no private profile fields.
- Personalized social/listing/community feed endpoints reuse the existing feed ranking/context modules, including recency, interests/topics, following, followed questions, unseen exploration, creator balancing/diversification and engagement momentum. Server-derived feed events and 24-hour impression dedupe are implemented.
- Smart matching endpoints reuse the existing matching algorithms and weights: skills 35%, category 25%, location/remote 15%, availability 15%, terms 10%; profile matches use the existing interests/city/remote scoring. Blocked and own listings are excluded as appropriate.
- Content views reuse the existing content-scoped SHA-256 pseudonym and 30-minute deduplication rule, skip owner/self views and blocked pairs, and record normalized source labels. Member insights aggregate only the authenticated owner's data and do not expose viewer account IDs.
- Member support ticket create/list/get/reply with requester-only access, event history and safe report target resolution, server-derived target ownership and duplicate-report prevention.
- Admin API source is implemented with PBKDF2 password verification, HMAC-signed expiring sessions, ticket moderation/replies and privacy-safe member listing. It remains fail-closed until two Worker secrets (`ADMIN_PASSWORD_HASH`, `ADMIN_SESSION_SECRET`) are provisioned; the existing admin UI is not yet switched.
- Social posts now support text and verified B2 image intents, feed/profile listing, create/edit/delete, share, likes, comments, profile follow/unfollow, follower lists/state, counts and pinned posts.
- B2 media source includes upload intents, Worker-proxied uploads, image signature/size checks, HEAD verification, avatar/cover attachment and one-hour signed reads restricted to attached resources. Limits are five images per post, 15 MiB each, 35 MiB total; JPEG/PNG/WebP/GIF only.
- Weekly Sunday 03:17 UTC cleanup source hides only unreferenced or expired media after seven days; it leaves live attached resources untouched. The schedule is in the Wrangler example and is not deployed.
- B2 remains fail-closed until Worker secrets `B2_KEY_ID` and `B2_APPLICATION_KEY` are configured. They have not been copied from GitHub secrets or provisioned here; `workers.dev` is disabled, the Worker source has not been deployed with these changes, and the frontend remains on its existing provider.
- The Backblaze-maintained `@backblaze-labs/b2-sdk` 0.6.0 documentation marks Cloudflare Workers as compatible but not yet smoke-tested in its CI. The simulator test covers SDK operations; a real Worker/B2 private-bucket smoke test is still required before activation.
- Matching client methods in `src/lib/sanad-api.ts` and expanded Worker API tests.

**Important deployment boundary:** all the API, matching, feed, support, admin, social and media changes listed above are committed to migration-branch source only. They have not yet been deployed to the Cloudflare Worker. The deployed staging version remains the earlier health/session/profile/username slice. No frontend screen has been switched to these endpoints yet.

### Verification status

- Earlier completed workflow run `51279018774` passed algorithm regression tests, repository lint and the GitHub Pages static export build. That run predates the new listings/replies/interactions routes and does not validate them.
- The expanded Worker/API/B2 simulator suite contains 63 focused tests. Full CI run `51287565217` passed all 241 repository tests (0 failures) and the Pages build; latest run `51287801635` also passed all tests and the static build. Migration validation run `51287801601` passed the static build, changed-file lint and media-function syntax check.
- A draft, non-mergeable migration tracking PR is open: https://github.com/snforem-cpu/sanad-app/pull/7. It is a review checkpoint only; do not merge it.
- The preservation branch remains identical to `main`; neither has been modified by this work.

### Remaining blockers before any production cutover

- Run the expanded automated suite and targeted lint successfully; then deploy the complete source to staging only and verify every route over HTTP.
- Provision B2 Worker secrets without exposing them, run real Worker/private-bucket upload/read/delete smoke tests, and migrate existing avatar/cover/legacy media safely.
- Provision the two admin Worker secrets securely and verify admin login, moderation, support reply and expiry behavior.
- Migrate Firebase browser signup/login/session and every Appwrite-backed frontend module through the provider-neutral adapter; do not switch authentication alone.
- Complete push/realtime fallback, support/admin analytics and moderation details, event/outbox delivery and any remaining feature-specific edge cases.
- Run full feature parity, security, browser end-to-end, quota, backup/restore and two-fresh-account acceptance tests.
- Keep `main`, the immutable preservation branch and the live GitHub Pages site unchanged until every blocker is closed and a separate production-cutover review is completed.

### Firebase Auth provisioning gate — resolved

The earlier gate below is superseded: the user registered the SANAD Firebase Web App in the Console, then the GitHub Actions workflow successfully verified and enabled Email/Password sign-in. No Identity Platform upgrade or billing-plan change was performed. A migration-only Firebase client adapter exposes email/password registration/login, password reset, auth-state observation, logout and ID-token retrieval for the provider-neutral API client. Migration CI successfully fetched and committed the browser-public Firebase Web App configuration on 2026-12-23 (commit `4660a876ffbd39ab1204858ff7fd2b02a4e505be`); no service-account credential was committed. The browser UI remains on Appwrite and is not switched.

## Verified Pages API wiring

The GitHub Pages build injects `NEXT_PUBLIC_SANAD_API_URL=https://sanad-api-staging.snforem.workers.dev`. The same origin is used by migration regression builds so the static export is tested with the backend URL configured. The staging Worker is the verified live API endpoint for the initial cutover; the separate production D1/Worker resources remain isolated until their secret provisioning path is completed.
