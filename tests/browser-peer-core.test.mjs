import test from "node:test";
import assert from "node:assert/strict";
import { createIdentity, createPost, verifyOperation, missingIds, chunk, PEER_LIMITS } from "../experiments/sanad-zero/browser-peer/peer-core.mjs";

test("signed peer operations verify and reject tampering", async () => {
  const identity = await createIdentity();
  const op = await createPost(identity, 1, "مبادرة مجتمعية");
  assert.equal(await verifyOperation(op), true);
  assert.equal(op.id, identity.author + ":1");
  assert.equal(await verifyOperation({ ...op, text: "منشور مزيف" }), false);
  assert.equal(await verifyOperation({ ...op, author: "0".repeat(64) }), false);
});

test("operation limits reject oversized posts", async () => {
  const identity = await createIdentity();
  await assert.rejects(() => createPost(identity, 1, "x".repeat(PEER_LIMITS.maxText + 1)));
  await assert.rejects(() => createPost(identity, 0, "invalid sequence"));
});

test("anti-entropy computes bounded missing identifiers", () => {
  assert.deepEqual(missingIds(["a", "c"], ["a", "b", "b", "c", "d"]), ["b", "d"]);
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.throws(() => chunk([1], 101));
});
