import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_POST_IMAGE,
  validatePostUpload,
  validatePublicPostMediaReference,
  canDeletePostMedia,
} from "../functions/_shared/media-storage/rules.js";

test("post upload accepts the five currently supported image formats", () => {
  for (const contentType of ["image/jpeg","image/png","image/webp","image/gif","image/avif"]) {
    assert.equal(validatePostUpload({ purpose: "post", contentType, size: 1024 }), null);
  }
});

test("post upload MIME matching is case-insensitive", () => {
  assert.equal(validatePostUpload({ purpose: "post", contentType: "IMAGE/PNG", size: 1 }), null);
});

test("post upload rejects video and unsupported file types", () => {
  for (const contentType of ["video/mp4","video/webm","image/svg+xml","application/pdf",""]) {
    assert.equal(validatePostUpload({ purpose: "post", contentType, size: 1024 }), "unsupported-image-type");
  }
});

test("post upload rejects purposes other than post", () => {
  assert.equal(validatePostUpload({ purpose: "avatar", contentType: "image/png", size: 1024 }), "unsupported-media-purpose");
  assert.equal(validatePostUpload({ purpose: "", contentType: "image/png", size: 1024 }), "unsupported-media-purpose");
});

test("post upload accepts the exact 35 MiB backend object ceiling", () => {
  assert.equal(validatePostUpload({ purpose: "post", contentType: "image/jpeg", size: MAX_POST_IMAGE }), null);
});

test("post upload rejects zero, negative, oversized, fractional and non-finite sizes", () => {
  for (const size of [0,-1,MAX_POST_IMAGE+1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER]) {
    assert.equal(validatePostUpload({ purpose: "post", contentType: "image/jpeg", size }), "image-size-limit-exceeded");
  }
});

test("public media reference accepts a bounded post key and id", () => {
  assert.equal(validatePublicPostMediaReference("user-1/post/image-1.webp","post-1"), null);
});

test("public media reference rejects missing, oversized and traversal references", () => {
  for (const [key,postId] of [
    ["","post-1"],
    ["/user-1/post/a.webp","post-1"],
    ["user-1/post/../secret.webp","post-1"],
    ["x".repeat(701),"post-1"],
    ["user-1/post/a.webp",""],
    ["user-1/post/a.webp","x".repeat(129)],
  ]) assert.equal(validatePublicPostMediaReference(key,postId), "invalid-media-reference");
});

test("public media reference rejects keys outside the post namespace", () => {
  assert.equal(validatePublicPostMediaReference("user-1/avatar/a.webp","post-1"), "invalid-post-media-key");
});

test("members may delete only objects inside their own post prefix", () => {
  assert.equal(canDeletePostMedia("user-1","user-1/post/a.webp"), true);
  assert.equal(canDeletePostMedia("user-1","user-2/post/a.webp"), false);
  assert.equal(canDeletePostMedia("user-1","user-1/avatar/a.webp"), false);
  assert.equal(canDeletePostMedia("user-1","user-1/post/../avatar/a.webp"), false);
  assert.equal(canDeletePostMedia("","user-1/post/a.webp"), false);
  assert.equal(canDeletePostMedia("user-1",""), false);
});
