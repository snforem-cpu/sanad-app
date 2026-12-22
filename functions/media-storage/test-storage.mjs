import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomBytes } from "node:crypto";

const endpoint = process.env.B2_S3_ENDPOINT || "https://s3.eu-central-003.backblazeb2.com";
const region = process.env.B2_REGION || "eu-central-003";
const bucket = process.env.B2_BUCKET_NAME || "sanad-community-media";
const accessKeyId = process.env.B2_KEY_ID;
const secretAccessKey = process.env.B2_APPLICATION_KEY;

if (!accessKeyId || !secretAccessKey) {
  throw new Error("Missing B2_KEY_ID or B2_APPLICATION_KEY.");
}

const s3 = new S3Client({
  endpoint,
  region,
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey },
});

const key = `__sanad-healthcheck__/${Date.now()}-${randomBytes(8).toString("hex")}.png`;
const payload = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082",
  "hex",
);
const contentType = "image/png";
const metadata = { owner: "healthcheck", purpose: "healthcheck" };
const signedMetadataHeaders = new Set(["x-amz-meta-owner", "x-amz-meta-purpose"]);
let uploaded = false;

try {
  const put = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
    Metadata: metadata,
  });
  const uploadUrl = await getSignedUrl(s3, put, {
    expiresIn: 300,
    signableHeaders: signedMetadataHeaders,
    unhoistableHeaders: signedMetadataHeaders,
  });
  const preflight = await fetch(uploadUrl, {
    method: "OPTIONS",
    headers: {
      Origin: "https://snforem-cpu.github.io",
      "Access-Control-Request-Method": "PUT",
      "Access-Control-Request-Headers": "content-type,x-amz-meta-owner,x-amz-meta-purpose",
    },
  });
  const allowedOrigin = preflight.headers.get("access-control-allow-origin");
  const allowedMethods = preflight.headers.get("access-control-allow-methods") || "";
  if (!preflight.ok || allowedOrigin !== "https://snforem-cpu.github.io" || !allowedMethods.includes("PUT")) {
    throw new Error("Browser CORS preflight failed (HTTP " + preflight.status + ", origin " + (allowedOrigin || "missing") + ").");
  }
  console.log("PASS: browser CORS preflight allows the SANAD site to upload images.");

  const upload = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": contentType,
      "x-amz-meta-owner": metadata.owner,
      "x-amz-meta-purpose": metadata.purpose,
    },
    body: payload,
  });
  if (!upload.ok) {
    const responseBody = (await upload.text()).slice(0, 2000);
    throw new Error(`Presigned upload failed with HTTP ${upload.status}: ${responseBody || "(empty response body)"}`);
  }
  uploaded = true;
  console.log("PASS: presigned PUT uploaded a temporary image.");

  const viewUrl = await getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: bucket, Key: key }),
    { expiresIn: 300 },
  );
  const view = await fetch(viewUrl);
  if (!view.ok) {
    throw new Error(`Presigned view failed with HTTP ${view.status}.`);
  }
  const received = Buffer.from(await view.arrayBuffer());
  if (!received.equals(payload)) {
    throw new Error("Downloaded image bytes did not match the uploaded test image.");
  }
  console.log("PASS: presigned GET returned the exact uploaded image.");

  await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  uploaded = false;
  console.log("PASS: temporary test object deleted.");
  console.log("Backblaze B2 round-trip test completed successfully.");
} finally {
  if (uploaded) {
    try {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      console.log("Cleanup: temporary test object deleted.");
    } catch {
      console.error("WARNING: automatic cleanup failed; check the __sanad-healthcheck__ prefix.");
      process.exitCode = 1;
    }
  }
  s3.destroy();
}
