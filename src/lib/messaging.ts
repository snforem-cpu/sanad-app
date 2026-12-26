import type { Models } from "appwrite";
import { Permission, Query, Role, TablesDB } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { kernelCreate, kernelList } from "@/lib/sanad-kernel-client";
import { getMemberProfile } from "@/lib/social";

const db = new TablesDB(appwriteClient);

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
  recipientId?: number;
  recipientUserId?: string;
  senderKernelId?: number;
};

export type Conversation = {
  id: string;
  listingId: string;
  listingTitle: string;
  participantIds: string[];
  updatedAt: string;
  recipientKernelId?: string;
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

type KernelMessageRow = Models.Row & MessageRow & {
  recipientId: number;
  recipientUserId: string;
  senderKernelId: number;
  listingId?: string;
  listingTitle?: string;
};

function conversationIdFor(first: string, second: string, listingId = "") {
  const participants = [first, second].sort();
  return (listingId ? "listing:" + listingId + ":" : "direct:") + participants.join(":");
}

async function profileKernelId(userId: string): Promise<number> {
  const profile = await getMemberProfile(userId);
  const id = Number(profile?.kernelUserId || 0);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("لم يربط هذا العضو حسابه بنواة سند بعد. اطلب منه تسجيل الدخول مجدداً.");
  return id;
}

export async function startDirectConversation(targetUserId: string): Promise<Conversation> {
  const user = await appwriteAccount.get();
  const target = targetUserId.trim();
  if (!target || target === user.$id) throw new Error("لا يمكنك بدء محادثة مع نفسك.");
  const recipientKernelId = await profileKernelId(target);
  const senderKernelId = await profileKernelId(user.$id);
  const id = conversationIdFor(user.$id, target);
  const existing = (await kernelList<Models.Row & { conversationId:string; ownerId:string; recipientUserId:string; recipientId:number; senderKernelId:number; listingId?:string; listingTitle?:string; createdAt:string }>("conversations")).find(row=>row.conversationId===id);
  if (!existing) await kernelCreate("conversations", {
    conversationId:id, ownerId:user.$id, recipientUserId:target,
    senderKernelId, recipientId:recipientKernelId, listingId:"",
    listingTitle:"محادثة مباشرة", createdAt:new Date().toISOString(),
  });
  return { id, listingId:"", listingTitle:"محادثة مباشرة", participantIds:[user.$id,target], updatedAt:new Date().toISOString(), recipientKernelId };
}

export async function startConversation(listingId: string): Promise<Conversation> {
  const user = await appwriteAccount.get();
  const listing = await db.getRow<Models.Row & { ownerId:string; title:string; postType?:string }>({databaseId:DATABASE_ID,tableId:"listings",rowId:listingId});
  if(!listing.ownerId||listing.ownerId===user.$id)throw new Error("لا يمكنك بدء محادثة مع نفسك.");
  if(listing.postType==="question")throw new Error("المراسلة الخاصة مخصصة لطلبات الخدمات وعروضها.");
  const recipientKernelId=await profileKernelId(listing.ownerId);
  const senderKernelId=await profileKernelId(user.$id);
  const id=conversationIdFor(user.$id,listing.ownerId,listingId);
  const existing=(await kernelList<Models.Row & {conversationId:string}>("conversations")).find(row=>row.conversationId===id);
  if(!existing)await kernelCreate("conversations",{
    conversationId:id,ownerId:user.$id,recipientUserId:listing.ownerId,
    senderKernelId,recipientId:recipientKernelId,listingId,
    listingTitle:listing.title||"طلب أو عرض",createdAt:new Date().toISOString(),
  });
  return {id,listingId,listingTitle:listing.title||"طلب أو عرض",participantIds:[user.$id,listing.ownerId],updatedAt:new Date().toISOString(),recipientKernelId};
}

export async function listMyConversations(): Promise<Conversation[]> {
  const user=await appwriteAccount.get();
  const rows=await kernelList<Models.Row & {
    conversationId:string;ownerId:string;recipientUserId:string;recipientId:number;senderKernelId:number;
    listingId?:string;listingTitle?:string;createdAt:string;updatedAt?:string;
  }>("conversations");
  return rows.filter(row=>row.ownerId===user.$id||row.recipientUserId===user.$id).map(row=>{
    const isOwner=row.ownerId===user.$id;
    return {
      id:row.conversationId,listingId:row.listingId||"",listingTitle:row.listingTitle||"محادثة مباشرة",
      participantIds:[row.ownerId,row.recipientUserId],
      updatedAt:row.updatedAt||row.createdAt,
      recipientKernelId:isOwner?Number(row.recipientId):Number(row.senderKernelId),
    };
  }).sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt));
}

