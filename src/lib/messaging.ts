import type { Models } from "appwrite";
import { Functions, Permission, Query, Role, TablesDB } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";

const db = new TablesDB(appwriteClient);
const functions = new Functions(appwriteClient);
const MESSAGING_FUNCTION_ID = "6b26a094002b222b2ef7";

type MessagingActionResponse = { ok: boolean; error?: string; conversation?: ConversationRow; message?: MessageRow };

async function runMessagingAction(payload: Record<string, string>): Promise<MessagingActionResponse> {
  const execution = await functions.createExecution({ functionId: MESSAGING_FUNCTION_ID, body: JSON.stringify(payload), async: false });
  let result: MessagingActionResponse;
  try { result = JSON.parse(execution.responseBody || "{}"); } catch { throw new Error("تعذر قراءة استجابة خدمة المراسلة."); }
  if (execution.responseStatusCode < 200 || execution.responseStatusCode >= 300 || !result.ok) {
    const errors: Record<string, string> = { "authentication-required": "يرجى تسجيل الدخول أولاً.", "cannot-contact-self": "لا يمكنك بدء محادثة مع نفسك.", "private-messaging-not-available-for-questions": "المراسلة الخاصة مخصصة لطلبات الخدمات وعروضها.", "blocked-between-members": "لا يمكن بدء التواصل بسبب وجود حظر بين الحسابين.", "not-a-participant": "ليس لديك صلاحية الوصول إلى هذه المحادثة.", "invalid-message": "يجب أن تكون الرسالة بين حرف واحد و3000 حرف." };
    const errorCode = result.error || "";
    throw new Error(errors[errorCode] || errorCode || "تعذر تنفيذ عملية المراسلة.");
  }
  return result;
}
const DATABASE_ID = "sanad";
const CONVERSATIONS = "conversations";
const MESSAGES = "messages";

type ConversationRow = Models.Row & {
  $id: string;
  listingId: string;
  listingTitle: string;
  participantIds: string[];
  participantOneId?: string;
  participantTwoId?: string;
  createdAt: string;
  updatedAt: string;
};

type MessageRow = Models.Row & {
  $id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string;
  deliveredAt?: string;
  readAt?: string;
};

export type Conversation = {
  id: string;
  listingId: string;
  listingTitle: string;
  participantIds: string[];
  updatedAt: string;
};

export type DirectMessage = {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string;
  deliveredAt?: string;
  readAt?: string;
};

export type ConversationProfile = { userId: string; displayName: string; avatarId: string };

export async function getConversationProfiles(userIds: string[]): Promise<Record<string, ConversationProfile>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return {};
  const result = await db.listRows<Models.Row & ConversationProfile>({ databaseId: DATABASE_ID, tableId: "user_profiles", queries: [Query.equal("userId", ids), Query.limit(100)] });
  return Object.fromEntries(result.rows.map((row) => [row.userId, { userId: row.userId, displayName: row.displayName || "عضو سند", avatarId: row.avatarId || "" }]));
}

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.$id,
    listingId: row.listingId,
    listingTitle: row.listingTitle,
    participantIds: row.participantIds,
    updatedAt: row.updatedAt,
  };
}

function toMessage(row: MessageRow): DirectMessage {
  return {
    id: row.$id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    body: row.body,
    createdAt: row.createdAt,
    deliveredAt: row.deliveredAt || "",
    readAt: row.readAt || "",
  };
}

export async function startDirectConversation(targetUserId: string): Promise<Conversation> {
  const cleanTargetId = targetUserId.trim();
  if (!cleanTargetId) throw new Error("تعذر تحديد الحساب المطلوب مراسلته.");
  await appwriteAccount.get();
  const result = await runMessagingAction({ action: "start-direct-conversation", targetUserId: cleanTargetId });
  return toConversation(result.conversation as ConversationRow);
}

export async function startConversation(listingId: string): Promise<Conversation> {
  await appwriteAccount.get();
  const result = await runMessagingAction({ action: "start-conversation", listingId });
  return toConversation(result.conversation as ConversationRow);
}

