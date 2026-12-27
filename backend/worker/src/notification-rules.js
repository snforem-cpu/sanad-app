export const MEMBER_NOTIFICATION_TYPES = Object.freeze([
  "profile_follow", "social_like", "social_comment", "social_share",
  "listing_like", "reply_like", "question_follow", "question_answer", "message",
]);
export const MEMBER_NOTIFICATION_TARGET_TYPES = Object.freeze([
  "profile", "social_post", "listing", "reply", "conversation",
]);

export function normalizeMemberNotification(actorId, input) {
  if (!input || typeof input !== "object") return { ok: false, error: "invalid_notification" };
  const recipientId = String(input.recipientId || "").trim();
  const type = String(input.type || "").trim();
  const targetType = String(input.targetType || "").trim();
  const targetId = String(input.targetId || "").trim();
  const title = String(input.title || "").trim().slice(0, 160);
  const body = String(input.body || "").trim().slice(0, 500);
  if (!recipientId || !targetId || !title || !body) return { ok: false, error: "missing_fields" };
  if (recipientId === String(actorId || "")) return { ok: false, error: "self_notification" };
  if (!MEMBER_NOTIFICATION_TYPES.includes(type)) return { ok: false, error: "invalid_type" };
  if (!MEMBER_NOTIFICATION_TARGET_TYPES.includes(targetType)) return { ok: false, error: "invalid_target_type" };
  return { ok: true, notification: { recipientId, type, targetType, targetId, title, body } };
}
