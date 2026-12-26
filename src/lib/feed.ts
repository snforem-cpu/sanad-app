"use client";
import { ID, Permission, Query, Role, TablesDB } from "appwrite";
import type { Models } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { getMemberProfile, type SocialPost } from "@/lib/social";
import { kernelList } from "@/lib/sanad-kernel-client";
import type { Listing } from "@/lib/matching";

const db = new TablesDB(appwriteClient);
const DATABASE_ID = "sanad";
const EVENTS = "feed_events";
const recorded = new Set<string>();

type FeedEvent = Models.Row & {
  userId: string; eventType: string; targetType: string; targetId: string;
  ownerId: string; city: string; topics: string; createdAt: string;
};
export type FeedContext = {
  userId: string; city: string; interests: string[];
  following: Set<string>; followedListings: Set<string>; engagedListings: Set<string>;
  topicWeights: Map<string, number>; behaviorTopicWeights: Map<string, number>;
  seenPostIds: Set<string>; ownerImpressions: Map<string, number>;
};

const normalize = (value: string) => value.trim().toLocaleLowerCase("ar").replace(/[ًٌٍَُِّْـ]/g, "");
const splitTopics = (value: string) => value.split(/[،,;|\n\s]+/).map(x => normalize(x)).filter(x => x.length > 1);
function textTopics(value: string) {
  return splitTopics(value).filter(topic => topic.length >= 2);
}

