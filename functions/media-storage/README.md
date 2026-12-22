# SANAD private media storage (Backblaze B2)

This function is the server-side signing layer for a **private** Backblaze B2 bucket. It never returns Backblaze credentials. The browser receives short-lived presigned URLs only.

## Appwrite Function configuration

- Runtime: Node.js 22
- Entrypoint: `index.js`
- Root directory: `functions/media-storage`
- Build command: `npm install`
- Execution: authenticated users only; do not enable unauthenticated execution.

Configure these function variables in Appwrite Console (never commit their values):

- `B2_KEY_ID`: the Backblaze Master Application Key ID (temporary choice because no restricted key is available)
- `B2_APPLICATION_KEY`: the corresponding secret Application Key value
- `B2_BUCKET_NAME`: `sanad-community-media`
- `B2_S3_ENDPOINT`: `https://s3.eu-central-003.backblazeb2.com`
- `B2_REGION`: `eu-central-003`

The Master Application Key has broad account permissions. Keep it only in Appwrite Function variables, restrict who can edit the function, and rotate it if it is ever exposed. A dedicated bucket-scoped key is preferable if Backblaze later makes one available.

## Actions

Invoke the function synchronously with a JSON body:

- `{"action":"create-upload","contentType":"image/jpeg","size":12345,"purpose":"post"}`
  Returns a five-minute presigned S3 PUT URL and a generated object key scoped under the authenticated Appwrite user ID.
- `{"action":"create-view","key":"<object-key>"}`
  Returns a one-hour presigned GET URL. Public posts can use this action without making the bucket public.
- `{"action":"delete","key":"<object-key>"}`
  Deletes only objects under the authenticated user's key prefix.

The client must upload bytes directly to the returned PUT URL and send every header returned in `uploadHeaders` exactly as provided; the signature includes the content type and owner/purpose metadata. The client must check the actual file size before requesting the URL: the function validates the declared size, while a presigned S3 PUT does not itself enforce a maximum object size. Configure B2 bucket CORS to allow the SANAD Pages origin, the `PUT` method, and the `Content-Type` plus `x-amz-meta-owner` and `x-amz-meta-purpose` request headers before browser upload testing.

## Safety and rollout

- This function does not migrate or delete any existing Appwrite files.
- Keep Appwrite as the fallback for existing media and until the B2 upload/view/delete flow is verified.
- Do not enable this in production until a real authenticated upload, signed image display, and owner-only delete test all pass.
- The private bucket remains private; no public bucket setting or browser-visible secret is required.
