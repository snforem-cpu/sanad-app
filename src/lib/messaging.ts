import type { Models } from "appwrite";
import { ID, Permission, Query, Role, TablesDB } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";

const db = new TablesDB(appwriteClient);
const DATABASE_ID = "sanad";
const CONVERSATIONS = "conversations";
const MESSAGES = "messages";

async function hasBlockBetween(firstId:string,secondId:string){
  const [forward,reverse]=await Promise.all([
    db.listRows({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[firstId]),Query.equal("blockedId",[secondId]),Query.limit(1)]}),
    db.listRows({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[secondId]),Query.equal("blockedId",[firstId]),Query.limit(1)]}),
  ]);
  return forward.rows.length>0||reverse.rows.length>0;
}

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
};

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
  };
}

export async function startConversation(listingId: string): Promise<Conversation> {
  const user = await appwriteAccount.get();
  const listing = await db.getRow({
    databaseId: DATABASE_ID,
    tableId: "listings",
    rowId: listingId,
  }) as Models.Row & { ownerId: string; title: string; postType?: string };

  if (listing.postType === "question") {
    throw new Error("المراسلة الخاصة مخصصة لطلبات الخدمات وعروضها.");
  }
  if (!listing.ownerId || listing.ownerId === user.$id) {
    throw new Error("لا يمكنك بدء محادثة مع نفسك.");
  }
  if (await hasBlockBetween(user.$id, listing.ownerId)) {
    throw new Error("لا يمكن بدء المحادثة بسبب وجود حظر بين الحسابين.");
  }

  const existing = await db.listRows<ConversationRow>({
    databaseId: DATABASE_ID,
    tableId: CONVERSATIONS,
    queries: [
      Query.equal("listingId", [listingId]),
      Query.limit(100),
    ],
  });
  const match = existing.rows.find((row) =>
    row.participantIds.includes(listing.ownerId) &&
    row.participantIds.includes(user.$id)
  );
  if (match) return toConversation(match);

  const now = new Date().toISOString();
  const participants = [user.$id, listing.ownerId];
  const row = await db.createRow<ConversationRow>({
    databaseId: DATABASE_ID,
    tableId: CONVERSATIONS,
    rowId: ID.unique(),
    data: {
      listingId,
      listingTitle: listing.title,
      participantIds: participants,
      participantOneId: user.$id,
      participantTwoId: listing.ownerId,
      createdAt: now,
      updatedAt: now,
    },
    permissions: [
      Permission.read(Role.user(user.$id)),
      Permission.read(Role.user(listing.ownerId)),
      Permission.update(Role.user(user.$id)),
      Permission.update(Role.user(listing.ownerId)),
    ],
  });
  return toConversation(row);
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
  const result = await db.listRows<MessageRow>({
    databaseId: DATABASE_ID,
    tableId: MESSAGES,
    queries: [
      Query.equal("conversationId", [conversationId]),
      Query.limit(100),
    ],
  });
  return result.rows
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map(toMessage);
}

export async function sendMessage(conversationId: string, body: string): Promise<DirectMessage> {
  const cleanBody = body.trim();
  if (cleanBody.length < 1 || cleanBody.length > 3000) {
    throw new Error("يجب أن تكون الرسالة بين حرف واحد و3000 حرف.");
  }
  const user = await appwriteAccount.get();
  const conversation = await db.getRow({
    databaseId: DATABASE_ID,
    tableId: CONVERSATIONS,
    rowId: conversationId,
  }) as ConversationRow;
  if (!conversation.participantIds.includes(user.$id)) {
    throw new Error("ليس لديك صلاحية الوصول إلى هذه المحادثة.");
  }
  const otherParticipant=conversation.participantIds.find((participantId)=>participantId!==user.$id);
  if(otherParticipant&&await hasBlockBetween(user.$id,otherParticipant))throw new Error("تم إيقاف إرسال الرسائل بسبب الحظر بين الحسابين.");

  const row = await db.createRow<MessageRow>({
    databaseId: DATABASE_ID,
    tableId: MESSAGES,
    rowId: ID.unique(),
    data: {
      conversationId,
      senderId: user.$id,
      body: cleanBody,
      createdAt: new Date().toISOString(),
    },
    permissions: [
      ...conversation.participantIds.map((participantId) =>
        Permission.read(Role.user(participantId))
      ),
      Permission.update(Role.user(user.$id)),
      Permission.delete(Role.user(user.$id)),
    ],
  });

  const now = new Date().toISOString();
  await db.updateRow({
    databaseId: DATABASE_ID,
    tableId: CONVERSATIONS,
    rowId: conversationId,
    data: { updatedAt: now },
  });
  return toMessage(row);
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
