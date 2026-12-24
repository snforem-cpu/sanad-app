import test from "node:test";
import assert from "node:assert/strict";
import { rankMatches, rankProfileMatches } from "../src/lib/matching.ts";

const listing = (overrides = {}) => ({
  id: "a", ownerId: "owner-a", kind: "request", postType: "request",
  title: "أحتاج مساعدة في إصلاح منزل", description: "إصلاح تمديدات المنزل",
  category: "خدمات منزلية", skills: ["كهرباء"], city: "أم درمان",
  remote: false, availability: "مرن", terms: "تطوع",
  createdAt: "2026-01-01T00:00:00.000Z", ...overrides,
});
const context = (overrides = {}) => ({
  following: new Set(), followedListings: new Set(), behaviorTopicWeights: new Map(),
  ...overrides,
});

test("same-city request and offer match even when free-text skills differ", () => {
  const source = listing();
  const offer = listing({ id: "b", kind: "offer", postType: "offer", skills: ["صيانة أجهزة"], city: "أم درمان" });
  const matches = rankMatches(source, [offer]);
  assert.equal(matches.length, 1);
  assert.ok(matches[0].score >= 50);
});

test("different cities match remotely only when both sides allow remote work", () => {
  const source = listing({ remote: true });
  const compatible = listing({ id: "b", kind: "offer", postType: "offer", city: "الخرطوم", remote: true });
  const incompatible = listing({ id: "c", kind: "offer", postType: "offer", city: "الخرطوم", remote: false });
  assert.equal(rankMatches(source, [compatible]).length, 1);
  assert.equal(rankMatches(source, [incompatible]).length, 0);
});

test("followed creators and followed listings improve match ranking", () => {
  const source = listing();
  const ordinary = listing({ id: "b", kind: "offer", postType: "offer", ownerId: "other" });
  const followed = listing({ id: "c", kind: "offer", postType: "offer", ownerId: "followed" });
  const ranked = rankMatches(source, [ordinary, followed], context({
    following: new Set(["followed"]), followedListings: new Set(["c"]),
  }));
  assert.equal(ranked[0].listing.id, "c");
});

test("view and engagement topic history influences matches without reading skills", () => {
  const source = listing();
  const relevant = listing({ id: "b", kind: "offer", postType: "offer", title: "إصلاح منزل وصيانة" , skills: [] });
  const unrelated = listing({ id: "c", kind: "offer", postType: "offer", title: "تعليم لغة", description: "دروس لغة", skills: ["كهرباء"] });
  const ranked = rankMatches(source, [unrelated, relevant], context({
    behaviorTopicWeights: new Map([["إصلاح", 12], ["منزل", 12], ["صيانة", 8]]),
  }));
  assert.equal(ranked[0].listing.id, "b");
});

test("profile suggestions use city and behavior, not free-text skills", () => {
  const local = listing({ id: "b", kind: "offer", postType: "offer", skills: ["شيء مختلف"] });
  const distant = listing({ id: "c", kind: "offer", postType: "offer", city: "بورتسودان", remote: false });
  const ranked = rankProfileMatches({ city: "أم درمان" }, [distant, local]);
  assert.equal(ranked[0].listing.id, "b");
});
