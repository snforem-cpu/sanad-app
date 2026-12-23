import { B2Client } from "@backblaze-labs/b2-sdk";
import { InMemoryAccountInfo } from "@backblaze-labs/b2-sdk/auth";
import { presignS3GetObjectUrl, presignS3PutObjectUrl } from "@backblaze-labs/b2-sdk/s3";

export const DEFAULT_B2_BUCKET = "sanad-community-media";

export async function createB2Context(env) {
  const applicationKeyId = String(env.B2_KEY_ID || "");
  const applicationKey = String(env.B2_APPLICATION_KEY || "");
  const bucketName = String(env.B2_BUCKET_NAME || DEFAULT_B2_BUCKET);
  if (!applicationKeyId || !applicationKey) {
    const error = new Error("B2 storage credentials are not configured.");
    error.code = "b2_not_configured";
    throw error;
  }

  const accountInfo = new InMemoryAccountInfo();
  const client = new B2Client({ applicationKeyId, applicationKey, accountInfo });
  await client.authorize();
  const bucket = await client.getBucket(bucketName);
  if (!bucket) {
    const error = new Error("Configured B2 bucket was not found or is not accessible.");
    error.code = "b2_bucket_unavailable";
    throw error;
  }
  return { accountInfo, applicationKeyId, applicationKey, bucketName, client, bucket };
}

export async function createB2UploadUrl(context, fileName, contentType, expiresIn = 900) {
  return presignS3PutObjectUrl({
    accountInfo: context.accountInfo,
    applicationKeyId: context.applicationKeyId,
    applicationKey: context.applicationKey,
    bucketName: context.bucketName,
    fileName,
    contentType,
    expiresIn,
  });
}

export async function createB2DownloadUrl(context, fileName, expiresIn = 3600) {
  return presignS3GetObjectUrl({
    accountInfo: context.accountInfo,
    applicationKeyId: context.applicationKeyId,
    applicationKey: context.applicationKey,
    bucketName: context.bucketName,
    fileName,
    expiresIn,
  });
}

export async function uploadB2Object(context, fileName, contentType, bytes) {
  const url = await createB2UploadUrl(context, fileName, contentType, 900);
  const response = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: bytes,
  });
  if (!response.ok) {
    const error = new Error("B2 rejected the media upload.");
    error.code = "b2_upload_failed";
    error.status = response.status;
    throw error;
  }
  return response;
}

export async function inspectB2Object(context, fileName) {
  const result = await context.bucket.head(fileName);
  return {
    contentLength: Number(result?.headers?.contentLength || 0),
    contentType: String(result?.headers?.contentType || ""),
    contentSha1: String(result?.headers?.contentSha1 || ""),
  };
}

export async function hideB2Object(context, fileName) {
  await context.bucket.hideFile(fileName);
}
