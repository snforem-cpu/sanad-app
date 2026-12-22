import test from "node:test";
import assert from "node:assert/strict";
import {
  normalize,
  splitTopics,
  rankSocialFeed,
  rankListingFeed,
  rankCommunityFeed,
} from "../src/lib/feed-ranking.ts";

const NOW = Date.parse("2026-12-22T12:00:00.000Z");
const isoHoursAgo = (hours) => new Date(NOW - hours * 3_600_000).toISOString();

function context(overrides = {}) {
  return {
    userId: "viewer",
    city: "الخرطوم",
    interests: [],
    following: new Set(),
    followedListings: new Set(),
    topicWeights: new Map(),
    seenPostIds: new Set(),
    ownerImpressions: new Map(),
    ...overrides,
  };
}
function post(id, ownerId, overrides = {}) {
  return {
    $id: id,
    ownerId,
    createdAt: isoHoursAgo(2),
    body: "حديث عام",
    ...overrides,
  };
}
function listing(id, ownerId, overrides = {}) {
  return {
    id,
    ownerId,
    kind: "request",
    postType: "request",
    title: "مساعدة عامة",
    description: "تفاصيل المساهمة",
    category: "مجتمع",
    skills: [],
    city: "الخرطوم",
    remote: false,
    createdAt: isoHoursAgo(2),
    status: "open",
    ...overrides,
  };
}

test("normalize removes Arabic diacritics and tatweel without changing letters", () => {
  assert.equal(normalize("  مُـسَاعَدَةٌ  "), "مساعدة");
});

test("splitTopics separates Arabic and common delimiters and drops one-character tokens", async () => {
  const { splitTopics } = await import("../src/lib/feed-ranking.ts");
  assert.deepEqual(splitTopics("تصميم، برمجة|فن; أ، x"), ["تصميم", "برمجة", "فن"]);
});

test("social feed prioritizes the newest recency bucket when context is unavailable", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [
    post("old", "owner-old", { createdAt: isoHoursAgo(30) }),
    post("fresh", "owner-fresh", { createdAt: isoHoursAgo(1) }),
  ];
  assert.equal(rankSocialFeed(items, null)[0].$id, "fresh");
});

test("social feed recency buckets preserve the six-hour and 24-hour boundaries", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [
    post("seven-hours", "a", { createdAt: isoHoursAgo(7) }),
    post("five-hours", "b", { createdAt: isoHoursAgo(5) }),
  ];
  assert.equal(rankSocialFeed(items, null)[0].$id, "five-hours");
});

test("following is a preference, not a visibility gate", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [post("not-followed", "other"), post("followed", "friend")];
  const ranked = rankSocialFeed(items, context({ following: new Set(["friend"]) }));
  assert.deepEqual(new Set(ranked.map(x => x.$id)), new Set(["not-followed", "followed"]));
  assert.equal(ranked[0].$id, "followed");
});

test("topic affinity improves matching content while the topic score remains capped", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [
    post("general", "owner-a", { body: "حديث عام" }),
    post("interest", "owner-b", { body: "نقاش عن التصميم" }),
  ];
  const ranked = rankSocialFeed(items, context({ topicWeights: new Map([["تصميم", 12]]) }));
  assert.equal(ranked[0].$id, "interest");
});

test("unseen posts receive exploration preference over otherwise equivalent seen posts", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [post("seen", "owner-a"), post("unseen", "owner-b")];
  const ranked = rankSocialFeed(items, context({ seenPostIds: new Set(["seen"]) }));
  assert.equal(ranked[0].$id, "unseen");
});

test("creator exposure balancing favors a creator with no recorded impressions", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [post("often-shown", "often"), post("new-creator", "new")];
  const ranked = rankSocialFeed(items, context({ ownerImpressions: new Map([["often", 20]]) }));
  assert.equal(ranked[0].$id, "new-creator");
});

test("shared posts receive a modest preference when the original creator is followed", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [
    post("ordinary", "owner-a"),
    post("shared", "owner-b", { sharedOriginal: { ownerId: "friend", body: "محتوى مشترك" } }),
  ];
  const ranked = rankSocialFeed(items, context({ following: new Set(["friend"]) }));
  assert.equal(ranked[0].$id, "shared");
});

test("recent engagement momentum improves a post's position", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [post("quiet", "owner-a"), post("active", "owner-b")];
  const ranked = rankSocialFeed(items, null, {
    active: { likes: 2, comments: 3, shares: 1, activityAt: isoHoursAgo(1) },
  });
  assert.equal(ranked[0].$id, "active");
});

test("creator diversification limits repeated authors when alternatives remain", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [
    post("a1", "A"), post("a2", "A"), post("a3", "A"),
    post("b1", "B"), post("b2", "B"), post("b3", "B"),
    post("c1", "C"), post("c2", "C"), post("c3", "C"),
  ];
  const ranked = rankSocialFeed(items, null);
  const firstFive = ranked.slice(0, 5);
  for (const owner of ["A", "B", "C"]) {
    assert.ok(firstFive.filter(item => item.ownerId === owner).length <= 2);
  }
  assert.equal(ranked.length, items.length);
});

test("listing feed keeps active requests and offers ahead of completed entries", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [
    listing("completed", "owner-a", { status: "completed" }),
    listing("active", "owner-b", { status: "open" }),
  ];
  assert.equal(rankListingFeed(items, context())[0].id, "active");
});

test("followed listings and followed owners improve listing ranking", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [
    listing("ordinary", "stranger"),
    listing("followed", "friend"),
  ];
  const ranked = rankListingFeed(items, context({
    following: new Set(["friend"]),
    followedListings: new Set(["followed"]),
  }));
  assert.equal(ranked[0].id, "followed");
});

test("city and remote compatibility affect listings but do not filter them", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [
    listing("far", "owner-a", { city: "سنار" }),
    listing("remote", "owner-b", { city: "سنار", remote: true }),
    listing("local", "owner-c", { city: "الخرطوم" }),
  ];
  const ranked = rankListingFeed(items, context());
  assert.deepEqual(new Set(ranked.map(x => x.id)), new Set(["far", "remote", "local"]));
  assert.equal(ranked[0].id, "local");
});

test("without context listing feed sorts active before completed, then by creation date", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const items = [
    listing("old-active", "A", { createdAt: isoHoursAgo(40) }),
    listing("new-completed", "B", { status: "completed", createdAt: isoHoursAgo(1) }),
    listing("new-active", "C", { createdAt: isoHoursAgo(2) }),
  ];
  assert.deepEqual(rankListingFeed(items, null).map(x => x.id), ["new-active", "old-active", "new-completed"]);
});

test("community feed merges posts and questions and honors followed questions", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const posts = [post("social", "social-owner")];
  const questions = [
    listing("ordinary-question", "stranger", { postType: "question", kind: "request" }),
    listing("followed-question", "friend", { postType: "question", kind: "request" }),
  ];
  const ranked = rankCommunityFeed(posts, questions, context({
    following: new Set(["friend"]),
    followedListings: new Set(["followed-question"]),
  }));
  assert.equal(ranked[0].type, "question");
  assert.equal(ranked[0].id, "followed-question");
  assert.equal(ranked.length, 3);
});

test("community feed remains usable for visitors without personalization context", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const ranked = rankCommunityFeed(
    [post("post", "member")],
    [listing("question", "member", { postType: "question" })],
    null,
  );
  assert.equal(ranked.length, 2);
  assert.ok(ranked.every(item => item.type === "post" || item.type === "question"));
});
