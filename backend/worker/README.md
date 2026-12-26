# SANAD serverless API Worker

## Current status — do not treat as production-ready

This repository contains the expanded Cloudflare Worker API source for SANAD. The source has been ported onto the current `main` baseline in PR #33, but it is **not deployed as the live application backend**.

- The public frontend on GitHub Pages still uses the existing Appwrite integration.
- The previously deployed `sanad-api-staging` Worker is an older, limited staging version. It exposes health, session/profile and username routes; it is not the expanded API in this source tree.
- The expanded Worker in this branch uses **Cloudflare D1-native email/password accounts and revocable sessions** (`src/native-auth.js`), not Firebase ID-token authentication.
- The expanded Worker has not been connected to the frontend, and no production cutover has occurred.
- Do not enable `workers.dev`, change production routing, merge a frontend cutover, or deploy this Worker until the gates below pass.

## Staging resources already recorded

- Worker: `sanad-api-staging`
- D1 database: `sanad-app-staging`
- D1 database ID: `c67bf4a7-880e-4cd7-9898-3d3141ea8cf9`
- Existing staging Worker bindings: `DB`, `ALLOWED_ORIGINS`, and the Firebase project setting used by the older deployed version.
- The existing staging database previously recorded migrations `0001_initial.sql` and `0002_internal_reliability.sql`. Verify the live migration ledger before applying anything further.

The native-auth migration `0004_cloudflare_native_auth.sql` creates `auth_users` and `auth_sessions`. It must be applied and verified in a staging database before deploying the native-auth Worker. Do not assume the migration has been applied just because the SQL file exists in Git.

## Expanded source API

The source includes routes and server-side behavior for:

- Native email/password registration, login, session validation and logout.
- Member profiles and unique usernames with historical aliases.
- Requests, offers and questions; replies; likes, endorsements and question follows.
- Direct and listing-based conversations, participant-only messages, read/delivery state and presence.
- Private notification inbox, unread counts and authenticated polling updates.
- Collaboration proposals, dual-party completion and eligible reviews.
- Member blocks, privacy-aware search, personalized feeds and smart matching.
- Content-view analytics, member insights, support tickets and separate fail-closed admin routes.
- Private Backblaze B2 media upload intents, server-proxied uploads, ownership checks and signed viewing URLs.

The Worker derives the acting member from a verified server-side session. Request bodies must not be trusted to choose an owner or bypass participant, block, privacy or rate-limit rules.

## Required secrets and external resources

- D1 binding `DB` and explicit `ALLOWED_ORIGINS`.
- Backblaze B2 server secrets `B2_KEY_ID` and `B2_APPLICATION_KEY` for media routes.
- `ADMIN_PASSWORD_HASH` and `ADMIN_SESSION_SECRET` for admin routes. Admin routes must remain unavailable until these are configured securely.
- Push-delivery credentials/configuration are not yet provisioned. The implemented notification polling fallback is not push delivery or WebSocket delivery.
- Never put any of these secrets in the browser bundle, source code, GitHub files or logs.

The existing B2 bucket is private. A real Worker-to-B2 upload, signed-read and delete smoke test is mandatory; simulator tests alone do not establish live storage correctness.

## Required validation gates

1. Verify the no-card/free-tier eligibility and actual quotas for the chosen Cloudflare account and D1 workload. Do not enable paid billing or Cloudflare R2.
2. Apply the D1 migrations to an isolated staging database in order, verify the migration ledger, and test backup/export plus restore before any production data is involved.
3. Deploy the expanded Worker only to an isolated staging endpoint with the public hostname disabled.
4. Run live tests for signup, login, logout, expired/revoked sessions, username races, profile privacy, all API domains, rate limits and cross-account authorization.
5. Run real private-B2 upload, signed viewing, deletion and orphan-cleanup tests with secrets stored only as Worker secrets.
6. Connect a temporary preview of the existing frontend to the staging API and run browser regression tests across all existing screens and interactions. Preserve the visual design and product behavior.
7. Verify that all existing Appwrite-backed frontend modules have been migrated and no production requests still depend on Appwrite.
8. Complete security review, quota/load tests, failure recovery and restore drills before a separately approved production cutover.

## Local development

Copy `wrangler.example.toml` to a local `wrangler.toml`, set only non-secret configuration there, and provide secrets through the Worker secret mechanism. Never commit `wrangler.toml` or secret values.

The GitHub Actions test suite covers the Worker API, B2 simulator and the shared domain-rule modules used by the existing SANAD product. Passing CI is source-level evidence only; it does not prove that the Worker is deployed, that D1/B2 work live, or that the full SANAD frontend is connected.
