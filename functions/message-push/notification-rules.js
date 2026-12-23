export const MEMBER_NOTIFICATION_TYPES = [
  "profile_follow",
  "social_like",
  "social_comment",
  "social_share",
  "listing_like",
  "reply_like",
  "question_follow",
  "question_answer",
  "message",
];

export const MEMBER_NOTIFICATION_TARGET_TYPES = [
  "profile",
  "social_post",
  "listing",
  "reply",
  "conversation",
];

export function normalizeMemberNotification(actorId, input) {
  const recipientId = String(input?.recipientId || "");
  const type = String(input?.type || "");
  const targetType = String(input?.targetType || "");
  const targetId = String(input?.targetId || "");
  const title = String(input?.title || "").trim().slice(0, 160);
  const body = String(input?.body || "").trim().slice(0, 500);

  if (
    !recipientId ||
    recipientId === actorId ||
    !targetId ||
    !title ||
    !body ||
    !MEMBER_NOTIFICATION_TYPES.includes(type) ||
    !MEMBER_NOTIFICATION_TARGET_TYPES.includes(targetType)
  ) {
    return { ok: false };
  }
  return {
    ok: true,
    notification: { recipientId, type, targetType, targetId, title, body },
  };
}
