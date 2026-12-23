# SANAD API Worker (staging deployment and migration-branch source)

This Worker is deployed on the migration branch as an isolated **staging** service. It is not connected to the GitHub Pages frontend, and its `workers.dev` hostname remains disabled. The production site, `main`, and the immutable preservation branch are unchanged.

## Staging resources

- Worker: `sanad-api-staging`
- D1 database: `sanad-app-staging`
- D1 database ID: `c67bf4a7-880e-4cd7-9898-3d3141ea8cf9`
- Firebase project ID: `sanad-cb730`
- Worker bindings: `DB`, `ALLOWED_ORIGINS`, and `FIREBASE_PROJECT_ID`
- Public hostname: configured but disabled; do not enable it until the full API and security review pass.

The staging database has the two migrations applied and recorded in `schema_migrations`. The initial SQL defines all 22 SANAD domain tables; the second migration adds seven internal reliability tables.

## Implemented routes

- `GET /health` — database connectivity check.
- `GET /api/v1/session` — verifies a Firebase ID token and returns the signed-in identity plus the member's public-safe profile.
- `GET /api/v1/me/profile` — returns private email/phone fields only to the authenticated owner.
- `GET /api/v1/profiles/{userId}` — public-safe profile fields only; email and phone are never returned.
- `GET /api/v1/profiles/by-username/{username}` — current username and historical alias lookup.
- `GET /api/v1/profiles/username-availability?username=` — authenticated live availability check, allowing the current account to keep its own name.
- `PUT /api/v1/me/profile` — updates only the authenticated member's profile; reserves usernames atomically and preserves historical aliases.

These are the only routes currently deployed to the staging Worker. The migration branch contains a much broader source-only API implementation described below; it has not yet been deployed or wired into the frontend.

## Security behavior

- Firebase ID tokens are verified using Google's published RS256 signing keys, project audience, issuer, expiry, issue time, auth time and UID claims.
- The API derives the actor UID from the verified token. Request bodies cannot select another member's profile.
- CORS uses an explicit origin allowlist; no wildcard origin or credentialed CORS.
- Public profile serialization omits email and phone.
- Username current/alias reservations share one case-insensitive unique namespace.
- Profile updates use an atomic D1 batch. A uniqueness race rolls back the entire update.
- Error responses do not disclose SQL, stack traces, provider secrets or token details.

## Local development

Copy `wrangler.example.toml` to `wrangler.toml` only for local development, then use the staging resource IDs above and configure the Firebase project ID. Apply SQL migrations in order before starting the Worker.

Do not enable the public `workers.dev` hostname or connect the frontend until:
1. Firebase email/password signup, login, logout and session restoration are tested end-to-end on the Spark plan without billing or Identity Platform;
2. all API domains and server-side authorization rules are implemented;
3. B2 upload, signed viewing, deletion and ownership checks pass with the existing private bucket;
4. D1 export/backup and restore have been tested;
5. the full feature-parity, security and browser regression suites pass.

The D1 binding remains a provisional launch choice subject to measured workload and free-tier quota validation. Do not enable paid billing or Cloudflare R2.

## Secrets

The deployed staging Worker currently needs only the public Firebase project ID and explicit CORS allowlist. The source-only media and admin routes additionally require server-side Worker secrets `B2_KEY_ID`, `B2_APPLICATION_KEY`, `ADMIN_PASSWORD_HASH` and `ADMIN_SESSION_SECRET`; these have not been provisioned. Push delivery secrets/configuration are also not set. Never place B2 application keys, service-account private keys or admin secrets in frontend variables or committed files.


## Firebase Authentication provisioning status — verified 2026-12-23

