import test from "node:test";
import assert from "node:assert/strict";
import { rankMatches, rankProfileMatches } from "../src/lib/matching.ts";

const listing = (overrides = {}) => ({
  id: "listing-1",
  ownerId: "member-a",
  ownerName: "عضو",
  kind: "request",
  title: "مساعدة في التصميم",
  description: "نحتاج إلى تصميم",
  category: "تصميم",
  skills: ["تصميم", "هوية بصرية"],
  city: "الخرطوم",
  remote: false,
  availability: "مساءً",
  terms: "تطوعي",
  createdAt: "2026-12-20T10:00:00.000Z",
  status: "open",
  ...overrides,
});

test("rankMatches: identical complementary listings score 100 with all reasons", () => {
  const source = listing({ id: "source", kind: "request" });
  const candidate = listing({ id: "candidate", ownerId: "member-b", kind: "offer" });
  const [match] = rankMatches(source, [candidate]);

  assert.equal(match.listing.id, "candidate");
  assert.equal(match.score, 100);
  assert.deepEqual(match.reasons, [
    "توافق المهارات",
    "نفس المجال",
    "نفس المنطقة",
    "توافق التوفر",
    "شروط تعاون مناسبة",
  ]);
});

test("rankMatches: excludes same-kind, same-id, and question listings", () => {
  const source = listing({ id: "source", kind: "request" });
  const candidates = [
    listing({ id: "same-kind", kind: "request" }),
    listing({ id: "same-id", kind: "offer" }),
    listing({ id: "question", kind: "offer", postType: "question" }),
  ];

  assert.deepEqual(rankMatches(source, candidates), []);
});

test("rankMatches: missing comparison fields are omitted from the denominator", () => {
  const source = listing({
    id: "source",
    skills: [],
    category: "",
    city: "",
    availability: "",
    terms: "",
  });
  const candidate = listing({
    id: "candidate",
    kind: "offer",
    skills: [],
    category: "",
    city: "",
    availability: "",
    terms: "",
    remote: false,
  });

  const matches = rankMatches(source, [candidate]);
  assert.equal(matches.length, 0);
});

test("rankMatches: remote compatibility contributes the location weight", () => {
  const source = listing({ id: "source", skills: [], category: "", city: "سنار", remote: false, availability: "", terms: "" });
  const candidate = listing({ id: "remote", kind: "offer", skills: [], category: "", city: "الخرطوم", remote: true, availability: "", terms: "" });
  const [match] = rankMatches(source, [candidate]);

  assert.equal(match.score, 100);
  assert.deepEqual(match.reasons, ["إمكانية العمل عن بُعد"]);
});

test("rankMatches: candidates below the 20-point threshold are omitted", () => {
  const source = listing({ id: "source", skills: [], category: "", city: "سنار", remote: false, availability: "", terms: "" });
  const candidate = listing({ id: "candidate", kind: "offer", skills: [], category: "", city: "الخرطوم", remote: false, availability: "", terms: "" });

  assert.deepEqual(rankMatches(source, [candidate]), []);
});

test("rankMatches: results are sorted by descending score", () => {
  const source = listing({ id: "source" });
  const partial = listing({
    id: "partial",
    kind: "offer",
    category: "تصميم",
    skills: [],
    city: "مدينة أخرى",
    availability: "",
    terms: "",
  });
  const exact = listing({ id: "exact", kind: "offer" });

  const matches = rankMatches(source, [partial, exact]);
  assert.deepEqual(matches.map((match) => match.listing.id), ["exact", "partial"]);
  assert.ok(matches[0].score > matches[1].score);
});

test("rankProfileMatches: combines interests, locality and remote availability", () => {
  const profile = { city: "سنار", interests: "تصميم، برمجة" };
  const local = listing({ id: "local", city: "سنار", skills: ["تصميم", "برمجة"] });
  const remote = listing({ id: "remote", city: "الخرطوم", skills: ["تصميم"], remote: true });

  const matches = rankProfileMatches(profile, [remote, local]);
  assert.equal(matches[0].listing.id, "local");
  assert.equal(matches[0].score, 100);
  assert.ok(matches.some((match) => match.listing.id === "remote"));
});

test("rankProfileMatches: returns at most six matches, sorted by score", () => {
  const profile = { city: "سنار", interests: "تصميم" };
  const candidates = Array.from({ length: 8 }, (_, index) =>
    listing({
      id: `candidate-${index}`,
      city: "سنار",
      skills: ["تصميم"],
      title: `فرصة ${index}`,
    }),
  );

  const matches = rankProfileMatches(profile, candidates);
  assert.equal(matches.length, 6);
  assert.ok(matches.every((match, index) => index === 0 || matches[index - 1].score >= match.score));
});