export async function listMyConversations(): Promise<Conversation[]> {
  const user = await appwriteAccount.get();
  const [asFirst, asSecond] = await Promise.all([
    db.listRows<ConversationRow>({ databaseId: DATABASE_ID, tableId: CONVERSATIONS, queries: [Query.equal("participantOneId", [user.$id]), Query.limit(100)] }),
    db.listRows<ConversationRow>({ databaseId: DATABASE_ID, tableId: CONVERSATIONS, queries: [Query.equal("participantTwoId", [user.$id]), Query.limit(100)] }),
  ]);
  const unique = new Map<string, ConversationRow>();
  for (const row of [...asFirst.rows, ...asSecond.rows]) unique.set(row.$id, row);
  return [...unique.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).map(toConversation);
}

export async function listMessages(conversationId: string): Promise<DirectMessage[]> {
  await appwriteAccount.get();
  await runMessagingAction({ action: "mark-read", conversationId });
  const refreshed = await db.listRows<MessageRow>({ databaseId: DATABASE_ID, tableId: MESSAGES, queries: [Query.equal("conversationId", [conversationId]), Query.limit(100)] });
  return refreshed.rows.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).map(toMessage);
}

export async function markMessageDelivered(messageId: string): Promise<void> {
  await appwriteAccount.get();
  await runMessagingAction({ action: "mark-delivered", messageId });
}

export async function sendMessage(conversationId: string, body: string): Promise<DirectMessage> {
  const cleanBody = body.trim();
  if (cleanBody.length < 1 || cleanBody.length > 3000) throw new Error("يجب أن تكون الرسالة بين حرف واحد و3000 حرف.");
  await appwriteAccount.get();
  const result = await runMessagingAction({ action: "send-message", conversationId, body: cleanBody });
  return toMessage(result.message as MessageRow);
}


export function subscribeToIncomingMessages(
  userId: string,
  onMessage: (message: DirectMessage) => void,
): () => void {
  return appwriteClient.subscribe(
    `databases.${DATABASE_ID}.tables.${MESSAGES}.rows`,
    (event) => {
      const row = event.payload as MessageRow;
      if (!row?.$id || !row.senderId || row.senderId === userId) return;
      onMessage(toMessage(row));
    },
  );
}


export type PresenceRecord = { userId: string; lastSeenAt: string };
const PRESENCE_TABLE = "user_presence";
export async function heartbeatPresence(): Promise<void> {
 const user=await appwriteAccount.get(),now=new Date().toISOString();
 try { await db.updateRow({databaseId:DATABASE_ID,tableId:PRESENCE_TABLE,rowId:user.$id,data:{userId:user.$id,lastSeenAt:now}}); }
 catch(error) { const e=error as {code?:number;type?:string}; if(e.code!==404&&e.type!=="row_not_found")throw error; await db.createRow({databaseId:DATABASE_ID,tableId:PRESENCE_TABLE,rowId:user.$id,data:{userId:user.$id,lastSeenAt:now},permissions:[Permission.read(Role.any()),Permission.update(Role.user(user.$id))]}); }
}
export async function getConversationPresence(userIds:string[]):Promise<Record<string,PresenceRecord>> {
 const ids=[...new Set(userIds.filter(Boolean))];if(!ids.length)return {};
 try {const r=await db.listRows<Models.Row & PresenceRecord>({databaseId:DATABASE_ID,tableId:PRESENCE_TABLE,queries:[Query.equal("userId",ids),Query.limit(100)]});return Object.fromEntries(r.rows.map(x=>[x.userId,{userId:x.userId,lastSeenAt:x.lastSeenAt}]));}catch{return {};}
}
export async function listLatestMessages(conversationIds:string[]):Promise<Record<string,DirectMessage>> {
 const ids=[...new Set(conversationIds.filter(Boolean))];const rows=await Promise.all(ids.map(async id=>{try{const r=await db.listRows<MessageRow>({databaseId:DATABASE_ID,tableId:MESSAGES,queries:[Query.equal("conversationId",[id]),Query.limit(100)]});const latest=[...r.rows].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))[0];return latest?[id,toMessage(latest)] as const:null;}catch{return null;}}));return Object.fromEntries(rows.filter((x):x is readonly [string,DirectMessage]=>Boolean(x)));
}