- Firebase project: `sanad-cb730`.
- A Firebase Web App named SANAD has been registered in the Firebase Console; Firebase Hosting was not enabled.
- Email/Password sign-in is enabled and requires passwords. The GitHub Actions run `51278322634` completed successfully and verified the provider configuration through the Identity Toolkit Admin API.
- The workflow uses the repository secret `FIREBASE_SERVICE_ACCOUNT_JSON`; its value must never be printed, copied into source, or exposed to the browser.
- The migration branch now uses Firebase Authentication in the auth panel and Firebase-authenticated SANAD API adapters across the frontend service modules; the Appwrite SDK dependency and Appwrite client module have been removed from the migration branch. The existing UI composition is retained.
- The frontend is still **not connected to a deployed expanded Worker**: `NEXT_PUBLIC_SANAD_API_URL` is unset, the deployed Worker has only the initial session/profile/username slice, and the expanded Worker source remains undeployed. Do not treat successful static CI as live integration or launch readiness.
- `src/lib/firebase-client.ts` provides email/password registration/login, password reset, auth-state observation, logout and Firebase ID-token retrieval. The public Firebase Web App configuration was fetched and committed on 2026-12-23 (commit `4660a876ffbd39ab1204858ff7fd2b02a4e505be`); only browser-public values were committed, never a service-account credential.
- The separate quality run `51278322551` passed the algorithm regression tests, repository lint and static Pages build.

## Expanded migration-branch API source (not deployed)

The Worker now includes a first listings slice, still staging-only:

- `GET /api/v1/listings`: public listing feed with bounded pagination, optional city/status/type filters, and authenticated two-way block filtering when a Firebase bearer token is supplied.
- `POST /api/v1/listings`: authenticated creation; owner ID and display name come from the verified Firebase identity/profile, not client input; field sizes, type, skills and remote flag are validated; IP and per-user rate limits apply.
- `PATCH /api/v1/listings/{id}/status`: authenticated owner-only status changes, with IP and per-user rate limits.
- `src/lib/sanad-api.ts` exposes matching client methods, but application screens are not switched to them yet.
- These new routes are currently in the migration-branch source only. They have **not** been deployed to the staging Worker; the deployed version remains the earlier health/session/profile/username slice.
- The expanded Worker/API/B2 simulator files contain 63 focused tests. The full repository CI run `51287565217` passed all 241 tests (0 failures) and the Pages build. The latest run `51287801635` also passed all tests and the static build. Migration validation run `51287801601` passed the static build, changed-file lint and media-function syntax check.

Additional question and interaction routes are now implemented in the same staging Worker:

