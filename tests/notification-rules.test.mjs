import test from "node:test";
import assert from "node:assert/strict";
import {
  MEMBER_NOTIFICATION_TYPES,
  MEMBER_NOTIFICATION_TARGET_TYPES,
  normalizeMemberNotification,
} from "../functions/_shared/message-push/notification-rules.js";

const valid = (overrides = {}) => ({
  recipientId: "recipient",
  type: "social_like",
  targetType: "social_post",
  targetId: "post-1",
  title: "إعجاب جديد",
  body: "أعجب عضو بمنشورك.",
  ...overrides,
});

test("member notification allowlists retain the supported event types and targets", () => {
  assert.deepEqual(MEMBER_NOTIFICATION_TYPES, [
    "profile_follow","social_like","social_comment","social_share",
    "listing_like","reply_like","question_follow","question_answer","message",
  ]);
  assert.deepEqual(MEMBER_NOTIFICATION_TARGET_TYPES, ["profile","social_post","listing","reply","conversation"]);
});

test("valid member notifications preserve normalized fields", () => {
  const result = normalizeMemberNotification("actor", valid());
  assert.equal(result.ok, true);
  assert.deepEqual(result.notification, {
    recipientId: "recipient",
    type: "social_like",
    targetType: "social_post",
    targetId: "post-1",
    title: "إعجاب جديد",
    body: "أعجب عضو بمنشورك.",
  });
});

test("member notification rejects self-notifications", () => {
  assert.equal(normalizeMemberNotification("actor", valid({ recipientId: "actor" })).ok, false);
});

test("member notification rejects unknown event and target types", () => {
  assert.equal(normalizeMemberNotification("actor", valid({ type: "support_admin_reply" })).ok, false);
  assert.equal(normalizeMemberNotification("actor", valid({ targetType: "support_ticket" })).ok, false);
});

test("member notification requires recipient, target, title and body", () => {
  for (const overrides of [
    { recipientId: "" },
    { targetId: "" },
    { title: "   " },
    { body: "   " },
  ]) assert.equal(normalizeMemberNotification("actor", valid(overrides)).ok, false);
});

test("notification title is trimmed and capped at 160 characters", () => {
  const result = normalizeMemberNotification("actor", valid({ title: "  " + "x".repeat(180) + "  " }));
  assert.equal(result.ok, true);
  assert.equal(result.notification.title.length, 160);
});

test("notification body is trimmed and capped at 500 characters", () => {
  const result = normalizeMemberNotification("actor", valid({ body: "  " + "x".repeat(600) + "  " }));
  assert.equal(result.ok, true);
  assert.equal(result.notification.body.length, 500);
});

test("support-admin notifications remain outside the member-created allowlist", () => {
  assert.equal(normalizeMemberNotification("admin", valid({ type: "support_admin_reply" })).ok, false);
});
