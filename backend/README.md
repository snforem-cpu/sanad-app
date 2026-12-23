# SANAD backend preparation

This directory contains provider-neutral database migrations for the future SANAD API. Nothing here is deployed or connected to a hosted database yet.

## Migration order

1. `migrations/0001_initial.sql` — 22 user-facing domain tables plus the migration ledger.
2. `migrations/0002_internal_reliability.sql` — seven server-only tables for username reservations, notification outbox, rate limits, idempotency, media upload intents, push subscriptions and background jobs.

The migrations use SQLite-compatible SQL so the same domain schema can be evaluated against Cloudflare D1 and Turso. The selected hosted database is still pending a verified no-card account and quota test.

## Test

The repository's Node.js test suite executes both SQL migrations in an in-memory SQLite database, checks idempotency and verifies key constraints and indexes:

```bash
npm run test
```

## Safety

- Do not apply migrations to a live or production database until provider access, backup and restore are verified.
- No data from the five trial accounts is required; the replacement starts with new accounts and new data.
- No Appwrite export or recovery is part of this migration.
- The database is authoritative for application data; the API, not the browser, enforces row ownership and privacy.
- No foreign-key cascade behavior was added. The API must validate references and explicitly perform safe cleanup.
- Keep B2 credentials, Firebase service credentials, admin secrets and API secrets out of the browser bundle and repository.
- Preserve the existing B2 bucket and public image-display behavior through short-lived server-authorized URLs.