- `GET/POST /api/v1/listings/{id}/replies`: read replies and create answers only on question posts; ownership identity is server-derived, blocked-member pairs are rejected/filtered, and a persistent notification is inserted with the answer.
- `GET/POST /api/v1/interactions`: retrieve like/endorse summaries and toggle a member's own reaction; targets and ownership are validated, block rules apply, and like notifications are persisted.
- `GET /api/v1/question-follows` and `POST /api/v1/question-follows/{listingId}`: return follower summaries and toggle subscriptions only for questions, with block checks and persistent notifications.
- IP and/or per-user rate limits protect the new write and summary routes. The client adapter exposes corresponding methods.
- Conversations now support listing-based and direct starts (with `direct` sentinel and unique participant pairs), participant-only message reads/sends, block enforcement, persisted message notifications, delivered/read timestamps, presence heartbeat/lookup, latest-message summaries and unread counts. Matching methods are exposed through the client adapter.
- An authenticated polling fallback returns only the member's participant-scoped recent messages and recipient-scoped notifications, ordered by server timestamps. This is a polling API, not a push/WebSocket delivery claim.
- Private notification inbox, unread counts, recipient-only mark-read/mark-all-read, and member notification creation are implemented. Member-created notices reuse the existing allowlist and are accepted only when the underlying follow/like/comment/share/reply/message event is verified server-side; unread duplicates are suppressed.
- Collaboration lifecycle supports proposals, owner acceptance, dual-party completion confirmation, cancellation, participant-scoped listing, and reviews only after completed offers by the requester; one review per collaboration is enforced. Public member rating aggregates are available without exposing private profile fields.
- Member block management supports authenticated list/block/unblock operations, verifies the target profile, prevents self-blocking, and keeps each member's block list private.
- Cross-domain search covers public member profiles, open listings and social post text, with bounded queries/results and two-way block filtering for signed-in users; it never returns profile email or phone.
- Personalized social/listing/community feed endpoints reuse the existing pure ranking algorithms and context builder (recency buckets, topics/interests, following, followed questions, unseen exploration, creator balance/diversification, listing status/city/remote fit, and engagement momentum). Feed events derive owner/city/topics from the target record; impression events are deduplicated for 24 hours.
- Smart matching endpoints reuse the existing `rankMatches` and `rankProfileMatches` algorithms without changing their weights or thresholds. Listing matches exclude same-kind/questions and score skills 35%, category 25%, location/remote 15%, availability 15%, terms 10%; missing comparison fields are omitted. Profile matches use the existing interests/city/remote scoring and exclude the member's own listings. Both filter blocked members.
- Content views use the existing SHA-256 content-scoped viewer pseudonym and 30-minute deterministic row ID, skip owners/blocked viewers, and store the normalized source in the existing `feed_events.city` field. Member insights are owner-scoped and aggregate posts, listings, replies, engagements, pseudonymous views/reach and source breakdown without exposing viewer account IDs.
- Member support tickets support create/list/get/reply with requester-only access, ticket event history and status reopening on user reply. Recognized report references are resolved server-side to their true owner, stored in `reports`, linked to the support ticket, and duplicate active reports are rejected.
- Admin routes are implemented separately from member authentication: PBKDF2 password-hash verification, short-lived HMAC-signed admin sessions, ticket list/detail/status/reply, and a public-field-only member list. They fail closed with `admin_not_configured` until `ADMIN_PASSWORD_HASH` and `ADMIN_SESSION_SECRET` are configured as Worker secrets. These secrets have not been configured or exposed in this work.
- Social posts now accept text and verified B2 image intents; feed/profile listing, create/edit/delete, sharing, likes, comments, follow/unfollow, follower lists/state, counts, and pinned posts are implemented in source.
- B2 media source includes authenticated upload-intent creation, a Worker-proxied PUT (so the private bucket needs no browser CORS rule), content-type/size/signature checks, object HEAD verification before attachment, profile avatar/cover attachment, and one-hour signed viewing only for attached/referenced keys. Post limits are five images, 15 MiB per image and 35 MiB total; only JPEG/PNG/WebP/GIF are accepted. SVG and video are rejected.
- A conservative Sunday 03:17 UTC scheduled cleanup is defined in the Wrangler example. It only hides issued/deleted objects or attached objects whose resource no longer references them, and only after seven days; attached resources still referenced by a live post/profile are never touched. The trigger is not deployed yet.
- B2 is not live yet: the Worker requires `B2_KEY_ID` and `B2_APPLICATION_KEY` secrets, which have not been provisioned on the Worker. The existing GitHub repository secrets do not automatically become Worker secrets. The `workers.dev` hostname remains disabled, and no frontend screen is switched to the new API.
- The Backblaze-maintained `@backblaze-labs/b2-sdk` is pinned at `0.6.0`, with explicit B2 S3 region `eu-central-003`; its documentation describes Cloudflare Workers as a compatible target but explicitly notes that a Workers runtime smoke test is not yet part of its CI. The new B2 simulator test checks SDK signing/metadata behavior, but a real Worker + private B2 upload/read/delete smoke test remains mandatory before enabling media routes.
- Regression tests cover question-only replies, notification creation, block enforcement, like toggling/summaries and question-follow toggling.

The migration branch now contains source for listings/replies/interactions, messaging/presence, notifications, support/admin, collaborations/reviews, social posts/follows/comments, B2 media, search, personalized feeds, matching and privacy-preserving insights. This is still not full application parity: the frontend remains on Appwrite, the expanded Worker source is not deployed, real Worker/B2 smoke tests and admin/B2 secrets are outstanding, and push/WebSocket delivery plus final moderation/acceptance checks remain. The deployed staging Worker has not been made public.

## Current completion boundary

The deployed Worker is still a small staging slice; the migration branch contains the expanded source described above. The 241-test CI suite and Pages build passed on the tested source revision. Remaining work includes the real Worker/private-B2 smoke test, secure B2/admin secret provisioning, completing push/outbox and remaining moderation behavior, migrating all Appwrite-backed frontend modules behind the provider-neutral adapter, and browser/backup/restore/security acceptance tests. Only after all gates pass may a separate production cutover be considered.

Do not enable the `workers.dev` hostname, attach the frontend, alter `main`, merge the migration branch, or enable paid Cloudflare/Firebase services as part of this staging work.


- The obsolete Appwrite media-deployment workflow is now disabled on this migration branch. Its last in-flight run stopped at the Appwrite preflight with HTTP 402 before the function deployment step; it did not deploy an Appwrite function. Its restricted Backblaze CORS setup step did complete for the GitHub Pages origin; the bucket remains private.