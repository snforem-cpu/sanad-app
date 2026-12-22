import test from "node:test";
import assert from "node:assert/strict";
import { buildFeedContext } from "../src/lib/feed-context.ts";

const build = (overrides = {}) => buildFeedContext({
  userId: "member",
  city: " مُدينة الخرطوم ",
  interests: "تصميم، برمجة",
  followingRows: [{ ownerId: "friend-1" }, { ownerId: "friend-2" }],
  eventRows: [],
  questionFollowRows: [{ listingId: "question-1" }],
  ...overrides,
});

test("feed context normalizes city and extracts member interests", () => {
  const context = build();
  assert.equal(context.city, "مدينة الخرطوم");
  assert.deepEqual(context.interests, ["تصميم", "برمجة"]);
  assert.equal(context.topicWeights.get("تصميم"), 4);
  assert.equal(context.topicWeights.get("برمجة"), 4);
});

test("feed context builds following and followed-question sets", () => {
  const context = build();
  assert.deepEqual([...context.following], ["friend-1","friend-2"]);
  assert.deepEqual([...context.followedListings], ["question-1"]);
});

test("comment events add four topic points", () => {
  const context = build({ eventRows: [{ eventType: "comment", targetType: "social_post", targetId: "p1", topics: "تصميم" }] });
  assert.equal(context.topicWeights.get("تصميم"), 8);
});

test("like and follow events add three topic points and shares add two", () => {
  const context = build({ interests: "", eventRows: [
    { eventType: "like", targetType: "social_post", targetId: "p1", topics: "تصميم" },
    { eventType: "follow", targetType: "social_post", targetId: "p2", topics: "برمجة" },
    { eventType: "share", targetType: "social_post", targetId: "p3", topics: "تصوير" },
  ] });
  assert.equal(context.topicWeights.get("تصميم"), 3);
  assert.equal(context.topicWeights.get("برمجة"), 3);
  assert.equal(context.topicWeights.get("تصوير"), 2);
});

test("other feed events add one topic point and weights cap at twelve", () => {
  const events = Array.from({ length: 5 }, (_, index) => ({
    eventType: "open", targetType: "social_post", targetId: `p${index}`, topics: "تصميم",
  }));
  const context = build({ interests: "", eventRows: events });
  assert.equal(context.topicWeights.get("تصميم"), 5);
  const capped = build({ interests: "تصميم", eventRows: Array.from({ length: 5 }, (_, index) => ({
    eventType: "comment", targetType: "social_post", targetId: `p${index}`, topics: "تصميم",
  })) });
  assert.equal(capped.topicWeights.get("تصميم"), 12);
});

test("seen post ids include only social-post impression events", () => {
  const context = build({ eventRows: [
    { eventType: "impression", targetType: "social_post", targetId: "post-1", ownerId: "owner" },
    { eventType: "impression", targetType: "listing", targetId: "listing-1", ownerId: "owner" },
    { eventType: "like", targetType: "social_post", targetId: "post-2", ownerId: "owner" },
  ] });
  assert.deepEqual([...context.seenPostIds], ["post-1"]);
});

test("creator impression counts include only social-post impressions with an owner", () => {
  const context = build({ eventRows: [
    { eventType: "impression", targetType: "social_post", targetId: "p1", ownerId: "owner-a" },
    { eventType: "impression", targetType: "social_post", targetId: "p2", ownerId: "owner-a" },
    { eventType: "impression", targetType: "social_post", targetId: "p3", ownerId: "owner-b" },
    { eventType: "impression", targetType: "listing", targetId: "l1", ownerId: "owner-a" },
    { eventType: "impression", targetType: "social_post", targetId: "p4", ownerId: "" },
  ] });
  assert.equal(context.ownerImpressions.get("owner-a"), 2);
  assert.equal(context.ownerImpressions.get("owner-b"), 1);
  assert.equal(context.ownerImpressions.has(""), false);
});

test("empty context data remains valid for a member with no follows or events", () => {
  const context = build({ interests: "", followingRows: [], eventRows: [], questionFollowRows: [] });
  assert.equal(context.topicWeights.size, 0);
  assert.equal(context.following.size, 0);
  assert.equal(context.followedListings.size, 0);
  assert.equal(context.seenPostIds.size, 0);
  assert.equal(context.ownerImpressions.size, 0);
});
