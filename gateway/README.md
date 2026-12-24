# SANAD external API relay

This service is a narrow, streaming reverse proxy. It does not own user data,
sessions, authentication, media storage, or business logic. It forwards only
`/health` and `/api/*` to the existing SANAD Worker.

## Runtime

- Node.js 22 or newer.
- HTTPS ingress supplied by the hosting provider.
- Configure:
  - `UPSTREAM_API_ORIGIN=https://sanad-api.snforem.workers.dev`
  - `ALLOWED_ORIGIN=https://snforem-cpu.github.io`
  - `PORT` is supplied by the platform.
- The Render blueprint at repository root selects the always-on Starter
  instance (currently listed at USD 7/month). Do not select the Free instance:
  it sleeps after 15 minutes of inactivity and is not suitable for live auth.

## Data and media

All account records, sessions, profiles, posts, messages and media metadata
remain in the existing SANAD Worker and D1 database. The relay streams request
and response bodies; it does not buffer or persist uploaded files.

## Safe rollout

1. Deploy this service as a separate relay without changing the GitHub Pages app.
2. Confirm its provider-assigned HTTPS URL returns a healthy upstream response
   from `/health`.
3. Run browser tests for registration, login, reload, logout, profile, feed,
   messages, and media upload/download through the relay.
4. Test reachability from the target mobile network.
5. Only after all checks pass, update the frontend API base URL and publish.

The relay must not be considered production-ready merely because the hosting
provider reports a successful build. The final mobile-network check is required.
