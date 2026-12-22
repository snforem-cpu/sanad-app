# SANAD private media storage (Backblaze B2)

This function is the server-side signing layer for the private Backblaze B2 bucket `sanad-community-media`. Backblaze credentials are stored as secret Appwrite Function variables and are never returned to the browser.

## Automated deployment

The repository includes a manually triggered GitHub Actions workflow named **Deploy SANAD Backblaze media function**. It creates the dedicated function `sanad-media-storage` if it does not exist, or updates it only if the existing function has the expected name. It refuses to overwrite a different function.

Add these repository Actions secrets before running the workflow:

- `APPWRITE_API_KEY`: an Appwrite project API key with `functions.read` and `functions.write` scopes.
- `B2_KEY_ID`: Backblaze Application Key ID.
- `B2_APPLICATION_KEY`: Backblaze Application Key secret.

The workflow sets the known bucket name, endpoint, and region as non-secret function variables. The two Backblaze credentials are marked secret in Appwrite. The function is configured for Node.js 22, entrypoint `index.js`, root directory `functions/media-storage`, build command `npm install`, and authenticated-user execution only.

## Manual configuration reference

- Runtime: Node.js 22 (`node-22`)
- Entrypoint: `index.js`
- Root directory: `functions/media-storage`
- Build command: `npm install`
- Execute access: authenticated users only; do not enable public/unauthenticated execution.
- Bucket: `sanad-community-media`
- S3 endpoint: `https://s3.eu-central-003.backblazeb2.com`
- Region: `eu-central-003`

## Actions

Invoke the function synchronously with a JSON body:

- `{"action":"create-upload","contentType":"image/jpeg","size":12345,"purpose":"post"}`
  Returns a five-minute presigned S3 PUT URL and an object key scoped under the authenticated Appwrite user ID.
- `{"action":"create-view","key":"<object-key>"}`
  Returns a one-hour presigned GET URL. The bucket remains private.
- `{"action":"delete","key":"<object-key>"}`
  Deletes only objects under the authenticated user's key prefix.

The client must upload bytes directly to the returned PUT URL and send every header returned in `uploadHeaders` exactly as provided. Check the actual file size before requesting the URL: the function validates the declared size, while a presigned S3 PUT does not itself enforce a maximum object size.

## CORS and rollout

Before browser upload testing, configure bucket CORS to allow origin `https://snforem-cpu.github.io`, method `PUT`, and request headers `Content-Type`, `x-amz-meta-owner`, and `x-amz-meta-purpose`.

This function does not migrate, delete, or modify any existing Appwrite files. Keep Appwrite as the active upload path until authenticated upload, signed image display, and owner-only delete tests pass. Do not merge or deploy the website frontend until those tests pass.
