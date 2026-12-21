# SANAD Private Support Desk

The user-facing support center is available at `/support/`. The independent administration portal is at `/admin/`.

## Security model

- The portal does not use a regular SANAD member account.
- Ticket and conversation tables have row security enabled and no table-level client permissions.
- All ticket access is mediated by the Appwrite Function `6b26a094002b222b2ef7`.
- Admin login uses the server-only `SANAD_ADMIN_PASSWORD` and `SANAD_ADMIN_SESSION_SECRET` function variables. Successful login issues an eight-hour HMAC-signed session token.
- Admin tokens are stored in sessionStorage and are not written to the repository.
- User requests require the authenticated Appwrite execution identity and are restricted to the ticket owner.
- Admin replies create a private notification for the ticket owner with `targetType=support_ticket`.

## Required one-time setup

1. Add these GitHub repository Actions secrets:
   - `APPWRITE_API_KEY` (existing Appwrite API key with function, database/table, row, and function-variable management scopes).
   - `SANAD_ADMIN_PASSWORD` (a unique password of at least 14 characters).
   - `SANAD_ADMIN_SESSION_SECRET` (a random secret of at least 32 characters).
2. Run the GitHub Actions workflow **Configure SANAD Admin Secrets** once. It stores the two admin values as secret Appwrite Function variables.
3. The workflow **Configure SANAD Push Function** changes function execution permission to `any`. This is required only so the independent admin portal can call the function without a member login; all admin actions remain gated by the server-side signed token.
4. The workflow **Configure SANAD Private Support Schema** creates the private tables.

Do not put the admin password, session secret, or Appwrite API key in source files, public environment variables, or browser code.

The function's source is linked to this repository. Confirm its latest deployment is healthy in Appwrite before using the portal.