async function deterministicEventId(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

export async function loadFeedContext(): Promise<FeedContext | null> {
  try {
    const user = await appwriteAccount.get();
    const [profile, follows, events, questionFollows] = await Promise.all([
      getMemberProfile(user.$id),
      db.listRows<Models.Row & { ownerId: string; followerId: string }>({
        databaseId: DATABASE_ID, tableId: "social_follows",
        queries: [Query.equal("followerId", [user.$id]), Query.limit(500)],
      }),
      db.listRows<FeedEvent>({
        databaseId: DATABASE_ID, tableId: EVENTS,
        queries: [Query.equal("userId", [user.$id]), Query.orderDesc("createdAt"), Query.limit(200)],
      }).catch(() => ({ rows: [] as FeedEvent[] })),
      kernelList<Models.Row & { targetId:string; userId:string; reactionType:string; targetType:string }>("reactions"),
    ]);
    const topicWeights = new Map<string, number>();
    for (const topic of splitTopics(profile?.interests || "")) topicWeights.set(topic, 4);
    const behaviorTopicWeights = new Map<string, number>();
    for (const event of events.rows) {
      const base = event.eventType === "comment" ? 4 : event.eventType === "like" || event.eventType === "follow" ? 3 : event.eventType === "share" ? 2 : 1;
      for (const topic of splitTopics(event.topics || "")) {
        topicWeights.set(topic, Math.min(12, (topicWeights.get(topic) || 0) + base));
      }
      const observedTopics = (event.topics || "").toLocaleLowerCase("ar")
        .match(/[\p{L}\p{N}]+/gu)?.map(normalize).filter(topic => topic.length > 2) || [];
      for (const topic of observedTopics) {
        behaviorTopicWeights.set(topic, Math.min(12, (behaviorTopicWeights.get(topic) || 0) + base));
      }
    }
    return {
      userId: user.$id, city: normalize(profile?.city || ""),
      interests: splitTopics(profile?.interests || ""),
      following: new Set(follows.rows.map(row => row.ownerId)),
      followedListings: new Set(questionFollows.filter(row=>row.userId===user.$id&&row.targetType==="listing"&&row.reactionType==="question_follow").map(row=>row.targetId)),
      engagedListings: new Set(events.rows.filter(event => event.targetType === "listing" && ["open", "impression", "like", "follow"].includes(event.eventType)).map(event => event.targetId)),
      topicWeights,
      behaviorTopicWeights,
      seenPostIds: new Set(events.rows.filter(event => event.targetType === "social_post" && event.eventType === "impression").map(event => event.targetId)),
      ownerImpressions: events.rows.filter(event => event.targetType === "social_post" && event.eventType === "impression").reduce((map, event) => { if (event.ownerId) map.set(event.ownerId, (map.get(event.ownerId) || 0) + 1); return map; }, new Map<string, number>()),
    };
  } catch {
    return null;
  }
}

export async function recordFeedEvent(input: {
  eventType: "impression" | "like" | "comment" | "share" | "follow" | "open";
  targetType: "listing" | "social_post" | "reply";
  targetId: string; ownerId?: string; city?: string; topics?: string[];
}) {
  try {
    const user = await appwriteAccount.get();
    if (input.ownerId === user.$id && input.eventType === "impression") return;
    const key = [user.$id, input.eventType, input.targetType, input.targetId].join(":");
    if (recorded.has(key)) return;
    recorded.add(key);
    if (recorded.size > 500) recorded.clear();

    // Impressions are deduplicated across tabs, reloads and devices for one member/content/day.
    // Meaningful actions (like, comment, share, follow, open) retain unique event rows.
    const now = Date.now();
    const rowId = input.eventType === "impression" && typeof crypto !== "undefined" && crypto.subtle
      ? ID.custom(await deterministicEventId(key + ":" + Math.floor(now / 86_400_000)))
      : ID.unique();

    await db.createRow<FeedEvent>({
      databaseId: DATABASE_ID, tableId: EVENTS, rowId,
      data: {
        userId: user.$id, eventType: input.eventType, targetType: input.targetType,
        targetId: input.targetId, ownerId: input.ownerId || "", city: input.city || "",
        topics: (input.topics || []).slice(0, 12).join("|"),
        createdAt: new Date(now).toISOString(),
      },
      permissions: [
        Permission.read(Role.user(user.$id)), Permission.update(Role.user(user.$id)),
        Permission.delete(Role.user(user.$id)),
      ],
    });
  } catch {
    // Feed personalization is optional; never block reading or interacting with content.
  }
}

function topicScore(context: FeedContext, topics: string[]) {
  let score = 0;
  const normalized = topics.map(normalize).filter(Boolean);
  for (const [interest, weight] of context.topicWeights) {
    if (normalized.some(topic => topic === interest || topic.includes(interest) || interest.includes(topic))) {
      score += Math.min(14, weight * 1.5);
    }
  }
  return Math.min(28, score);
}
function recencyScore(createdAt: string) {
  const time = Date.parse(createdAt);
  if (!Number.isFinite(time)) return 0;
  const hours = Math.max(0, (Date.now() - time) / 3_600_000);
  return hours < 6 ? 20 : hours < 24 ? 16 : hours < 72 ? 11 : hours < 168 ? 6 : hours < 336 ? 2 : 0;
}
type SocialEngagement = { likes?: number; comments?: number; shares?: number; activityAt?: string };
function engagementScore(stats?: SocialEngagement) {
  if (!stats) return 0;
  const likes = Math.max(0, stats.likes || 0);
  const comments = Math.max(0, stats.comments || 0);
  const shares = Math.max(0, stats.shares || 0);
  const volume = Math.log1p(likes) * 2.2 + Math.log1p(comments) * 4.2 + Math.log1p(shares) * 3.2;
  const activityTime = Date.parse(stats.activityAt || "");
  const hours = Number.isFinite(activityTime) ? Math.max(0, (Date.now() - activityTime) / 3_600_000) : Infinity;
  const momentum = hours < 6 ? 12 : hours < 24 ? 8 : hours < 72 ? 4 : 0;
  return Math.min(25, volume) + momentum;
}
function stableExploreTie(userId: string, postId: string) {
  const value = userId + ":" + postId + ":" + new Date().toISOString().slice(0, 10);
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0) % 6;
}
function diversify<T>(items: T[], owner: (item: T) => string, score: (item: T) => number) {
  const remaining = [...items];
  const result: T[] = [];
  const recentOwners: string[] = [];
  while (remaining.length) {
    let bestIndex = -1, bestScore = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const key = owner(remaining[i]) || "unknown";
      const recentCount = recentOwners.slice(-5).filter(value => value === key).length;
      const value = score(remaining[i]) - recentCount * 22;
      if (recentCount < 2 && value > bestScore) { bestScore = value; bestIndex = i; }
    }
    if (bestIndex < 0) {
      for (let i = 0; i < remaining.length; i++) {
        const key = owner(remaining[i]) || "unknown";
        const value = score(remaining[i]) - recentOwners.slice(-5).filter(x => x === key).length * 22;
        if (value > bestScore) { bestScore = value; bestIndex = i; }
      }
    }
    const [picked] = remaining.splice(bestIndex, 1);
    result.push(picked);
    recentOwners.push(owner(picked) || "unknown");
  }
  return result;
}

