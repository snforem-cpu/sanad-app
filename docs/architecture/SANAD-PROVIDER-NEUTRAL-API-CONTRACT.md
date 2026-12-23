# SANAD Provider-Neutral Backend API Contract

**Status:** design contract for the replacement backend; not deployed and not wired to the live app.  
**Compatibility rule:** keep every current route, component, visual element, interaction and user-facing workflow. Existing `src/lib/*` domain modules become thin adapters to this API; React pages/components should not need a redesign.

## 1. Runtime topology

- Frontend remains the current static Next.js export on GitHub Pages.
- A server-side API (provisionally Cloudflare Worker) is the only application-data gateway.
- Firebase Authentication (Spark, base email/password only) is the identity issuer if its no-card account validation succeeds.
- The API verifies identity tokens on every protected request and derives the actor UID from the verified token, never from a request body.
- One relational database is the authoritative source for application data. D1 and Turso are candidates; do not dual-write or split a transaction across them.
- The existing private Backblaze B2 bucket stores images. The API signs upload and read URLs; B2 credentials never reach the browser.
- Durable notification records and message rows are stored in the database. Push delivery is an optional side effect.

## 2. Common HTTP contract

### SQLite/Appwrite compatibility mapping

The SQL schema uses portable snake_case columns. The API serializer must preserve the current Appwrite-shaped fields expected by the existing client adapters:

