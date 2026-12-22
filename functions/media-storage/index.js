import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";

const MAX_POST_IMAGE = 35 * 1024 * 1024;
const MAX_AVATAR_IMAGE = 8 * 1024 * 1024;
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
  try {
    const userId = req.headers["x-appwrite-user-id"];
    if (!userId) return json(res, 401, { ok: false, error: "authentication-required" });

    const body = req.bodyJson || {};
    const action = String(body.action || "");
    const bucket = process.env.B2_BUCKET_NAME || "";
    const s3 = storageClient();

    if (action === "create-upload") {
      const contentType = String(body.contentType || "").toLowerCase();
      const size = Number(body.size || 0);
      const purpose = body.purpose === "avatar" ? "avatar" : "post";
      const limit = purpose === "avatar" ? MAX_AVATAR_IMAGE : MAX_POST_IMAGE;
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
      const key = String(body.key || "");
      if (!key || key.length > 700 || key.startsWith("/") || key.includes("..")) {
        return json(res, 400, { ok: false, error: "invalid-media-key" });
      }
      const viewUrl = await getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 3600 });
      return json(res, 200, { ok: true, viewUrl, expiresIn: 3600 });
    }

    if (action === "delete") {
      const key = String(body.key || "");
      if (!key || !key.startsWith(`${userId}/`) || key.includes("..")) {
        return json(res, 403, { ok: false, error: "media-owner-mismatch" });
      }
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      return json(res, 200, { ok: true });
    }

    return json(res, 400, { ok: false, error: "unsupported-action" });
  } catch (err) {
    const detail = err?.message || String(err);
    error(detail);
    return json(res, 500, { ok: false, error: "media-storage-operation-failed" });
  }
};
