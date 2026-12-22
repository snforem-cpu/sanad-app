import { S3Client, ListObjectsV2Command, DeleteObjectCommand } from "@aws-sdk/client-s3";

const endpoint = process.env.APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b263b09001dc986c50a";
const apiKey = process.env.APPWRITE_API_KEY;
const bucket = process.env.B2_BUCKET_NAME || "sanad-community-media";
const retentionDays = Number(process.env.CLEANUP_RETENTION_DAYS || 7);
const dryRun = process.env.CLEANUP_DRY_RUN !== "false";
if (!apiKey || !process.env.B2_KEY_ID || !process.env.B2_APPLICATION_KEY) throw new Error("Missing storage cleanup credentials.");
if (!Number.isInteger(retentionDays) || retentionDays < 7) throw new Error("Cleanup retention must be at least 7 days.");

const s3 = new S3Client({
  endpoint: process.env.B2_S3_ENDPOINT || "https://s3.eu-central-003.backblazeb2.com",
  region: process.env.B2_REGION || "eu-central-003",
  forcePathStyle: true,
  credentials: { accessKeyId: process.env.B2_KEY_ID, secretAccessKey: process.env.B2_APPLICATION_KEY },
});
const headers = { "X-Appwrite-Project": projectId, "X-Appwrite-Key": apiKey };
const referenced = new Set();
let cursorAfter;
const pageSize = 100;
const scanWatermark = new Date(Date.now() - 1000).toISOString();

try {
  // Build a complete reference set before considering any deletion.
  while (true) {
    const url = new URL(endpoint + "/tablesdb/sanad/tables/social_posts/rows");
    url.searchParams.append("queries[]", JSON.stringify({ method: "limit", values: [pageSize] }));
    url.searchParams.append("queries[]", JSON.stringify({ method: "lessThan", attribute: "$createdAt", values: [scanWatermark] }));
    url.searchParams.append("queries[]", JSON.stringify({ method: "orderAsc", attribute: "$createdAt", values: [] }));
    url.searchParams.append("queries[]", JSON.stringify({ method: "orderAsc", attribute: "$id", values: [] }));
    if (cursorAfter) url.searchParams.append("queries[]", JSON.stringify({ method: "cursorAfter", values: [cursorAfter] }));
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error("Could not read social_posts page at offset " + offset + " (HTTP " + response.status + "). Cleanup aborted.");
    const page = await response.json();
    const rows = Array.isArray(page.rows) ? page.rows : [];
    for (const row of rows) {
      if (typeof row.mediaKeys !== "string" || !row.mediaKeys) continue;
      let keys;
      try { keys = JSON.parse(row.mediaKeys); }
      catch { throw new Error("A post has malformed mediaKeys; cleanup aborted to protect user images."); }
      if (!Array.isArray(keys)) throw new Error("A post has invalid mediaKeys; cleanup aborted to protect user images.");
      for (const key of keys) if (typeof key === "string" && key) referenced.add(key);
    }
    if (rows.length < pageSize) break;
    cursorAfter = rows[rows.length - 1].$id;
    if (!cursorAfter) throw new Error("A post row had no ID; cleanup aborted.");
  }

  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  let continuationToken;
  let scanned = 0;
  let orphaned = 0;
  let deleted = 0;
  do {
    const page = await s3.send(new ListObjectsV2Command({
      Bucket: bucket,
      MaxKeys: 1000,
      ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
    }));
    for (const object of page.Contents || []) {
      scanned += 1;
      const key = object.Key || "";
      // Only the exact userId/post/file layout is eligible. Avatar and cover prefixes are never touched.
      if (!/^[^/]+\/post\/[^/]+$/.test(key)) continue;
      if (!object.LastModified || object.LastModified.getTime() >= cutoff || referenced.has(key)) continue;
      orphaned += 1;
      if (!dryRun) {
        await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
        deleted += 1;
      }
    }
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);

  const summary = "SANAD media cleanup: scanned " + scanned + " objects; found " + orphaned + " unreferenced post images older than " + retentionDays + " days; deleted " + deleted + ". Mode: " + (dryRun ? "dry-run" : "delete") + ". Published post images and profile/cover images were not eligible.";
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFile } = await import("node:fs/promises");
    await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  }
} finally {
  s3.destroy();
}
