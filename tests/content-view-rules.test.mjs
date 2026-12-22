import test from "node:test";
import assert from "node:assert/strict";
import {
  VIEW_WINDOW_MS,
  isValidContentViewInput,
  isOwnerContentView,
  contentViewBucket,
  normalizeContentViewSource,
  buildContentViewIds,
} from "../src/lib/content-view-rules.ts";

test("content views require both a target and an owner", () => {
  assert.equal(isValidContentViewInput("post-1","owner"), true);
  assert.equal(isValidContentViewInput("","owner"), false);
  assert.equal(isValidContentViewInput("post-1",""), false);
});

test("a member's own content view is excluded", () => {
  assert.equal(isOwnerContentView("u1","u1"), true);
  assert.equal(isOwnerContentView("u1","u2"), false);
  assert.equal(isOwnerContentView("","u1"), false);
});

test("content view deduplication uses 30-minute buckets", () => {
  const start = Date.parse("2026-12-22T12:00:00.000Z");
  assert.equal(VIEW_WINDOW_MS, 30 * 60 * 1000);
  assert.equal(contentViewBucket(start + 1000), contentViewBucket(start + VIEW_WINDOW_MS - 1));
  assert.notEqual(contentViewBucket(start), contentViewBucket(start + VIEW_WINDOW_MS));
});

test("content view sources accept only the declared source categories", () => {
  for (const source of ["home_feed","community_feed","profile","listing_detail","search","other"]) {
    assert.equal(normalizeContentViewSource(source), source);
  }
  assert.equal(normalizeContentViewSource("unknown"), "other");
  assert.equal(normalizeContentViewSource(undefined), "other");
});

test("viewer pseudonym and row id are deterministic within the same time bucket", async () => {
  const now = Date.parse("2026-12-22T12:05:00.000Z");
  const first = await buildContentViewIds("social_post","post-1","viewer-1",now);
  const second = await buildContentViewIds("social_post","post-1","viewer-1",now + 60_000);
  assert.deepEqual(first, second);
  assert.match(first.viewerKey, /^[a-f0-9]{32}$/);
  assert.match(first.rowId, /^[a-f0-9]{32}$/);
  assert.notEqual(first.viewerKey, "viewer-1");
});

test("view identity changes by user, content item and content type", async () => {
  const now = Date.parse("2026-12-22T12:05:00.000Z");
  const base = await buildContentViewIds("social_post","post-1","viewer-1",now);
  const otherUser = await buildContentViewIds("social_post","post-1","viewer-2",now);
  const otherPost = await buildContentViewIds("social_post","post-2","viewer-1",now);
  const listing = await buildContentViewIds("listing","post-1","viewer-1",now);
  assert.notEqual(base.viewerKey, otherUser.viewerKey);
  assert.notEqual(base.viewerKey, otherPost.viewerKey);
  assert.notEqual(base.viewerKey, listing.viewerKey);
});

test("the same viewer can count a new view after the next 30-minute window", async () => {
  const now = Date.parse("2026-12-22T12:05:00.000Z");
  const first = await buildContentViewIds("listing","listing-1","viewer-1",now);
  const next = await buildContentViewIds("listing","listing-1","viewer-1",now + VIEW_WINDOW_MS);
  assert.equal(first.viewerKey, next.viewerKey);
  assert.notEqual(first.rowId, next.rowId);
});
