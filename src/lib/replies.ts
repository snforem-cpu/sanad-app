import type { Models } from "appwrite";
import { ID, Permission, Query, Role, TablesDB } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { createMemberNotification } from "@/lib/community";

const tablesDB = new TablesDB(appwriteClient);
const DATABASE_ID = "sanad";
const TABLE_ID = "replies";
const LISTINGS_TABLE_ID = "listings";

export type Reply = {
  id: string;
  listingId: string;
  body: string;
  createdAt: string;
  ownerId?: string;
  ownerName?: string;
};

type ReplyRow = Models.Row & {
  $id: string;
  listingId: string;
  ownerId: string;
  ownerName?: string;
  body: string;
  createdAt: string;
};

function toReply(row: ReplyRow): Reply {
  return {
    id: row.$id,
    ownerId: row.ownerId,
    ownerName: row.ownerName || "عضو سند",
    listingId: row.listingId,
    body: row.body,
    createdAt: new Date(row.createdAt).toLocaleString("ar"),
  };
}

export async function listReplies(listingId: string): Promise<Reply[]> {
  const result = await tablesDB.listRows<ReplyRow>({
    databaseId: DATABASE_ID,
    tableId: TABLE_ID,
    queries: [
      Query.equal("listingId", [listingId]),
      Query.limit(100),
    ],
  });
  return result.rows
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map(toReply);
}

export async function listRepliesForListings(listingIds: string[]): Promise<Record<string, Reply[]>> {
  const grouped: Record<string, Reply[]> = {};
  for (const id of listingIds) grouped[id] = [];
  if (!listingIds.length) return grouped;
  const result = await tablesDB.listRows<ReplyRow>({
    databaseId: DATABASE_ID,
    tableId: TABLE_ID,
    queries: [Query.equal("listingId", listingIds), Query.orderAsc("$createdAt"), Query.limit(500)],
  });
  for (const row of result.rows) {
    if (grouped[row.listingId]) grouped[row.listingId].push(toReply(row));
  }
  return grouped;
}

export async function createReply(listingId: string, body: string): Promise<Reply> {
  const cleanBody = body.trim();
  if (cleanBody.length < 2 || cleanBody.length > 2000) {
    throw new Error("Reply must be between 2 and 2000 characters.");
  }
  const parent = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: LISTINGS_TABLE_ID, rowId: listingId });
  if (parent.postType !== "question") {
    throw new Error("Replies can only be added to community questions.");
  }
  const user = await appwriteAccount.get();
  if(parent.ownerId&&parent.ownerId!==user.$id){
    const [outgoing,incoming]=await Promise.all([
      tablesDB.listRows({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[user.$id]),Query.equal("blockedId",[String(parent.ownerId)]),Query.limit(1)]}),
      tablesDB.listRows({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[String(parent.ownerId)]),Query.equal("blockedId",[user.$id]),Query.limit(1)]}),
    ]);
    if(outgoing.rows.length||incoming.rows.length)throw new Error("لا يمكنك الإجابة بسبب الحظر بين الحسابين.");
  }
  const row = await tablesDB.createRow<ReplyRow>({
    databaseId: DATABASE_ID,
    tableId: TABLE_ID,
    rowId: ID.unique(),
    data: {
      listingId,
      ownerId: user.$id,
      ownerName: user.name || "عضو سند",
      body: cleanBody,
      createdAt: new Date().toISOString(),
    },
    permissions: [
      Permission.read(Role.any()),
      Permission.update(Role.user(user.$id)),
      Permission.delete(Role.user(user.$id)),
    ],
  });
  if(parent.ownerId)await createMemberNotification({recipientId:String(parent.ownerId),type:"question_answer",title:"إجابة جديدة على سؤالك",body:(user.name||"أحد أعضاء سند")+" أضاف إجابة: "+cleanBody.slice(0,100),targetType:"listing",targetId:listingId});
  return toReply(row);
}
