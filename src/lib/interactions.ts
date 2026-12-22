import type { Models } from "appwrite";
import { ID, Permission, Query, Role, TablesDB } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { createMemberNotification } from "@/lib/community";
import { assertCanInteractWithMember } from "@/lib/social-interaction-rules";

const db = new TablesDB(appwriteClient);
const DATABASE_ID = "sanad";
const INTERACTIONS = "interactions";
const FOLLOWERS = "question_followers";
async function blockedBetween(firstId:string,secondId:string){
  const [a,b]=await Promise.all([
    db.listRows({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[firstId]),Query.equal("blockedId",[secondId]),Query.limit(1)]}),
    db.listRows({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[secondId]),Query.equal("blockedId",[firstId]),Query.limit(1)]}),
  ]);
  return a.rows.length>0||b.rows.length>0;
}

export type InteractionTarget = "listing" | "reply";
export type ReactionType = "like" | "endorse";
export type InteractionSummary = {
  likeCount: number;
  endorseCount: number;
  liked: boolean;
  endorsed: boolean;
};
export type FollowSummary = { followerCount: number; following: boolean };

type InteractionRow = Models.Row & {
  $id: string; targetType: InteractionTarget; targetId: string;
  userId: string; reactionType: ReactionType;
};
type FollowerRow = Models.Row & {
  $id: string; listingId: string; userId: string;
};

export async function getInteractionSummaries(
  targetType: InteractionTarget,
  targetIds: string[],
): Promise<Record<string, InteractionSummary>> {
  const summaries: Record<string, InteractionSummary> = {};
  for (const id of targetIds) summaries[id] = { likeCount: 0, endorseCount: 0, liked: false, endorsed: false };
  if (!targetIds.length) return summaries;

  let currentUserId = "";
  try { currentUserId = (await appwriteAccount.get()).$id; } catch { /* public visitors can see totals */ }

  const result = await db.listRows<InteractionRow>({
    databaseId: DATABASE_ID, tableId: INTERACTIONS,
    queries: [Query.equal("targetType", [targetType]), Query.equal("targetId", targetIds), Query.limit(500)],
  });
  for (const row of result.rows) {
    const summary = summaries[row.targetId];
    if (!summary) continue;
    if (row.reactionType === "like") {
      summary.likeCount += 1;
      if (row.userId === currentUserId) summary.liked = true;
    } else if (row.reactionType === "endorse") {
      summary.endorseCount += 1;
      if (row.userId === currentUserId) summary.endorsed = true;
    }
  }
  return summaries;
}

export async function toggleReaction(
  targetType: InteractionTarget, targetId: string, reactionType: ReactionType,
): Promise<void> {
  const user = await appwriteAccount.get();
  const parent = targetType==="listing" ? await db.getRow({databaseId:DATABASE_ID,tableId:"listings",rowId:targetId}) : await db.getRow({databaseId:DATABASE_ID,tableId:"replies",rowId:targetId});
  const ownerId=String(parent.ownerId||"");
  const isBlocked=ownerId&&ownerId!==user.$id?await blockedBetween(user.$id,ownerId):false;assertCanInteractWithMember(user.$id,ownerId,isBlocked,"لا يمكنك التفاعل بسبب الحظر بين الحسابين.");
  const existing = await db.listRows<InteractionRow>({
    databaseId: DATABASE_ID, tableId: INTERACTIONS,
    queries: [
      Query.equal("targetType", [targetType]), Query.equal("targetId", [targetId]),
      Query.equal("userId", [user.$id]), Query.equal("reactionType", [reactionType]),
      Query.limit(1),
    ],
  });
  if (existing.rows[0]) {
    await db.deleteRow({ databaseId: DATABASE_ID, tableId: INTERACTIONS, rowId: existing.rows[0].$id });
    return;
  }
  await db.createRow<InteractionRow>({
    databaseId: DATABASE_ID, tableId: INTERACTIONS, rowId: ID.unique(),
    data: { targetType, targetId, userId: user.$id, reactionType },
    permissions: [
      Permission.read(Role.any()), Permission.update(Role.user(user.$id)),
      Permission.delete(Role.user(user.$id)),
    ],
  });
  if(reactionType==="like"&&ownerId)await createMemberNotification({recipientId:ownerId,type:targetType==="listing"?"listing_like":"reply_like",title:"إعجاب جديد",body:(user.name||"أحد أعضاء سند")+" أعجب بـ"+(targetType==="listing"?"سؤالك أو منشورك.":"ردك."),targetType:"listing",targetId:targetType==="listing"?targetId:String(parent.listingId||targetId)});
}

export async function getFollowSummaries(listingIds: string[]): Promise<Record<string, FollowSummary>> {
  const summaries: Record<string, FollowSummary> = {};
  for (const id of listingIds) summaries[id] = { followerCount: 0, following: false };
  if (!listingIds.length) return summaries;
  let currentUserId = "";
  try { currentUserId = (await appwriteAccount.get()).$id; } catch { /* signed-out visitor */ }
  const result = await db.listRows<FollowerRow>({
    databaseId: DATABASE_ID, tableId: FOLLOWERS,
    queries: [Query.equal("listingId", listingIds), Query.limit(500)],
  });
  for (const row of result.rows) {
    const summary = summaries[row.listingId];
    if (!summary) continue;
    summary.followerCount += 1;
    if (row.userId === currentUserId) summary.following = true;
  }
  return summaries;
}

export async function toggleQuestionFollow(listingId: string): Promise<void> {
  const user = await appwriteAccount.get();
  const listing=await db.getRow({databaseId:DATABASE_ID,tableId:"listings",rowId:listingId});
  const ownerId=String(listing.ownerId||"");
  const isBlocked=ownerId&&ownerId!==user.$id?await blockedBetween(user.$id,ownerId):false;assertCanInteractWithMember(user.$id,ownerId,isBlocked,"لا يمكنك متابعة هذا السؤال بسبب الحظر.");
  const existing = await db.listRows<FollowerRow>({
    databaseId: DATABASE_ID, tableId: FOLLOWERS,
    queries: [Query.equal("listingId", [listingId]), Query.equal("userId", [user.$id]), Query.limit(1)],
  });
  if (existing.rows[0]) {
    await db.deleteRow({ databaseId: DATABASE_ID, tableId: FOLLOWERS, rowId: existing.rows[0].$id });
    return;
  }
  await db.createRow<FollowerRow>({
    databaseId: DATABASE_ID, tableId: FOLLOWERS, rowId: ID.unique(),
    data: { listingId, userId: user.$id },
    permissions: [
      Permission.read(Role.any()), Permission.update(Role.user(user.$id)),
      Permission.delete(Role.user(user.$id)),
    ],
  });
  if(ownerId)await createMemberNotification({recipientId:ownerId,type:"question_follow",title:"عضو جديد يتابع سؤالك",body:(user.name||"أحد أعضاء سند")+" بدأ بمتابعة سؤالك.",targetType:"listing",targetId:listingId});
}