- `id` → `$id`;
- `created_at` → `$createdAt` (backend row creation time);
- `updated_at` → `$updatedAt`;
- `created_at_value` → `createdAt` (the application's own timestamp);
- `updated_at_value` → `updatedAt`;
- `skills_json` → parsed `skills: string[]`;
- `participant_ids_json` → parsed `participantIds: string[]`;
- `media_keys_json` → `mediaKeys` string containing JSON, matching the current social-post type.

Do not collapse backend metadata time and domain time into one field. Current list ordering sometimes uses `$createdAt`, while domain logic uses `createdAt`. Keep both. Do not return client-editable Appwrite `$permissions`; the API enforces access control on every request and may return a read-only compatibility shape only if a verified callsite requires it.

The special `feed_events.city` value is dual-use: it can hold a member city or a `source:<name>` content-view marker. Preserve it as-is until the event model is explicitly versioned.


Base path: `/api/v1`.

### Request rules

- JSON request/response bodies use UTF-8 and `application/json`.
- Protected routes require `Authorization: Bearer <Firebase ID token>`.
- Browser origin allowlist is explicit: production GitHub Pages origin and approved preview origins only. Do not use wildcard CORS with credentials.
- IDs are opaque stable strings (UUID/ULID); timestamps are ISO-8601 UTC strings.
- List endpoints use cursor pagination, not unbounded offset scans. Responses include `items` and `nextCursor`.
- Mutating requests that can be retried accept an `Idempotency-Key`; duplicate retries return the original logical result.
- All request bodies are schema-validated, length-limited and type-checked before database access.
- The API returns structured errors with stable codes, user-safe Arabic messages, and an HTTP status. Never return provider SQL, stack traces, secrets, tokens or internal table names.

### Standard error codes

| HTTP | Code | Meaning |
|---|---|---|
| 400 | `invalid_input` | Invalid field, malformed body or unsupported value |
| 401 | `unauthenticated` | Missing, expired or invalid identity token |
| 403 | `forbidden` | Authenticated actor lacks permission |
| 404 | `not_found` | Resource missing or intentionally concealed by privacy rules |
| 409 | `conflict` | Unique constraint, stale state or invalid lifecycle transition |
| 413 | `media_too_large` | File/count/combined-size limit exceeded |
| 429 | `rate_limited` | Per-user/IP/action rate limit |
| 503 | `temporarily_unavailable` | Provider quota/outage; client must preserve drafts and retry safely |

Quota failures must map to `503` or a dedicated stable `service_quota_exceeded` code, never to an empty success response. The frontend must not delete unsent content or show a false success.

## 3. Identity and member profile

Authentication is handled by Firebase Auth client SDK for create-account, sign-in, sign-out, email verification and password reset. The backend validates ID tokens and uses the verified UID.

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/session` | Auth | Current identity plus own profile and capabilities |
| GET | `/profiles/{userId}` | Public | Public member profile |
| GET | `/profiles/by-username/{username}` | Public | Current or historical username lookup |
| GET | `/profiles/username-availability?username=` | Public | Live username availability |
| PUT | `/me/profile` | Owner | Update username, display name, bio, city, interests, website and contact fields |
| GET | `/profiles/{userId}/posts` | Public | Member posts |
| GET | `/profiles/{userId}/listings` | Public | Member questions, requests and offers |
| GET | `/profiles/{userId}/replies` | Public | Member replies |

Username reservation is transactional: normalize, validate, check current handles and historical aliases, then reserve the new handle and preserve the old alias atomically. The unique database constraint is the final race-condition guard. Never expose private email/phone values in public profile reads.

## 4. Posts, comments, sharing and reactions

| Method | Endpoint | Access |
|---|---|---|
| GET | `/posts` | Public, block-filtered for signed-in viewer |
| POST | `/posts` | Auth |
| GET | `/posts/{postId}` | Public |
| PATCH | `/posts/{postId}` | Owner |
| DELETE | `/posts/{postId}` | Owner |
| POST | `/posts/{postId}/share` | Auth |
| PUT | `/posts/{postId}/pin` | Owner |
| DELETE | `/posts/{postId}/pin` | Owner |
| GET | `/posts/{postId}/counts` | Public counts; viewer-specific liked state only to that viewer |
| GET | `/posts/{postId}/comments` | Public |
| POST | `/posts/{postId}/comments` | Auth |
| DELETE | `/comments/{commentId}` | Comment owner or authorized moderation |

Preserve the current behavior: up to five images per post; 15 MiB per image; 35 MiB total; image formats only; no video upload. Shared posts retain the original post relationship and must not duplicate original media objects. Like uniqueness remains one reaction per (post, user). Comments, shares and likes create durable notifications through the event outbox.

## 5. Questions, listings, replies and interactions

| Method | Endpoint | Access |
|---|---|---|
| GET | `/listings` | Public, block-filtered for signed-in viewer |
| POST | `/listings` | Auth |
| GET | `/listings/{listingId}` | Public |
| PATCH | `/listings/{listingId}` | Owner |
| DELETE | `/listings/{listingId}` | Owner |
| PATCH | `/listings/{listingId}/status` | Owner; validated lifecycle |
| GET | `/listings/{listingId}/replies` | Public |
| POST | `/listings/{listingId}/replies` | Auth |
| PATCH | `/replies/{replyId}` | Reply owner |
| DELETE | `/replies/{replyId}` | Reply owner or authorized moderation |
| PUT | `/listings/{listingId}/interactions/{reactionType}` | Auth |
| DELETE | `/listings/{listingId}/interactions/{reactionType}` | Actor |
| PUT | `/replies/{replyId}/interactions/{reactionType}` | Auth |
| DELETE | `/replies/{replyId}/interactions/{reactionType}` | Actor |
| PUT | `/questions/{listingId}/follow` | Auth |
| DELETE | `/questions/{listingId}/follow` | Actor |

Keep separate semantics for like, interested, endorse and question-follow. A question is not a request/offer for matching and must not receive service-offer behavior. Keep the existing Arabic reason labels, 20-point match threshold and weights: skills 35%, category 25%, location/remote 15%, availability 15%, terms 10%.

## 6. Social follows, blocks, feed and insights

| Method | Endpoint | Access |
|---|---|---|
| GET | `/profiles/{userId}/followers` | Public, block-filtered |
| GET | `/profiles/{userId}/following` | Public, block-filtered |
| PUT | `/profiles/{userId}/follow` | Auth |
| DELETE | `/profiles/{userId}/follow` | Actor |
| GET | `/me/blocks` | Auth |
| PUT | `/blocks/{userId}` | Auth |
| DELETE | `/blocks/{userId}` | Actor |
| GET | `/feed/context` | Auth; own interests/follows/seen/exposure only |
| POST | `/feed/events` | Auth; actor is token UID |
| GET | `/insights/me` | Auth; own data only |
| POST | `/content-views` | Public content view; viewer pseudonym generated server-side |

Mutual blocks hide both accounts' content from each other and prevent follow, message, comment, share, reaction and collaboration actions. Feed events are private to the actor; a visitor must never be able to read another member's interests, event history, seen posts or impression counts. Content-view pseudonyms are generated server-side and remain content-scoped. Keep view deduplication at one view per content per 30-minute window and exclude the owner's own views.

The production feed ranking remains the exact tested implementation in `src/lib/feed-ranking.ts`; no backend migration may alter its weights, recency buckets, momentum, exploration tie-break, or best-effort creator diversification.

## 7. Messaging, notifications and presence

| Method | Endpoint | Access |
|---|---|---|
| GET | `/conversations` | Auth; participants only |
| POST | `/conversations/direct` | Auth; validated target and mutual-block checks |
| GET | `/conversations/{id}/messages` | Participants only |
| POST | `/conversations/{id}/messages` | Participants only |
| POST | `/messages/{id}/delivered` | Recipient only |
| POST | `/messages/{id}/read` | Recipient only |
| GET | `/notifications` | Auth; recipient only |
| GET | `/notifications/unread-count` | Auth |
| POST | `/notifications/{id}/read` | Recipient only |
| POST | `/notifications/read-all` | Auth; own notifications only |
| PUT | `/presence/heartbeat` | Auth; UID from token |
| GET | `/presence/{userId}` | Public last-seen/presence policy |

Messaging must retain participant checks, self-contact prevention, mutual-block checks, prohibition on starting a private conversation from a question post, durable sent/delivered/read timestamps, conversation activity ordering and unread counts. Canonicalize the two participant UIDs lexicographically for both direct and listing conversations; this makes both directions resolve to the same thread and matches the unique pair/listing index. The source audit also found that the legacy function's `mark-read` and `mark-delivered` branches were unreachable because its outer action dispatcher omitted those action names; the migration-branch handler now routes both through the authenticated action path and has regression coverage. Message and notification writes must be transactionally persisted before push is attempted. Do not expose a generic member-controlled notification creation endpoint: the legacy generic action checked type/target allowlists but did not prove that the corresponding follow/like/comment/share/message event actually occurred. In the replacement, domain mutations create their own recipient notifications server-side within the same transaction/outbox; push is only dispatched afterward. Push is not the source of truth; the UI keeps its current in-app notification and fallback refresh behavior.

## 8. Collaboration lifecycle, reviews and moderation

| Method | Endpoint | Access |
|---|---|---|
| POST | `/collaborations` | Auth; valid listing owner/requester pair |
| GET | `/collaborations` | Participants only |
| PATCH | `/collaborations/{id}/status` | Participants, transition rules enforced |
| POST | `/collaborations/{id}/confirm-completion` | Each participant once |
| POST | `/collaborations/{id}/reviews` | Eligible requester after completed state |
| POST | `/reports` | Auth |
| GET | `/support/tickets` | Ticket owner |
| POST | `/support/tickets` | Auth |
| POST | `/support/tickets/{id}/messages` | Ticket owner |
| POST | `/admin/session` | Admin credentials, rate limited |
| GET | `/admin/*` | Valid signed admin token only |
| POST | `/admin/*` | Valid signed admin token only |

Keep collaboration statuses `proposed`, `in_progress`, `completed`, `cancelled`. Only the offer owner may accept a proposal. Both participants must confirm completion; one confirmation is not enough. Completed/cancelled states are immutable. Reviews are only allowed after completion and only the eligible requester can review the offer owner once. Ratings remain on eligible service offers/collaborations and are not public profile ratings.

Reports create private support tickets; support tables are never publicly readable. Admin session signing secret and admin password stay in server-side secrets; signed HMAC-SHA256 admin tokens retain the current eight-hour expiry and browser session behavior. The token signing/verification helpers now have isolated regression tests. The legacy admin login limiter is held in an in-memory isolate map and can reset across instances; the replacement must use the durable `api_rate_limits` table with hashed IP/action buckets, not process memory. Every admin mutation emits a support audit event.

## 9. Media contract (existing B2 bucket)

| Method | Endpoint | Access |
|---|---|---|
| POST | `/media/upload-intents` | Auth; purpose is post/avatar/cover |
| POST | `/media/complete` | Auth; verifies ownership, MIME, size and intent |
| GET | `/media/{mediaId}/view` | Public only when attached to a public post/profile |
| DELETE | `/media/{mediaId}` | Owner; no shared/original media deletion |

- Keep the bucket private. The API returns a short-lived signed upload URL and an opaque object key.
- Upload intents bind user UID, allowed purpose, MIME, maximum size and expiry.
- On completion, the server verifies the object exists and that the caller owns the upload intent before attaching it to a row.
- Public image display remains public at the application layer through a server-authorized short-lived view URL; never expose B2 keys.
- A post image may be deleted only after proving no other post/share/profile references it. Keep orphan cleanup conservative and retain the current seven-day safety age.
- Profile avatar/cover maximum remains 8 MiB each; images only.

## 10. Internal reliability tables

The user-facing 22-table model is supplemented by `backend/migrations/0002_internal_reliability.sql`:

- `username_reservations`: one atomic case-insensitive namespace across current usernames and historical aliases, preventing cross-table races.
- `notification_outbox`: durable notification/push jobs written with domain changes; push retries never lose the in-app notification.
- `api_rate_limits`: per-user/IP/action counters using hashed bucket keys and bounded windows.
- `idempotency_keys`: replay-safe results for retryable mutations.
- `media_upload_intents`: binds a B2 object key, user, purpose, MIME, size and expiry before media can be attached to a post/avatar/cover.
- `push_subscriptions`: private FCM/browser push tokens, never exposed in public profile responses.
- `background_jobs`: durable orphan cleanup and other scheduled maintenance with retry state.

These are backend-only tables. They do not add or remove user-visible features. Outbox and upload-intent transitions must be conditional and idempotent; expired or failed jobs must remain inspectable and must not delete referenced media.

## 11. Transactional invariants and security checklist

1. Unique username and alias reservation is atomic.
2. Every protected operation derives actor UID from verified auth token.
3. All row ownership, participant, block and admin checks occur on the server, not only in UI.
4. Notifications are persisted before push; event outbox is idempotent.
5. Collaboration state transition and participant confirmation are atomic.
6. Reviews are inserted once under a unique constraint.
7. Message send, conversation last-activity update and durable notification are committed together.
8. Upload intent, media attachment and deletion ownership are checked server-side.
9. Every public list honors mutual block visibility and moderation visibility rules.
10. Support data, private messages, presence heartbeat writes, feed preferences and insights are protected.
11. Rate-limit signup, login, username probes, message send, reports, admin login and media intent creation.
12. Apply explicit CORS, origin validation, content length caps, safe logging, request IDs and abuse controls.
13. Encrypt backups outside the primary database provider and run restore drills.
14. No API secret, B2 application key, admin signing key or service-account private key appears in the frontend bundle or logs.

## 12. Adapter implementation boundary

The existing modules below become API adapters while retaining their exported function signatures wherever practical:

- `appwrite.ts` → remove only after all callsites move to the API client and Firebase Auth.
- `community.ts`, `content-views.ts`, `feed.ts`, `insights.ts`, `interactions.ts`, `listings.ts`, `matching.ts`, `messaging.ts`, `replies.ts`, `social.ts`, `support.ts` → keep public exports/UI-facing data shapes; replace data access behind them.
- `media-storage.ts` and `social-post-media.tsx` → preserve UI contract while using B2 upload intents and server view URLs.
- `auth-panel.tsx` → retain layout and validation text while replacing Appwrite Account calls with Firebase Auth SDK.
- `suggested-members.tsx` → remove direct database access and use the same API adapters.

This contract is not authorization to cut over production. Implementation starts on the migration branch only, with database schema migrations, API integration tests, security tests and two-fresh-account browser tests. Production stays on the original baseline until every gate passes.