export function rankSocialFeed(posts: SocialPost[], context: FeedContext | null, engagement: Record<string, SocialEngagement> = {}) {
  if (!context) return diversify(posts, post => post.ownerId, post => recencyScore(post.createdAt) + engagementScore(engagement[post.$id]));
  const scores = new Map<string, number>();
  for (const post of posts) {
    const content = [post.body || "", post.sharedOriginal?.body || ""].join(" ");
    const topics = textTopics(content);
    let score = recencyScore(post.createdAt) + topicScore(context, topics) + engagementScore(engagement[post.$id]);
    // Following is a meaningful preference, never a gate or an overwhelming ranking advantage.
    if (context.following.has(post.ownerId)) score += 22;
    if (post.sharedOriginal && context.following.has(post.sharedOriginal.ownerId)) score += 14;
    // Public posts are global: a creator's city must never raise or suppress their reach.
    // Reserve explicit exploration value for posts and creators this member has not seen.
    if (!context.seenPostIds.has(post.$id)) score += 17;
    const creatorViews = context.ownerImpressions.get(post.ownerId) || 0;
    if (creatorViews === 0) score += 12;
    else score -= Math.min(8, creatorViews * 1.5);
    score += stableExploreTie(context.userId, post.$id);
    if (post.ownerId === context.userId) score -= 8;
    scores.set(post.$id, score);
  }
  return diversify(posts, post => post.ownerId, post => scores.get(post.$id) || 0);
}

export function rankListingFeed(items: Listing[], context: FeedContext | null) {
  if (!context) return [...items].sort((a, b) => {
    const statusPriority = (b.status === "completed" ? 0 : 1) - (a.status === "completed" ? 0 : 1);
    return statusPriority || Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
  const scores = new Map<string, number>();
  for (const item of items) {
    const topics = textTopics([item.title, item.description, item.category, ...(item.skills || [])].join(" "));
    let score = recencyScore(item.createdAt) + topicScore(context, topics);
    // Keep active requests and offers ahead of completed listings.
    if ((item.postType ?? item.kind) !== "question") score += item.status === "completed" ? -90 : 90;
    if (item.ownerId && context.following.has(item.ownerId)) score += 48;
    if (context.followedListings.has(item.id)) score += 60;
    if ((item.postType ?? item.kind) !== "question" && context.city && item.city && normalize(item.city) === context.city) score += 24;
    if (item.remote) score += 5;
    if (item.ownerId === context.userId) score -= 12;
    scores.set(item.id, score);
  }
  return diversify(items, item => item.ownerId || item.id, item => scores.get(item.id) || 0);
}

export type CommunityFeedEntry =
  | { type: "post"; id: string; ownerId: string; createdAt: string; post: SocialPost }
  | { type: "question"; id: string; ownerId: string; createdAt: string; question: Listing };

export function rankCommunityFeed(posts: SocialPost[], questions: Listing[], context: FeedContext | null, engagement: Record<string, SocialEngagement> = {}): CommunityFeedEntry[] {
  const entries: CommunityFeedEntry[] = [
    ...posts.map(post => ({ type: "post" as const, id: post.$id, ownerId: post.ownerId, createdAt: post.createdAt, post })),
    ...questions.map(question => ({ type: "question" as const, id: question.id, ownerId: question.ownerId || question.id, createdAt: question.createdAt, question })),
  ];
  const scores = new Map<string, number>();
  for (const entry of entries) {
    if (entry.type === "post") {
      const post = entry.post;
      const topics = textTopics([post.body || "", post.sharedOriginal?.body || ""].join(" "));
      let score = recencyScore(post.createdAt) + engagementScore(engagement[post.$id]);
      if (context) {
        score += topicScore(context, topics);
        if (context.following.has(post.ownerId)) score += 22;
        if (post.sharedOriginal && context.following.has(post.sharedOriginal.ownerId)) score += 14;
        if (!context.seenPostIds.has(post.$id)) score += 17;
        const creatorViews = context.ownerImpressions.get(post.ownerId) || 0;
        score += creatorViews === 0 ? 12 : -Math.min(8, creatorViews * 1.5);
        score += stableExploreTie(context.userId, post.$id);
        if (post.ownerId === context.userId) score -= 8;
      }
      scores.set(entry.id, score);
    } else {
      const item = entry.question;
      const topics = textTopics([item.title, item.description, item.category, ...(item.skills || [])].join(" "));
      let score = recencyScore(item.createdAt);
      if (context) {
        score += topicScore(context, topics);
        if (context.following.has(entry.ownerId)) score += 48;
        if (context.followedListings.has(item.id)) score += 60;
        if (entry.ownerId === context.userId) score -= 12;
      }
      scores.set(entry.id, score);
    }
  }
  return diversify(entries, entry => entry.ownerId, entry => scores.get(entry.id) || 0);
}
