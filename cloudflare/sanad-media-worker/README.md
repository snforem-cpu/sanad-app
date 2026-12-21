# SANAD media storage (Cloudflare R2)

This service is an **add-on** to the existing Appwrite setup. It does not migrate or delete any existing Appwrite files. Until the frontend variable is configured, all uploads continue using the current Appwrite bucket.

## Deploy the storage service

1. Create a Cloudflare account and an R2 bucket named `sanad-media`.
2. From this folder, install Wrangler and authenticate:
   `npm install --save-dev wrangler` (or use `npx wrangler` without adding it to the app dependencies), then `npx wrangler login`.
3. From `cloudflare/sanad-media-worker`, run `npx wrangler deploy`.
4. Keep the generated Worker URL. The Worker uses the R2 binding in `wrangler.toml` and verifies every upload/delete request against the existing Appwrite session JWT. It never exposes R2 credentials to the browser.
5. In the GitHub repository, add the Actions repository variable `NEXT_PUBLIC_SANAD_MEDIA_WORKER_URL` with the exact Worker URL (for example, the URL ending in `.workers.dev`). Do not add secrets to frontend variables.
6. Run the CI and Pages deployment workflows. The frontend will use R2 for **new** profile photos and post attachments. Old Appwrite media IDs remain readable through the existing Appwrite bucket.

## Safety and rollback

- No existing Appwrite files or database rows are migrated or deleted.
- With the Actions variable absent, the existing Appwrite upload/view/delete path remains in use.
- Once enabled, only new uploads use IDs prefixed with `r2:`; existing IDs are unchanged.
- Keep `NEXT_PUBLIC_SANAD_MEDIA_WORKER_URL` configured while any R2 media IDs exist, because it is also used to display those files.
- To roll back new uploads, remove the Actions variable and redeploy. Existing R2 files remain in the bucket and are not deleted.
- Do not delete the Appwrite bucket. It remains the source for all existing media.

## Initial limits

The Worker preserves SANAD's current client-side limits: 35 MB for images and 25 MB for videos; profile photos remain 8 MB. Video streaming/transcoding is deliberately not part of this first storage-only phase.
