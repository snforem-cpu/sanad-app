# SANAD API Worker (initial staging slice)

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
- `GET /api/v1/session` — verifies a Firebase ID token and returns the signed-in identity plus the member's own profile.
- `GET /api/v1/profiles/{userId}` — public-safe profile fields only; email and phone are never returned.
- `GET /api/v1/profiles/by-username/{username}` — current username and historical alias lookup.
- `GET /api/v1/profiles/username-availability?username=` — authenticated live availability check, allowing the current account to keep its own name.
- `PUT /api/v1/me/profile` — updates only the authenticated member's profile; reserves usernames atomically and preserves historical aliases.

This is a partial API slice, not full SANAD backend parity. Listings, social posts, replies, reactions, messaging, notifications, support, moderation, matching/feed context, presence, collaboration/reviews and media endpoints still require implementation and tests.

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

The Worker currently needs only public configuration for Firebase project ID and the explicit CORS allowlist. Future media and push routes will require server-side B2 and FCM secrets. Never place B2 application keys, service-account private keys or admin secrets in frontend variables or committed files.


## Firebase Authentication provisioning status

The migration branch contains `firebase.json` with only the email/password provider selected. GitHub Actions authenticates to Google Cloud successfully, but the automated `firebase deploy --only auth` step is currently blocked because the Firebase project has no registered Web App and the deployment identity is not allowed to create one. Create a Web App named SANAD in Firebase Console (Project settings → General → Your apps → Add app → Web); do not enable Firebase Hosting. Then rerun the Firebase connection workflow. The existing service account's Firebase Authentication Admin role can then manage the Auth provider configuration. Email/password is not yet verified as enabled, and the browser frontend remains unconnected.
