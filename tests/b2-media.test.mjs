import test from "node:test";
import assert from "node:assert/strict";
import { B2Client, BucketType, BufferSource } from "@backblaze-labs/b2-sdk";
import { InMemoryAccountInfo } from "@backblaze-labs/b2-sdk/auth";
import { B2Simulator } from "@backblaze-labs/b2-sdk/simulator";
import { createB2DownloadUrl, createB2UploadUrl, hideB2Object, inspectB2Object } from "../backend/worker/src/b2.js";

test("B2 SDK simulator verifies private object metadata, signed URLs and soft deletion", async () => {
  const simulator = new B2Simulator();
  const accountInfo = new InMemoryAccountInfo();
  const client = new B2Client({
    applicationKeyId: "test-key-id",
    applicationKey: "test-application-key",
    accountInfo,
    transport: simulator.transport(),
  });
  await client.authorize();
  const bucketName = "sanad-community-media";
  await client.createBucket({ bucketName, bucketType: BucketType.AllPrivate });
  const bucket = await client.getBucket(bucketName);
  assert.ok(bucket);
  const context = { accountInfo, applicationKeyId: "test-key-id", applicationKey: "test-application-key", bucketName, bucket };
  const key = "media/test-user/post/example.png";
  const bytes = new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
  await bucket.upload({ fileName: key, source: new BufferSource(bytes), contentType: "image/png" });
  const info = await inspectB2Object(context, key);
  assert.equal(info.contentLength, bytes.length);
  assert.equal(info.contentType, "image/png");
  const putUrl = await createB2UploadUrl(context, "media/test-user/post/another.png", "image/png", 900);
  const getUrl = await createB2DownloadUrl(context, key, 3600);
  assert.match(String(putUrl), /^https:\/\//);
  assert.match(String(getUrl), /^https:\/\//);
  assert.ok(String(getUrl).includes("X-Amz-Expires=3600"));
  await hideB2Object(context, key);
  await assert.rejects(() => inspectB2Object(context, key));
});
