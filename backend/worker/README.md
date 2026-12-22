# SANAD API Worker (initial slice)

This is an isolated backend implementation on the migration branch. It is not deployed and is not yet connected to the GitHub Pages frontend.

## Implemented routes

- `GET /health` — database connectivity check.
- `GET /api/v1/session` — verifies a Firebase ID token and returns the signed-in identity plus the member's own profile.
- `GET /api/v1/profiles/{userId}` — public-safe profile fields only; email and phone are never returned.
- `GET /api/v1/profiles/by-username/{username}` — current username and historical alias lookup.
- `GET /api/v1/profiles/username-availability?username=` — authenticated live availability check, allowing the current account to keep its own name.
- `PUT /api/v1/me/profile` — updates only the authenticated member's profile; reserves usernames atomically and preserves historical aliases.

## Security behavior

- Firebase ID tokens are verified using Google's published RS256 signing keys, project audience, issuer, expiry, issue time, auth time and UID claims.
- The API derives the actor UID from the verified token. Request bodies cannot select another member's profile.
- CORS uses an explicit origin allowlist; no wildcard origin or credentialed CORS.
- Public profile serialization omits email and phone.
- Username current/alias reservations share one case-insensitive unique namespace.
- Profile updates use an atomic D1 batch. A uniqueness race rolls back the entire update.
- Error responses do not disclose SQL, stack traces, provider secrets or token details.

## Local development

Copy `wrangler.example.toml` to `wrangler.toml`, replace the D1 database ID only after creating and validating a no-card account, and configure the Firebase project ID. Apply SQL migrations in order before starting the Worker.

Do not run `wrangler deploy` until:
1. Cloudflare Workers/D1 no-card signup is verified;
2. Firebase Spark email/password authentication is verified without billing or Identity Platform;
3. D1 migration and backup/restore tests pass;
4. the full API feature set and browser parity suite are complete.

The D1 binding is provisional. The SQL schema is portable SQLite and the Worker data access is isolated behind `createD1Store`; Turso remains an alternative pending no-card account validation. Do not enable paid billing or Cloudflare R2.

## Secrets

The Worker needs only public configuration for Firebase project ID and the explicit CORS allowlist in this first slice. Later media and push routes will require server-side B2 and FCM secrets. Never place B2 application keys, service-account private keys or admin secrets in frontend variables or committed files.
