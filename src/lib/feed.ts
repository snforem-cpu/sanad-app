"use client";
import { ID, Permission, Query, Role, TablesDB } from "appwrite";
import type { Models } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { getMemberProfile } from "@/lib/social";
import { rankSocialFeed, rankListingFeed, rankCommunityFeed } from "@/lib/feed-ranking";
import { buildFeedContext } from "@/lib/feed-context";
import type { FeedContext } from "@/lib/feed-ranking";

const db = new TablesDB(appwriteClient);
const DATABASE_ID = "sanad";
const EVENTS = "feed_events";
const recorded = new Set<string>();

type FeedEvent = Models.Row & {
  userId: string; eventType: string; targetType: string; targetId: string;
  ownerId: string; city: string; topics: string; createdAt: string;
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
    return buildFeedContext({
      userId: user.$id,
      city: profile?.city || "",
      interests: profile?.interests || "",
      followingRows: follows.rows,
      eventRows: events.rows,
      questionFollowRows: questionFollows.rows,
    });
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

export { rankSocialFeed, rankListingFeed, rankCommunityFeed };
export type { FeedContext, CommunityFeedEntry, SocialEngagement } from "@/lib/feed-ranking";
