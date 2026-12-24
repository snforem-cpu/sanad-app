# SANAD Live Schema Snapshot — 24 December 2026

## Execution result

The read-only Appwrite capacity audit completed successfully in GitHub Actions.

- Appwrite endpoint: Frankfurt Cloud
- Project ID: `6b2d2fbc00318dc7526e`
- Database: `sanad`
- Tables discovered: **22**
- Total row count reported by Appwrite list endpoints: **44**
- Columns inspected: **143**
- Custom indexes discovered: **32**
- Indexes with status `available`: **32**
- Tables with no custom index: `listings`

This is a point-in-time metadata snapshot, not a load test or a storage/bandwidth quota report. The row counts are counts only; the audit did not retrieve row contents, names, messages, profile data, or media.

## Row counts by table

| Table | Rows |
|---|---:|
| listings | 1 |
| replies | 1 |
| interactions | 5 |
| question_followers | 1 |
| conversations | 1 |
| messages | 2 |
| social_posts | 1 |
| social_follows | 2 |
| user_presence | 2 |
| reports | 0 |
| social_reactions | 2 |
| social_comments | 0 |
| user_blocks | 0 |
| support_tickets | 0 |
| user_profiles | 2 |
| collaborations | 0 |
| support_messages | 0 |
| reviews | 0 |
| username_aliases | 2 |
| support_events | 0 |
| notifications | 9 |
| feed_events | 13 |
| **Total** | **44** |

## Initial index observations

1. All 32 discovered custom indexes reported `available`; no index build was reported as pending or failed.
2. `listings` has no custom index. Its current main query orders by the Appwrite system field `$createdAt` and does not filter by custom columns. Do not create an index on a system field; verify Appwrite's built-in system-field behavior before changing this.
3. `user_blocks` currently has an index on `blockedId`, while source code also queries `blockerId`. A dedicated `blockerId` index is a candidate low-risk improvement if the table grows.
4. `social_posts` has `ownerId_createdAt`, but source also queries `sharedPostId` when counting shares and checking duplicate shares. A `sharedPostId`-oriented index may be useful after validating exact compound query patterns.
5. `messages` has a `conversationId` index. Source currently sorts the fetched page in application code; a composite `conversationId + createdAt` index may support a future keyset-paginated query, but pagination changes need ordering/read-state regression tests.
6. `conversations` has individual indexes for participant IDs. Its current list is sorted client-side by `updatedAt`; compound participant-plus-updatedAt indexes may be useful if server-side ordering is introduced.
7. `feed_events` has `userId_createdAt`. Before any retention or aggregation policy, inspect every consumer and prove that event scoring and matching remain unchanged.

## Critical interpretation

The live database is currently small in row count. This confirms that this snapshot cannot demonstrate millions-user capacity or meaningful production load behavior. The main scale blockers identified in source remain full-collection reads, browser-side filtering/ranking, bounded count queries, and repeated inbox reads.

## Safety

- The workflow used the existing GitHub Actions secret `APPWRITE_API_KEY` without printing its value.
- Requests were metadata/count reads only.
- No table, row, column, index, bucket, account, function, or user data was changed.
- No production code was deployed by this audit.
- The CI workflow for this documentation/audit branch completed successfully.
