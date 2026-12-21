"use client";

import type { Models } from "appwrite";
import { Query, TablesDB } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { listOwnedContentViews } from "@/lib/content-views";

const db = new TablesDB(appwriteClient);
const DATABASE_ID = "sanad";
type Row = Models.Row & { [key: string]: unknown };
type EventItem = { at: string; kind: "content" | "engagement" | "views"; label: string };
export type ViewSourceInsight = { source: string; label: string; views: number; reach: number };
export type InsightContent = { id: string; title: string; type: "منشور" | "سؤال" | "طلب" | "عرض"; createdAt: string; likes: number; comments: number; shares: number; replies: number; views: number; reach: number; engagement: number };
export type MemberInsights = {
  followers: number; following: number; posts: number; questions: number; listings: number; repliesWritten: number;
  likesReceived: number; commentsReceived: number; sharesReceived: number; listingLikes: number;
  answersReceived: number; questionFollowers: number; replyLikes: number; replyEndorsements: number;
  engagementTotal: number; viewsTotal: number; reachTotal: number; postViews: number; listingViews: number; events: EventItem[]; topContent: InsightContent[]; sourceBreakdown: ViewSourceInsight[]; generatedAt: string;
};

async function listAll(tableId: string, baseQueries: string[] = []): Promise<Row[]> {
  const rows: Row[] = [];
  let offset = 0;
  while (true) {
    const page = await db.listRows<Row>({ databaseId: DATABASE_ID, tableId, queries: [...baseQueries, Query.limit(100), Query.offset(offset)] });
    rows.push(...page.rows);
    if (page.rows.length < 100) break;
    offset += page.rows.length;
  }
  return rows;
}

async function listForIds(tableId: string, field: string, ids: string[], extra: string[] = []): Promise<Row[]> {
  const result: Row[] = [];
  for (let i = 0; i < ids.length; i += 80) {
    result.push(...await listAll(tableId, [...extra, Query.equal(field, ids.slice(i, i + 80))]));
  }
  return result;
}

async function countRows(tableId: string, queries: string[]): Promise<number> {
  const result = await db.listRows<Row>({ databaseId: DATABASE_ID, tableId, queries: [...queries, Query.limit(1)] });
  return result.total;
}

function eventDate(row: Row): string {
  return String(row.createdAt || row.$createdAt || "");
}

function addEvents(events: EventItem[], rows: Row[], label: string, kind: EventItem["kind"]) {
  for (const row of rows) {
    const at = eventDate(row);
    if (at && Number.isFinite(Date.parse(at))) events.push({ at, kind, label });
  }
}

