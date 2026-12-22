# SANAD Algorithm Regression Tests

## Purpose

These tests create an executable baseline for the pure matching algorithms before any backend replacement. They are intentionally isolated from Appwrite and do not require secrets, a database, or a payment method.

## Current executable coverage

The Node.js built-in test runner exercises the production matching module and the pure ranking module used by `src/lib/feed.ts`. Feed scoring was moved unchanged into `src/lib/feed-ranking.ts` so the exact production functions can be tested without importing browser/Appwrite clients:

- complementary request/offer matching and its five weighted dimensions;
- exclusion of same-kind listings, the source listing itself, and questions;
- handling of missing comparison fields;
- remote-work compatibility;
- the existing minimum score threshold;
- descending match ordering;
- profile matching from interests, city, and remote availability;
- the existing six-result cap.\n\nFeed ranking coverage also checks Arabic normalization and topic splitting, recency buckets, following preference without gating, topic affinity, unseen-post exploration, creator-exposure balancing, followed-original shares, recent engagement momentum, best-effort creator diversification when alternative creators remain (including the fallback behavior when only two creators exist), active/completed ordering, followed listings, city/remote preference without filtering, and mixed community feeds with and without personalization.

Run locally with Node.js 22:

```bash
npm run test
```

GitHub Actions runs this suite on pushes to the migration branch and on manual dispatch. It does not deploy the application.

## Deliberately not claimed yet

The feed ranking functions in `src/lib/feed.ts` are not covered by this first suite. That module currently combines ranking logic with Appwrite account/database imports, and its date-dependent recency and daily exploration tie-breakers need a controlled test seam. We should isolate those dependencies and add deterministic feed tests before changing any scoring or ranking behavior.

The migration workflow installs dependencies, runs the regression suite, lints every source/test file touched by this migration, and builds the GitHub Pages static export. A repository-wide lint attempt exposed four existing `require()`-style errors in the original Appwrite schema scripts; those unrelated scripts are deliberately left unchanged, and the migration check therefore targets only the files changed here. These checks are isolated to the migration branch and do not deploy the site.\n\nThis suite is not a complete SANAD parity suite. Authentication, profiles, posts, images, replies, messaging, notifications, privacy, moderation, support, and collaboration lifecycle tests remain outstanding.

## Safety boundary

- No production source module or UI was changed to add these tests.
- No Appwrite service or account is accessed by the tests.
- No branch other than `migration/architecture-map-2026-12-22` is targeted.
- The tests do not prove backend migration readiness or live application functionality.
