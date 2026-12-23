import { sanadApi } from "@/lib/sanad-runtime";

type ApiConversation = { $id: string; listingId: string; listingTitle: string; participantIds: string[]; updatedAt: string; latestMessage?: ApiMessage | null; unreadCount?: number };
type ApiMessage = { $id: string; conversationId: string; senderId: string; body: string; createdAt: string; deliveredAt?: string; readAt?: string };

export type Conversation = { id: string; listingId: string; listingTitle: string; participantIds: string[]; updatedAt: string; latestMessage?: DirectMessage | null; unreadCount?: number };
export type DirectMessage = { id: string; conversationId: string; senderId: string; body: string; createdAt: string; deliveredAt?: string; readAt?: string };
export type ConversationProfile = { userId: string; displayName: string; avatarId: string };
export type PresenceRecord = { userId: string; lastSeenAt: string };

function toConversation(row: ApiConversation): Conversation {
  return { id: row.$id, listingId: row.listingId, listingTitle: row.listingTitle, participantIds: row.participantIds || [], updatedAt: row.updatedAt, latestMessage: row.latestMessage ? toMessage(row.latestMessage) : null, unreadCount: Number(row.unreadCount || 0) };
}
function toMessage(row: ApiMessage): DirectMessage {
  return { id: row.$id, conversationId: row.conversationId, senderId: row.senderId, body: row.body, createdAt: row.createdAt, deliveredAt: row.deliveredAt || "", readAt: row.readAt || "" };
}

export async function getConversationProfiles(userIds: string[]): Promise<Record<string, ConversationProfile>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const profiles = await Promise.all(ids.map(async userId => {
    try {
      const result = await sanadApi.getProfile(userId) as { profile?: { userId?: string; displayName?: string; avatarId?: string } };
      const profile = result.profile;
      return profile ? [userId, { userId, displayName: profile.displayName || "عضو سند", avatarId: profile.avatarId || "" }] as const : null;
    } catch { return null; }
  }));
  return Object.fromEntries(profiles.filter((x): x is readonly [string, ConversationProfile] => Boolean(x)));
}

export async function startDirectConversation(targetUserId: string): Promise<Conversation> {
  const cleanTargetId = targetUserId.trim();
  if (!cleanTargetId) throw new Error("تعذر تحديد الحساب المطلوب مراسلته.");
  const result = await sanadApi.startDirectConversation(cleanTargetId) as { conversation: ApiConversation };
  return toConversation(result.conversation);
}
export async function startConversation(listingId: string): Promise<Conversation> {
  const result = await sanadApi.startConversation(listingId) as { conversation: ApiConversation };
  return toConversation(result.conversation);
}
export async function listMyConversations(): Promise<Conversation[]> {
  const result = await sanadApi.listConversations() as { conversations?: ApiConversation[] };
  return (result.conversations || []).map(toConversation);
}
export async function listMessages(conversationId: string): Promise<DirectMessage[]> {
  const result = await sanadApi.listMessages(conversationId) as { messages?: ApiMessage[] };
  return (result.messages || []).map(toMessage).sort((a,b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}
export async function markMessageDelivered(messageId: string): Promise<void> {
  await sanadApi.markMessageDelivered(messageId);
}
export async function sendMessage(conversationId: string, body: string): Promise<DirectMessage> {
  const cleanBody = body.trim();
  if (cleanBody.length < 1 || cleanBody.length > 3000) throw new Error("يجب أن تكون الرسالة بين حرف واحد و3000 حرف.");
  const result = await sanadApi.sendMessage(conversationId, { body: cleanBody }) as { message: ApiMessage };
  return toMessage(result.message);
}

export function subscribeToIncomingMessages(userId: string, onMessage: (message: DirectMessage) => void): () => void {
  let active = true;
  let since = new Date(Date.now() - 30_000).toISOString();
  const seen = new Set<string>();
  const poll = async () => {
    if (!active || (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
    try {
      const result = await sanadApi.pollUpdates(since) as { messages?: ApiMessage[]; notifications?: Array<{ $id?: string; type?: string; targetId?: string; title?: string; body?: string }>; serverTime?: string };
      for (const row of result.messages || []) {
        if (!row.$id || !row.senderId || row.senderId === userId || seen.has(row.$id)) continue;
        seen.add(row.$id);
        onMessage(toMessage(row));
      }
      for (const notice of result.notifications || []) {
        if (notice.type === "question_answer" && notice.targetId) {
          window.dispatchEvent(new CustomEvent("sanad-question-updated", { detail: { listingId: notice.targetId } }));
        }
        window.dispatchEvent(new CustomEvent("sanad-notification-received", { detail: notice }));
      }
      if (result.serverTime) since = result.serverTime;
    } catch { /* transient offline or signed-out state; retry on next interval */ }
  };
  void poll();
  const timer = window.setInterval(() => void poll(), 8000);
  const onFocus = () => void poll();
  window.addEventListener("focus", onFocus);
  return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", onFocus); };
}

export async function heartbeatPresence(): Promise<void> {
  await sanadApi.heartbeatPresence();
}
export async function getConversationPresence(userIds: string[]): Promise<Record<string, PresenceRecord>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return {};
  const result = await sanadApi.getPresence(ids) as { presence?: Record<string, PresenceRecord> };
  return result.presence || {};
}
export async function listLatestMessages(conversationIds: string[]): Promise<Record<string, DirectMessage>> {
  const ids = [...new Set(conversationIds.filter(Boolean))];
  if (!ids.length) return {};
  const result = await sanadApi.listLatestMessages(ids) as { messages?: Record<string, ApiMessage> };
  return Object.fromEntries(Object.entries(result.messages || {}).map(([id, message]) => [id, toMessage(message)]));
}
