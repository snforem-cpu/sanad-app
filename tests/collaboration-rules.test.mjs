import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCollaborationStatusPatch,
  assertReviewRating,
  assertReviewEligibility,
  normalizeReviewComment,
} from "../src/lib/collaboration-rules.ts";

const NOW = "2026-12-22T12:00:00.000Z";
const proposed = (overrides = {}) => ({
  requesterId: "requester",
  ownerId: "owner",
  status: "proposed",
  requesterCompleted: false,
  ownerCompleted: false,
  ...overrides,
});

test("only the owner can accept a proposed collaboration", () => {
  const patch = buildCollaborationStatusPatch(proposed(), "owner", "in_progress", NOW);
  assert.deepEqual(patch, { status: "in_progress", updatedAt: NOW, updatedBy: "owner" });
  assert.throws(() => buildCollaborationStatusPatch(proposed(), "requester", "in_progress", NOW), /قبول بدء التعاون متاح لصاحب العرض أو الطلب فقط/);
});

test("first participant completion confirmation does not complete the collaboration", () => {
  const patch = buildCollaborationStatusPatch(proposed({ status: "in_progress" }), "requester", "completed", NOW);
  assert.equal(patch.status, "in_progress");
  assert.equal(patch.requesterCompleted, true);
  assert.equal(patch.ownerCompleted, false);
  assert.equal("completedAt" in patch, false);
});

test("second participant confirmation completes the collaboration and timestamps it", () => {
  const patch = buildCollaborationStatusPatch(proposed({
    status: "in_progress",
    requesterCompleted: true,
  }), "owner", "completed", NOW);
  assert.deepEqual(patch, {
    requesterCompleted: true,
    ownerCompleted: true,
    status: "completed",
    updatedAt: NOW,
    updatedBy: "owner",
    completedAt: NOW,
  });
});

test("completion confirmations work in either participant order", () => {
  const ownerFirst = buildCollaborationStatusPatch(proposed({ status: "in_progress" }), "owner", "completed", NOW);
  assert.equal(ownerFirst.ownerCompleted, true);
  assert.equal(ownerFirst.requesterCompleted, false);
  const requesterSecond = buildCollaborationStatusPatch(proposed({
    status: "in_progress",
    ownerCompleted: true,
  }), "requester", "completed", NOW);
  assert.equal(requesterSecond.status, "completed");
  assert.equal(requesterSecond.completedAt, NOW);
});

test("non-participants cannot change collaboration state", () => {
  assert.throws(() => buildCollaborationStatusPatch(proposed(), "intruder", "cancelled", NOW), /هذه الخطوة متاحة لطرفي التعاون فقط/);
});

test("completed and cancelled collaborations are immutable", () => {
  for (const status of ["completed", "cancelled"]) {
    assert.throws(() => buildCollaborationStatusPatch(proposed({ status }), "owner", "in_progress", NOW), /تم إغلاق هذا التعاون ولا يمكن تغيير حالته/);
  }
});

test("a collaboration cannot be completed before it is in progress", () => {
  assert.throws(() => buildCollaborationStatusPatch(proposed(), "owner", "completed", NOW), /ابدأ التعاون أولاً قبل تأكيد إكماله/);
});

test("either participant may cancel an open collaboration", () => {
  for (const userId of ["requester", "owner"]) {
    assert.deepEqual(
      buildCollaborationStatusPatch(proposed(), userId, "cancelled", NOW),
      { status: "cancelled", updatedAt: NOW, updatedBy: userId },
    );
  }
});

test("all ordinary status updates record the actor and timestamp", () => {
  assert.deepEqual(
    buildCollaborationStatusPatch(proposed(), "owner", "proposed", NOW),
    { status: "proposed", updatedAt: NOW, updatedBy: "owner" },
  );
});

test("review ratings are restricted to integer values from one through five", () => {
  for (const rating of [1, 2, 3, 4, 5]) assert.doesNotThrow(() => assertReviewRating(rating));
  for (const rating of [0, 6, 2.5, NaN]) assert.throws(() => assertReviewRating(rating), /التقييم يجب أن يكون من نجمة إلى خمس نجوم/);
});

test("reviews require a completed collaboration", () => {
  assert.throws(() => assertReviewEligibility(
    { status: "in_progress", requesterId: "requester", ownerId: "owner" },
    { kind: "offer" }, "requester", "owner",
  ), /يمكن تقييم التعاون بعد إكماله فقط/);
});

test("reviews are only available for offers, not requests or questions", () => {
  const collaboration = { status: "completed", requesterId: "requester", ownerId: "owner" };
  for (const listing of [{ kind: "request" }, { postType: "question", kind: "request" }]) {
    assert.throws(() => assertReviewEligibility(collaboration, listing, "requester", "owner"), /التقييم متاح للخدمات والمهارات المعروضة فقط/);
  }
  assert.doesNotThrow(() => assertReviewEligibility(collaboration, { kind: "offer" }, "requester", "owner"));
});

test("only the requester may review the offer owner", () => {
  const collaboration = { status: "completed", requesterId: "requester", ownerId: "owner" };
  assert.throws(() => assertReviewEligibility(collaboration, { kind: "offer" }, "owner", "requester"), /التقييم مخصص لصاحب الخدمة من الشخص الذي استفاد منها/);
  assert.throws(() => assertReviewEligibility(collaboration, { kind: "offer" }, "requester", "other"), /التقييم مخصص لصاحب الخدمة من الشخص الذي استفاد منها/);
});

test("review comments are trimmed and capped at 1000 characters", () => {
  assert.equal(normalizeReviewComment("  ممتاز  "), "ممتاز");
  assert.equal(normalizeReviewComment("x".repeat(1100)).length, 1000);
});
