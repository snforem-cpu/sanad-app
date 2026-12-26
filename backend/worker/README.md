# SANAD Worker — media sidecar

This Worker is used by the SANAD migration branch as the binary-media sidecar. It is not the primary social-data database: account identity and community records are owned by the SANAD kernel API, while the Worker handles media upload intents, B2 object storage, signed image viewing and cleanup metadata.

## Deployed media service

- Worker: `sanad-api`
- Worker URL: `https://sanad-api.snforem.workers.dev`
- Allowed browser origin: `https://snforem-cpu.github.io`
- D1 binding: `DB`
- Backblaze B2 bucket: `sanad-community-media`
- B2 S3 region: `eu-central-003`
- Worker secrets: `B2_KEY_ID`, `B2_APPLICATION_KEY`

The Cloudflare settings were inspected without exposing secret values. The live smoke test `tests/worker-live-media-smoke.mjs` passed against the deployed Worker: health check, temporary account registration, upload intent, binary PUT, media attachment, signed media read, object deletion and test-account cleanup.

## Frontend integration

The kernel remains the primary identity and data layer. After a member signs in to the kernel, the frontend establishes a companion SANAD Worker session with the same email/password solely for media operations.

- New profile images are attached to the Worker profile and their B2 keys are stored in the kernel profile record.
- New post images are uploaded through B2 and attached to a Worker media-shadow record; the kernel post stores the media keys and shadow-record ID.
- Deleting a kernel post also deletes its media-shadow record and associated B2 objects.
- The frontend does not use Appwrite for new uploads, profile images, social data, messages, notifications, support or reports.
- Old Appwrite media records are not migrated by this cutover; the migration branch starts new media storage in B2.

The B2 bucket remains private. Browser uploads are proxied through the Worker; the browser does not receive B2 application credentials or direct bucket access.

## Kernel boundary and launch status

The kernel HTTP API is currently exercised in QEMU/CI. It does not yet have a persistent, publicly reachable production endpoint, and GitHub Pages is not yet configured with a public `NEXT_PUBLIC_SANAD_API_BASE`. Therefore the migration branch is not a production cutover and must not be merged or deployed as if the kernel were already publicly available.

The Worker media service is verified independently; this does not prove the kernel is hosted or that the full live application is ready.

## Admin and notifications

- Member support-ticket creation, ticket replies and content reports are stored by the kernel API.
- The secure admin password hash/session secrets have not been provisioned; admin moderation remains disabled and fails closed.
- In-app notifications and message alerts poll the kernel while SANAD is open. Background Web Push delivery while the app is closed, and WebSocket delivery, are not implemented.

## Local development and tests

```bash
npm install
npm test
npm run build
```

The live Worker/B2 check is run by `.github/workflows/sanad-worker-live-media-smoke.yml`. It creates a uniquely named test account, uploads a tiny PNG, attaches and reads it, deletes the media record, then calls the test cleanup route. It must remain restricted to this explicit smoke-test workflow; do not run ad-hoc tests with real member accounts.

Do not place B2 application keys, Worker secrets or admin secrets in frontend variables or committed files. Do not enable paid services or expose secrets in logs.