export async function listMessages(conversationId: string): Promise<DirectMessage[]> {
  const rows = await kernelList<KernelMessageRow>("messages");
  return rows.filter(row=>row.conversationId===conversationId)
    .sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)).map(toMessage);
}

export async function markMessageDelivered(_messageId: string): Promise<void> {
  // Delivery is inferred from recipient-visible reads; read receipts will be added as a separate domain event.
}

export async function sendMessage(conversationId: string, body: string): Promise<DirectMessage> {
  const cleanBody=body.trim();
  if(cleanBody.length<1||cleanBody.length>3000)throw new Error("يجب أن تكون الرسالة بين حرف واحد و3000 حرف.");
  const user=await appwriteAccount.get();
  const conversation=(await listMyConversations()).find(item=>item.id===conversationId);
  if(!conversation)throw new Error("المحادثة غير متاحة لهذا الحساب.");
  const recipientUserId=conversation.participantIds.find(id=>id!==user.$id)||"";
  const recipientKernelId=Number(conversation.recipientKernelId||0);
  if(!recipientUserId||!Number.isSafeInteger(recipientKernelId)||recipientKernelId<=0)throw new Error("تعذر تحديد مستلم الرسالة في النواة.");
  const senderKernelId=await profileKernelId(user.$id);
  const createdAt=new Date().toISOString();
  const id=await kernelCreate("messages",{
    conversationId,senderId:user.$id,senderKernelId,
    recipientUserId,recipientId:recipientKernelId,
    listingId:conversation.listingId,listingTitle:conversation.listingTitle,
    body:cleanBody,createdAt,
  });
  return {id,conversationId,senderId:user.$id,body:cleanBody,createdAt};
}

export function subscribeToIncomingMessages(
  userId: string,
  onMessage: (message: DirectMessage) => void,
): () => void {
  let known = new Set<string>();
  let initialized = false;
  let busy = false;
  const poll = async () => {
    if (busy) return;
    busy = true;
    try {
      const rows = await kernelList<KernelMessageRow>("messages");
      if (!initialized) { known = new Set(rows.map(row=>row.$id)); initialized = true; return; }
      for (const row of rows) {
        if (known.has(row.$id)) continue;
        known.add(row.$id);
        if (row.senderId !== userId && row.recipientUserId === userId) onMessage(toMessage(row));
      }
    } catch { /* transient offline state; next poll retries */ }
    finally { busy = false; }
  };
  void poll();
  const timer = window.setInterval(()=>void poll(),5000);
  return ()=>window.clearInterval(timer);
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
export async function listLatestMessages(conversationIds:string[]):Promise<Record<string,DirectMessage>>{
 const ids=new Set(conversationIds.filter(Boolean));
 if(!ids.size)return {};
 const rows=await kernelList<KernelMessageRow>("messages");
 const latest:Record<string,DirectMessage>={};
 for(const row of rows){
  if(!ids.has(row.conversationId))continue;
  const current=latest[row.conversationId];
  if(!current||Date.parse(row.createdAt)>Date.parse(current.createdAt))latest[row.conversationId]=toMessage(row);
 }
 return latest;
}
