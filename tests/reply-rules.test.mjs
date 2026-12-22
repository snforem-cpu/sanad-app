import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeReplyBody,
  assertQuestionReplyTarget,
  sortRepliesChronologically,
} from "../src/lib/reply-rules.ts";

test("reply body is trimmed before saving", () => {
  assert.equal(normalizeReplyBody("  إجابة مفيدة  "), "إجابة مفيدة");
});

test("reply body accepts the two to 2000 character boundaries", () => {
  assert.equal(normalizeReplyBody("ab"), "ab");
  assert.equal(normalizeReplyBody("x".repeat(2000)).length, 2000);
});

test("reply body rejects blank, one-character and oversized answers", () => {
  for (const body of ["", " ", "x", "x".repeat(2001)]) {
    assert.throws(() => normalizeReplyBody(body), /Reply must be between 2 and 2000 characters/);
  }
});

test("replies can be attached only to community questions", () => {
  assert.doesNotThrow(() => assertQuestionReplyTarget("question"));
  for (const postType of ["request","offer",undefined,""]) {
    assert.throws(() => assertQuestionReplyTarget(postType), /Replies can only be added to community questions/);
  }
});

test("reply ordering is chronological and does not mutate the source array", () => {
  const rows = [
    { id: "late", createdAt: "2026-12-22T12:00:00.000Z" },
    { id: "early", createdAt: "2026-12-22T10:00:00.000Z" },
    { id: "middle", createdAt: "2026-12-22T11:00:00.000Z" },
  ];
  const sorted = sortRepliesChronologically(rows);
  assert.deepEqual(sorted.map(row => row.id), ["early","middle","late"]);
  assert.equal(rows[0].id, "late");
});