export async function getMemberInsights(): Promise<MemberInsights> {
  const user = await appwriteAccount.get();
  const uid = user.$id;
  const [posts, listings, writtenReplies, followers, following, viewRows] = await Promise.all([
    listAll("social_posts", [Query.equal("ownerId", [uid]), Query.orderDesc("$createdAt")]),
    listAll("listings", [Query.equal("ownerId", [uid]), Query.orderDesc("$createdAt")]),
    listAll("replies", [Query.equal("ownerId", [uid]), Query.orderDesc("$createdAt")]),
    countRows("social_follows", [Query.equal("ownerId", [uid])]),
    countRows("social_follows", [Query.equal("followerId", [uid])]),
    listOwnedContentViews(uid).catch(() => []),
  ]);

  const questions = listings.filter(x => x.postType === "question" || (!x.postType && x.kind === "question"));
  const requestsOffers = listings.filter(x => (x.postType || x.kind) !== "question");
  const postIds = posts.map(x => x.$id);
  const listingIds = questions.map(x => x.$id);
  const writtenReplyIds = writtenReplies.map(x => x.$id);

  const [postReactions, postComments, shares, listingInteractions, questionAnswers, questionFollows, replyInteractions] = await Promise.all([
    listForIds("social_reactions", "postId", postIds),
    listForIds("social_comments", "postId", postIds),
    listForIds("social_posts", "sharedPostId", postIds),
    listForIds("interactions", "targetId", listingIds, [Query.equal("targetType", ["listing"])]),
    listForIds("replies", "listingId", listingIds),
    listForIds("question_followers", "listingId", listingIds),
    listForIds("interactions", "targetId", writtenReplyIds, [Query.equal("targetType", ["reply"])]),
  ]);

  const viewCounts = new Map<string, number>();
  const reachMembers = new Map<string, Set<string>>();
  for (const row of viewRows) {
    const key = String(row.targetType) + ":" + String(row.targetId);
    viewCounts.set(key, (viewCounts.get(key) || 0) + 1);
    if (!reachMembers.has(key)) reachMembers.set(key, new Set<string>());
    reachMembers.get(key)!.add(String(row.userId));
  }
  const contentViews = (type: string, id: string) => viewCounts.get(type + ":" + id) || 0;
  const contentReach = (type: string, id: string) => reachMembers.get(type + ":" + id)?.size || 0;
  const postViews = viewRows.filter(row => row.targetType === "social_post").length;
  const listingViews = viewRows.filter(row => row.targetType === "listing").length;
  const viewsTotal = postViews + listingViews;
  const reachTotal = [...reachMembers.values()].reduce((sum, members) => sum + members.size, 0);

  const sourceLabels: Record<string, string> = { home_feed: "الخلاصة الرئيسية", community_feed: "مجتمع سند", profile: "الملف الشخصي", listing_detail: "تفاصيل الطلب أو العرض", search: "البحث", other: "مصادر أخرى" };
  const sourceMap = new Map<string, { views: number; members: Set<string> }>();
  for (const row of viewRows) {
    const raw = String(row.city || "source:other");
    const source = raw.startsWith("source:") ? raw.slice(7) : "other";
    if (!sourceMap.has(source)) sourceMap.set(source, { views: 0, members: new Set<string>() });
    const item = sourceMap.get(source)!;
    item.views++;
    item.members.add(String(row.userId));
  }
  const sourceBreakdown = [...sourceMap.entries()].map(([source, value]) => ({ source, label: sourceLabels[source] || sourceLabels.other, views: value.views, reach: value.members.size })).sort((a, b) => b.views - a.views);

  const postReactionCounts = new Map<string, number>();
  const postCommentCounts = new Map<string, number>();
  const postShareCounts = new Map<string, number>();
  const answerCounts = new Map<string, number>();
  const listingLikeCounts = new Map<string, number>();
  for (const row of postReactions) postReactionCounts.set(String(row.postId), (postReactionCounts.get(String(row.postId)) || 0) + 1);
  for (const row of postComments) postCommentCounts.set(String(row.postId), (postCommentCounts.get(String(row.postId)) || 0) + 1);
  for (const row of shares) postShareCounts.set(String(row.sharedPostId), (postShareCounts.get(String(row.sharedPostId)) || 0) + 1);
  for (const row of questionAnswers) answerCounts.set(String(row.listingId), (answerCounts.get(String(row.listingId)) || 0) + 1);
  for (const row of listingInteractions) if (row.reactionType === "like") listingLikeCounts.set(String(row.targetId), (listingLikeCounts.get(String(row.targetId)) || 0) + 1);

  const likesReceived = postReactions.length;
  const commentsReceived = postComments.length;
  const sharesReceived = shares.length;
  const listingLikes = listingInteractions.filter(x => x.reactionType === "like").length;
  const replyLikes = replyInteractions.filter(x => x.reactionType === "like").length;
  const replyEndorsements = replyInteractions.filter(x => x.reactionType === "endorse").length;
  const answersReceived = questionAnswers.length;
  const questionFollowersTotal = questionFollows.length;
  const engagementTotal = likesReceived + commentsReceived + sharesReceived + listingLikes + replyLikes + replyEndorsements + questionFollowersTotal;

  const events: EventItem[] = [];
  addEvents(events, posts, "منشور جديد", "content");
  addEvents(events, listings, "مساهمة جديدة", "content");
  addEvents(events, writtenReplies, "إجابة كتبتها", "content");
  addEvents(events, postReactions, "إعجاب بمنشور", "engagement");
  addEvents(events, postComments, "تعليق على منشور", "engagement");
  addEvents(events, shares, "مشاركة منشور", "engagement");
  addEvents(events, listingInteractions, "تفاعل مع سؤال أو مساهمة", "engagement");
  addEvents(events, questionAnswers, "إجابة على سؤالك", "engagement");
  addEvents(events, questionFollows, "متابعة سؤالك", "engagement");
  addEvents(events, replyInteractions, "تفاعل مع إجابتك", "engagement");
  addEvents(events, viewRows, "مشاهدة محتوى", "views");

  const topContent: InsightContent[] = [
    ...posts.map(post => {
      const likes = postReactionCounts.get(post.$id) || 0;
      const comments = postCommentCounts.get(post.$id) || 0;
      const sharesCount = postShareCounts.get(post.$id) || 0;
      const views = contentViews("social_post", post.$id);\n      const reach = contentReach("social_post", post.$id);\n      return { id: post.$id, title: String(post.body || (post.mediaId ? "منشور بصورة أو فيديو" : "منشور")), type: "منشور" as const, createdAt: String(post.createdAt || post.$createdAt), likes, comments, shares: sharesCount, replies: 0, views, reach, engagement: likes + comments + sharesCount };
    }),
    ...listings.map(item => {
      const isQuestion = (item.postType || item.kind) === "question";
      const likes = listingLikeCounts.get(item.$id) || 0;
      const answers = answerCounts.get(item.$id) || 0;
      const views = contentViews("listing", item.$id);\n      const reach = contentReach("listing", item.$id);\n      return { id: item.$id, title: String(item.title || "مساهمة"), type: (isQuestion ? "سؤال" : item.postType === "offer" || item.kind === "offer" ? "عرض" : "طلب") as InsightContent["type"], createdAt: String(item.createdAt || item.$createdAt), likes, comments: 0, shares: 0, replies: answers, views, reach, engagement: likes + answers };
    }),
  ].sort((a, b) => b.engagement - a.engagement || Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 5);

  return {
    followers, following, posts: posts.length, questions: questions.length, listings: requestsOffers.length, repliesWritten: writtenReplies.length,
    likesReceived, commentsReceived, sharesReceived, listingLikes, answersReceived, questionFollowers: questionFollowersTotal,
    replyLikes, replyEndorsements, engagementTotal, viewsTotal, reachTotal, postViews, listingViews, events: events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    topContent, sourceBreakdown, generatedAt: new Date().toISOString(),
  };
}
