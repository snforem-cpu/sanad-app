# SANAD No-Card Infrastructure Assessment

**Assessment date:** 22 December 2026  
**Status:** research and architecture decision record only. No external account was created, no database was provisioned, no credentials were added, and no service was deployed.

## Non-negotiable constraints

- Keep the current GitHub Pages application and its visual/product behavior.
- Do not depend on a payment card or silently enable paid billing.
- Preserve the existing private Backblaze B2 bucket `sanad-community-media` and its existing credentials; do not expose B2 keys to the browser.
- Start with fresh user accounts and data; the five trial accounts are not migration targets.
- Keep the database and API behind a provider-neutral server boundary so a future move does not require a UI redesign.
- Treat quotas as real outage boundaries. A free plan is not an unlimited production guarantee.

## Provider findings from official documentation

### 1. Cloudflare Workers Free + D1 Free

Cloudflare advertises Workers as available free without a credit card. The current Workers Free allowance is 100,000 Worker requests per day and 10 ms CPU time per invocation. D1 is included on Workers Free with:

- 5 million rows read per day;
- 100,000 rows written per day;
- 5 GB total storage across the account;
- up to 10 D1 databases.

**Critical outage behavior:** Cloudflare's D1 FAQ says that when the Free plan reaches its daily read or write limit, D1 queries fail until the quota resets. The September 2026 enforcement notice says data remains stored, but queries return errors until midnight UTC. The Workers daily request cap can return Error 1027.

This is a viable no-card API/database path for a pilot, but it repeats a key risk from the previous backend incident: quota exhaustion can interrupt the app's data operations for the rest of the day. The replacement must monitor usage, index every hot query, batch writes, avoid full-table scans, cache safe public reads, and surface a clear temporary-service message without losing local drafts. It must never treat a D1 quota error as permission to discard user content.

Official sources:
- https://www.cloudflare.com/products/workers/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/d1/reference/faq/
- https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/

### 2. Firebase Authentication on Spark (identity only)

Firebase's Spark plan is explicitly no-cost and does not require payment information. Base Firebase Authentication supports email/password accounts and built-in password-reset and email-verification messages. The documented Spark email quotas include:

- 1,000 address-verification emails per day;
- 150 password-reset emails per day;
- 100 new accounts per hour per source IP;
- registered account count: unlimited.

Use only base Firebase Authentication on Spark. Do not upgrade the project to Identity Platform and do not use Firestore, Cloud Storage, Cloud Functions, Cloud Run or other paid-tier products as part of this no-card design. The Identity Platform upgrade has separate daily-active-user limits and is not required for the intended email/password flow.

Firebase Auth is an identity provider only: it does not replace the SANAD domain database or API. The Worker must verify Firebase ID tokens server-side and use the verified Firebase UID as the stable member identity. Do not trust a user ID supplied in a request body.

Official sources:
- https://firebase.google.com/pricing
- https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
- https://firebase.google.com/docs/auth/limits
- https://firebase.google.com/docs/auth/web/password-auth

### 3. Turso Free (alternative database candidate)

Turso's current Free plan advertises no credit card required, up to 100 databases, 5 GB storage, 500 million row reads per month, 10 million row writes per month, 3 GB monthly sync and one-day point-in-time restore.

However, Turso announced that it joined Supabase in October 2026; its pricing page now states that the service is governed by Supabase Terms of Service. The current public pricing page describes overages as billable when enabled, but the exact no-card behavior at each Free-plan hard limit has not been verified in an actual account.

Turso is therefore a serious alternative to D1 for its much larger stated read/write quotas, but it is **not selected or provisioned yet**. Do not assume the user's prior Supabase account issue is resolved by Turso's separate product, and do not create an account or enable billing without an actual no-card verification.

Official sources:
- https://turso.tech/pricing
- https://turso.tech/blog/turso-is-joining-supabase
- https://supabase.com/terms

### 4. Existing Backblaze B2 media bucket

Backblaze's current pricing states that the first 10 GB of B2 storage is free and includes free egress up to three times the average stored data. The user's existing private bucket and credentials are retained as the media store. The replacement API will issue short-lived upload/download authorizations; the browser must never receive the B2 application key or secret.

Do not enable Cloudflare R2 as a prerequisite. The previous account review found that R2 activation can require a billing method, which violates the no-card requirement.

Official source:
- https://www.backblaze.com/cloud-storage/pricing

## Provisional architecture

The most practical no-card composition to validate is:

