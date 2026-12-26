export const MAX_MESSAGE_LENGTH = 3000;

export function normalizeMessageBody(value) {
  return String(value || "").trim();
}

export function isValidMessageBody(body) {
  return typeof body === "string" && body.length >= 1 && body.length <= MAX_MESSAGE_LENGTH;
}

export function getConversationParticipants(conversation) {
  if (Array.isArray(conversation?.participantIds)) return conversation.participantIds;
  return [conversation?.participantOneId, conversation?.participantTwoId].filter(Boolean);
}

export function sortParticipantPair(firstId, secondId) {
  return [String(firstId || ""), String(secondId || "")].sort();
}

export function validateDirectTarget(actorId, targetId) {
  if (!targetId) return "recipient-required";
  if (targetId === actorId) return "cannot-contact-self";
  return null;
}

export function validateListingConversationTarget(actorId, ownerId, postType) {
  if (!ownerId || ownerId === actorId) return "cannot-contact-self";
  if (postType === "question") return "private-messaging-not-available-for-questions";
  return null;
}

export function canMarkDelivered(actorId, senderId, participants) {
  return Array.isArray(participants) && participants.includes(actorId) && senderId !== actorId;
}

export function isConversationParticipant(actorId, participants) {
  return Array.isArray(participants) && participants.includes(actorId);
}
