import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";

const MAX_POST_IMAGE = 35 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
const SIGNED_METADATA_HEADERS = new Set(["x-amz-meta-owner", "x-amz-meta-purpose"]);

function json(res, status, payload) {
  return res.json(payload, status);
}

function storageClient() {
  const endpoint = process.env.B2_S3_ENDPOINT || "https://s3.eu-central-003.backblazeb2.com";
  const region = process.env.B2_REGION || "eu-central-003";
  const accessKeyId = process.env.B2_KEY_ID || "";
  const secretAccessKey = process.env.B2_APPLICATION_KEY || "";
  if (!accessKeyId || !secretAccessKey || !process.env.B2_BUCKET_NAME) {
    throw new Error("Backblaze storage is not configured.");
  }
  return new S3Client({
    endpoint,
    region,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
}

export default async ({ req, res, log, error }) => {
  let stage = "request";
  try {
    const userId = req.headers["x-appwrite-user-id"] || "";
    const body = req.bodyJson || {};
    const action = String(body.action || "");
    const bucket = process.env.B2_BUCKET_NAME || "";
    stage = "storage-client";
    const s3 = storageClient();

    if (action === "create-upload") {
      stage = "create-upload";
      if (!userId) return json(res, 401, { ok: false, error: "authentication-required" });
      const contentType = String(body.contentType || "").toLowerCase();
      const size = Number(body.size || 0);
      const purpose = String(body.purpose || "");
      if (!["post", "avatar", "cover"].includes(purpose)) return json(res, 400, { ok: false, error: "unsupported-media-purpose" });
      const limit = purpose === "post" ? MAX_POST_IMAGE : 8 * 1024 * 1024;
      if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
        return json(res, 400, { ok: false, error: "unsupported-image-type" });
      }
      if (!Number.isSafeInteger(size) || size < 1 || size > limit) {
        return json(res, 400, { ok: false, error: "image-size-limit-exceeded" });
      }
      const key = `${userId}/${purpose}/${randomUUID()}`;
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
        Metadata: { owner: userId, purpose },
      });
      const uploadUrl = await getSignedUrl(s3, command, {
        expiresIn: 300,
        signableHeaders: SIGNED_METADATA_HEADERS,
        unhoistableHeaders: SIGNED_METADATA_HEADERS,
      });
      const uploadHeaders = {
        "Content-Type": contentType,
        "x-amz-meta-owner": userId,
        "x-amz-meta-purpose": purpose,
      };
      return json(res, 200, { ok: true, key, uploadUrl, uploadHeaders, expiresIn: 300 });
    }

    if (action === "create-view") {
      stage = "create-view-validate";
      const key = String(body.key || "");
      const postId = String(body.postId || "");
      if (!key || key.length > 700 || key.startsWith("/") || key.includes("..") || !postId || postId.length > 128) {
        return json(res, 400, { ok: false, error: "invalid-media-reference" });
      }
      if (!key.includes("/post/")) return json(res, 403, { ok: false, error: "invalid-post-media-key" });
      const apiKey = process.env.SANAD_API_KEY || "";
      const projectId = process.env.SANAD_PROJECT_ID || "";
      const endpoint = (process.env.SANAD_ENDPOINT || "https://fra.cloud.appwrite.io/v1").replace(/\/$/, "");
      if (!apiKey || !projectId) return json(res, 503, { ok: false, error: "media-verification-unavailable" });
      stage = "fetch-public-row";
      const rowResponse = await fetch(endpoint + "/tablesdb/sanad/tables/social_posts/rows/" + encodeURIComponent(postId), {
        headers: { "X-Appwrite-Project": projectId, "X-Appwrite-Key": apiKey },
      });
      if (!rowResponse.ok) return json(res, 404, { ok: false, error: "public-post-not-found" });
      stage = "verify-public-row";
      const row = await rowResponse.json();
      const permissions = Array.isArray(row.$permissions) ? row.$permissions : [];
      const keys = typeof row.mediaKeys === "string" ? JSON.parse(row.mediaKeys || "[]") : [];
      if (!permissions.includes('read("any")') || !Array.isArray(keys) || !keys.includes(key)) {
        return json(res, 403, { ok: false, error: "media-not-attached-to-public-post" });
      }
      stage = "sign-view-url";
      const viewUrl = await getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 3600 });
      return json(res, 200, { ok: true, viewUrl, expiresIn: 3600 });
    }


    if (action === "create-profile-view") {
      stage = "create-profile-view-validate";
      const profileUserId = String(body.userId || "");
      const key = String(body.key || "");
      const kind = String(body.kind || "");
      if (!profileUserId || profileUserId.length > 128 || !["avatar", "cover"].includes(kind) || !key || key.length > 700 || !key.startsWith(profileUserId + "/" + kind + "/") || key.includes("..")) {
        return json(res, 403, { ok: false, error: "invalid-profile-media-key" });
      }
      const apiKey = process.env.SANAD_API_KEY || "";
      const projectId = process.env.SANAD_PROJECT_ID || "";
      const endpoint = (process.env.SANAD_ENDPOINT || "https://fra.cloud.appwrite.io/v1").replace(/\\/$/, "");
      if (!apiKey || !projectId) return json(res, 503, { ok: false, error: "media-verification-unavailable" });
      stage = "fetch-profile-row";
      const profileResponse = await fetch(endpoint + "/tablesdb/sanad/tables/user_profiles/rows/" + encodeURIComponent(profileUserId), {
        headers: { "X-Appwrite-Project": projectId, "X-Appwrite-Key": apiKey },
      });
      if (!profileResponse.ok) return json(res, 404, { ok: false, error: "profile-not-found" });
      const profile = await profileResponse.json();
      const expected = kind === "avatar" ? profile.avatarId : profile.coverId;
      if (expected !== key) return json(res, 403, { ok: false, error: "profile-media-not-attached" });
      stage = "sign-profile-view-url";
      const viewUrl = await getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 3600 });
      return json(res, 200, { ok: true, viewUrl, expiresIn: 3600 });
    }

    if (action === "delete") {
      stage = "delete";
      if (!userId) return json(res, 401, { ok: false, error: "authentication-required" });
      const key = String(body.key || "");
      if (!key || !["post", "avatar", "cover"].some(purpose => key.startsWith(userId + "/" + purpose + "/")) || key.includes("..")) {
        return json(res, 403, { ok: false, error: "media-owner-mismatch" });
      }
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      return json(res, 200, { ok: true });
    }

    return json(res, 400, { ok: false, error: "unsupported-action" });
  } catch (err) {
    const detail = err?.message || String(err);
    error(stage + ": " + detail);
    return json(res, 500, { ok: false, error: "media-storage-operation-failed" });
  }
};
