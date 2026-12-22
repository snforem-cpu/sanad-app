import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";

const endpoint = (process.env.APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1").replace(/\/$/, "");
const projectId = process.env.APPWRITE_PROJECT_ID || "6b263b09001dc986c50a";
const apiKey = process.env.APPWRITE_API_KEY;
const bucket = process.env.B2_BUCKET_NAME || "sanad-community-media";
const functionId = process.env.APPWRITE_FUNCTION_ID || "sanad-media-storage";
if (!apiKey || !process.env.B2_KEY_ID || !process.env.B2_APPLICATION_KEY) throw new Error("Missing test credentials.");

const s3 = new S3Client({
  endpoint: process.env.B2_S3_ENDPOINT || "https://s3.eu-central-003.backblazeb2.com",
  region: process.env.B2_REGION || "eu-central-003",
  forcePathStyle: true,
  credentials: { accessKeyId: process.env.B2_KEY_ID, secretAccessKey: process.env.B2_APPLICATION_KEY },
});
const id = randomUUID();
const key = "healthcheck/post/" + id + ".png";
const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082", "hex");
const headers = { "X-Appwrite-Project": projectId, "X-Appwrite-Key": apiKey, "Content-Type": "application/json" };
let rowCreated = false;
let objectCreated = false;

async function executePublicView(mediaKey) {
  const response = await fetch(endpoint + "/functions/" + encodeURIComponent(functionId) + "/executions", {
    method: "POST",
    headers: { "X-Appwrite-Project": projectId, "Content-Type": "application/json" },
    body: JSON.stringify({ body: JSON.stringify({ action: "create-view", postId: id, key: mediaKey }), async: false }),
  });
  if (!response.ok) throw new Error("Anonymous function execution failed with HTTP " + response.status + ".");
  return response.json();
}

try {
  await s3.send(new PutObjectCommand({
    Bucket: bucket, Key: key, Body: png, ContentType: "image/png",
    Metadata: { owner: "healthcheck", purpose: "post" },
  }));
  objectCreated = true;

  const createRow = await fetch(endpoint + "/tablesdb/sanad/tables/social_posts/rows", {
    method: "POST",
    headers,
    body: JSON.stringify({
      rowId: id,
      data: {
        ownerId: "healthcheck", ownerName: "SANAD healthcheck", ownerType: "member",
        body: "", mediaId: "", mediaType: "image", mediaKeys: JSON.stringify([key]),
        sharedPostId: "", createdAt: new Date().toISOString(),
      },
      permissions: ['read("any")'],
    }),
  });
  if (!createRow.ok) throw new Error("Could not create temporary public test post (HTTP " + createRow.status + "): " + (await createRow.text()).slice(0, 800));
  rowCreated = true;

  const execution = await executePublicView(key);
  if (execution.responseStatusCode !== 200) throw new Error("Public view function returned HTTP " + execution.responseStatusCode + ": " + (execution.responseBody || "") + " stderr=" + (execution.stderr || "") + " stdout=" + (execution.stdout || "") + " executionId=" + (execution.$id || ""));
  const view = JSON.parse(execution.responseBody || "{}");
  if (!view.ok || !view.viewUrl) throw new Error("Public view function did not return a signed image URL.");
  const imageResponse = await fetch(view.viewUrl);
  if (!imageResponse.ok) throw new Error("Signed public image URL failed with HTTP " + imageResponse.status + ".");
  const received = Buffer.from(await imageResponse.arrayBuffer());
  if (!received.equals(png)) throw new Error("Public view URL returned bytes different from the uploaded test image.");
  console.log("PASS: anonymous users can view an image attached to a public SANAD post.");

  const denied = await executePublicView(key + "-not-attached");
  if (denied.responseStatusCode !== 403) throw new Error("Unattached media key was not denied (HTTP " + denied.responseStatusCode + ").");
  console.log("PASS: the function denies media keys not attached to the public post.");
} finally {
  if (rowCreated) {
    const removed = await fetch(endpoint + "/tablesdb/sanad/tables/social_posts/rows/" + encodeURIComponent(id), {
      method: "DELETE", headers: { "X-Appwrite-Project": projectId, "X-Appwrite-Key": apiKey },
    });
    if (!removed.ok && removed.status !== 404) throw new Error("Could not delete temporary Appwrite test row (HTTP " + removed.status + ").");
  }
  if (objectCreated) await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  s3.destroy();
}