1. **Static frontend:** existing GitHub Pages site, unchanged in design and routes.
2. **API and authorization boundary:** Cloudflare Worker on the Free plan.
3. **Identity:** base Firebase Authentication on Spark for email/password, verification and password reset.
4. **Domain database:** evaluate D1 and Turso against the same measured SANAD query workload before locking the database provider. D1 is simpler and more integrated; Turso has higher advertised free read/write allowances but a newer ownership/terms context and unverified Free-plan over-limit behavior.
5. **Media:** existing private Backblaze B2 bucket, accessed only by the server API using secrets.
6. **Push:** Firebase Cloud Messaging can be evaluated as a free push channel; durable in-app notification rows remain the source of truth, with polling fallback. Push failure must never lose a notification.
7. **Realtime:** begin with durable message rows and polling/refresh invalidation; evaluate WebSocket/ Durable Objects only after a usage and quota test. Realtime transport is supplemental, not the message store.

No database sharding across providers is proposed merely to bypass free quotas. Cross-provider transactions would add consistency and recovery risks. The first release should use one authoritative relational store, a transactional outbox for event delivery, idempotency keys for retries, and tested export/restore procedures.

## Validation gates before implementation/cutover

- [ ] Verify Cloudflare Workers Free signup and deployment are available to the actual account without requesting a card.
- [ ] Verify Firebase Spark project creation and email/password auth work without enabling billing or Identity Platform.
- [ ] Verify the existing B2 key has only the required bucket/object permissions and test upload, public-read delivery through signed URLs, delete and restore.
- [ ] If evaluating Turso, verify its signup and Free-plan limits directly, including what happens when each quota is reached; no paid overages.
- [ ] Run a representative load test against indexed queries and realistic SANAD usage patterns.
- [ ] Test quota alarms and graceful degradation before a hard limit.
- [ ] Encrypt database backups and restore one into an empty database.
- [ ] Complete API contract, authorization matrix and full feature-parity tests before changing production adapters.
- [ ] Keep all code on the migration branch until browser E2E and two-fresh-account tests pass.

## Scale honesty

No combination of free tiers guarantees millions of simultaneous active users. Millions of registered accounts (many inactive) is a different workload from millions online at once. The design goal is to preserve all SANAD capabilities and make the backend replaceable as usage grows—not to promise unlimited free capacity. A paid upgrade may eventually be necessary, and the no-card constraint means that a future provider must also be chosen for an accessible no-card path or self-hosted migration.


## Operational validation update — 23 December 2026

The following items have since been completed in the user's actual accounts; this update supersedes the earlier statement that no resources had been provisioned. The historical provider research and quota caveats above remain unchanged.

- Cloudflare account access was verified. A D1 database named `sanad-app-staging` was created in the account, and the two SQL migrations were applied. A direct query confirmed both migration records and the expected 22 domain tables plus the internal reliability tables.
- A Worker named `sanad-api-staging` was deployed to staging and its D1 binding was verified. Its configuration now includes the public Firebase project ID `sanad-cb730` as a plain-text environment binding; this value is not a secret.
- The Worker hostname `sanad-api-staging.snforem.workers.dev` is configured but remains disabled. No custom domain or production route is attached. The Worker remains inaccessible publicly pending full API implementation and security review.
- A GitHub Actions test successfully authenticated to Google Cloud using the repository secret `FIREBASE_SERVICE_ACCOUNT_JSON` and successfully read Firebase project metadata for `sanad-cb730`. This verifies the GitHub-to-Google service-account access path only; it does **not** verify that Firebase email/password sign-in is enabled or that browser signup/login works.
- The service-account JSON is held only as a GitHub Actions secret. It must never be committed, printed in logs, or shared in chat. Rotate the key immediately if exposure is suspected.

Still unverified: Firebase Spark email/password provider configuration and end-to-end browser authentication; B2 key permissions and complete media flows; encrypted D1 backups and a successful restore; quota alerts/behavior; full API parity; and end-to-end tests with two fresh accounts. No live frontend adapter has been switched, no trial accounts/data have been restored, and no production deployment has occurred.


### Firebase Authentication provisioning follow-up — 23 December 2026

- Added a root `firebase.json` on the migration branch with only `auth.providers.emailPassword: true`; no Google, anonymous, phone or other sign-in providers are enabled by this configuration.
- Added a CI deployment step using Google Application Default Credentials to run `firebase deploy --only auth`, followed by a read-only configuration check.
- The first automated deployment attempt did not complete: Firebase CLI reported that no Firebase Web App exists and attempted to create a default Web App. The service account's current Firebase Authentication Admin role does not include `firebase.clients.create`, which is required to add a Firebase app. Do not grant the broad Firebase Admin role as a shortcut; it includes billing-plan update permission. The narrow unblock is to create the SANAD Web App once in Firebase Console, then rerun the workflow. The service account already has Firebase Authentication Admin for the Auth configuration operation itself.
- Until the Web App exists and the deployment/readback pass, email/password authentication is **not yet verified as enabled**. Do not connect the browser UI to Firebase yet.
