# SANAD Algorithm Regression Tests

## Purpose

These tests create an executable baseline for the pure matching algorithms before any backend replacement. They are intentionally isolated from Appwrite and do not require secrets, a database, or a payment method.

## Current executable coverage

The Node.js built-in test runner now exercises the production matching module, the pure ranking module used by `src/lib/feed.ts`, the portable SQL schema, collaboration/review rules, messaging rules, support rules, username rules, social-post media limits, profile-media limits and B2 media authorization rules. Pure logic is extracted into the same modules called by production code so tests do not need to import browser/Appwrite clients:

- complementary request/offer matching and its five weighted dimensions;
- exclusion of same-kind listings, the source listing itself, and questions;
- handling of missing comparison fields;
- remote-work compatibility;
- the existing minimum score threshold;
- descending match ordering;
- profile matching from interests, city, and remote availability;
- the existing six-result cap.\n\nFeed ranking coverage also checks Arabic normalization and topic splitting, recency buckets, following preference without gating, topic affinity, unseen-post exploration, creator-exposure balancing, followed-original shares, recent engagement momentum, best-effort creator diversification when alternative creators remain (including the fallback behavior when only two creators exist), active/completed ordering, followed listings, city/remote preference without filtering, and mixed community feeds with and without personalization.

The current suite contains 109 test cases across matching, feed ranking, schema and internal reliability tables, collaboration/reviews, messaging, support, usernames, social-post uploads, profile images and B2 media rules. Run locally with Node.js 22:

```bash
npm run test
```

GitHub Actions runs this suite on pushes to the migration branch and on manual dispatch. It does not deploy the application.

## Deliberately not claimed yet

The feed ranking functions in `src/lib/feed.ts` are not covered by this first suite. That module currently combines ranking logic with Appwrite account/database imports, and its date-dependent recency and daily exploration tie-breakers need a controlled test seam. We should isolate those dependencies and add deterministic feed tests before changing any scoring or ranking behavior.

The migration workflow installs dependencies, runs the regression suite, lints every source/test/function file touched by this migration, and builds the GitHub Pages static export. A repository-wide lint attempt exposed four existing `require()`-style errors in the original Appwrite schema scripts; those unrelated scripts are deliberately left unchanged, and the migration check therefore targets only the files changed here. These checks are isolated to the migration branch and do not deploy the site.\n\nThis suite is not a complete SANAD parity suite. Authentication, profiles, posts, images, replies, messaging, notifications, privacy, moderation, support, and collaboration lifecycle tests remain outstanding.

## Safety boundary

- No production source module or UI was changed to add these tests.
- No Appwrite service or account is accessed by the tests.
- No branch other than `migration/architecture-map-2026-12-22` is targeted.
- The tests do not prove backend migration readiness or live application functionality.


## Additional pure-rule coverage

- Collaboration: owner-only acceptance, both-party completion confirmations, immutable terminal states, participant authorization, cancellation and review eligibility.
- Messaging: message length, stable direct participant ordering, question-chat prohibition, participant fallback and delivery receipt authorization. The handler dispatch now includes `mark-read` and `mark-delivered`; previously those action branches were nested under a dispatcher condition that did not include them.
- Support: ticket categories and field lengths, message lengths, allowed statuses and duplicate-report reopening rules.
- Identity/profile: username normalization, 3–24 character syntax, current-handle and historical-alias conflicts.
- Media: post composer count/size/image-only limits, profile avatar/cover 8 MiB limit, B2 image MIME/35 MiB signed upload limit, public key validation and owner-only delete prefix.

These tests validate the pure production rules, not live provider integration or two-account browser flows.


The schema suite applies both SQL migrations and covers the seven backend-only reliability tables: atomic username reservations, durable notification outbox, rate limits, idempotency records, B2 upload intents, push subscriptions and background jobs. The latest verified run passed 109 of 109 test cases.
