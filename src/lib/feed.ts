"use client";
import { ID, Permission, Query, Role, TablesDB } from "appwrite";
import type { Models } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { getMemberProfile, type SocialPost } from "@/lib/social";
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
  following: Set<string>; followedListings: Set<string>; topicWeights: Map<string, number>;
  seenPostIds: Set<string>; ownerImpressions: Map<string, number>;
};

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
      db.listRows<Models.Row & { listingId: string; userId: string }>({
        databaseId: DATABASE_ID, tableId: "question_followers",
        queries: [Query.equal("userId", [user.$id]), Query.limit(500)],
      }),
    ]);
    const topicWeights = new Map<string, number>();
    for (const topic of splitTopics(profile?.interests || "")) topicWeights.set(topic, 4);
    for (const event of events.rows) {
      const base = event.eventType === "comment" ? 4 : event.eventType === "like" || event.eventType === "follow" ? 3 : event.eventType === "share" ? 2 : 1;
      for (const topic of splitTopics(event.topics || "")) {
        topicWeights.set(topic, Math.min(12, (topicWeights.get(topic) || 0) + base));
      }
    }
    return {
      userId: user.$id, city: normalize(profile?.city || ""),
      interests: splitTopics(profile?.interests || ""),
      following: new Set(follows.rows.map(row => row.ownerId)),
      followedListings: new Set(questionFollows.rows.map(row => row.listingId)),
      topicWeights,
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
    await db.createRow<FeedEvent>({
      databaseId: DATABASE_ID, tableId: EVENTS, rowId: ID.unique(),
      data: {
        userId: user.$id, eventType: input.eventType, targetType: input.targetType,
        targetId: input.targetId, ownerId: input.ownerId || "", city: input.city || "",
        topics: (input.topics || []).slice(0, 12).join("|"),
        createdAt: new Date().toISOString(),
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

export { rankSocialFeed, rankListingFeed, rankCommunityFeed } from "@/lib/feed-ranking";
export type { FeedContext, CommunityFeedEntry, SocialEngagement } from "@/lib/feed-ranking";
