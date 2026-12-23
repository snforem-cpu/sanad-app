"use client";
import { sanadApi } from "@/lib/sanad-runtime";
import { rankSocialFeed, rankListingFeed, rankCommunityFeed } from "@/lib/feed-ranking";
import { buildFeedContext } from "@/lib/feed-context";
import type { FeedContext } from "@/lib/feed-ranking";

const recorded = new Set<string>();

export async function loadFeedContext(): Promise<FeedContext | null> {
  try {
    const result = await sanadApi.getFeedContext() as {
      userId: string;
      profile?: { city?: string; interests?: string };
      follows?: Array<{ ownerId: string; followerId: string }>;
      events?: Array<{ userId: string; eventType: string; targetType: string; targetId: string; ownerId: string; city: string; topics: string; createdAt: string }>;
      questionFollows?: Array<{ listingId: string; userId: string }>;
    };
    if (!result.userId) return null;
    return buildFeedContext({
      userId: result.userId,
      city: result.profile?.city || "",
      interests: result.profile?.interests || "",
      followingRows: result.follows || [],
      eventRows: result.events || [],
      questionFollowRows: result.questionFollows || [],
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
    const session = await sanadApi.session() as { identity?: { $id?: string } };
    const userId = session.identity?.$id;
    if (!userId || (input.ownerId === userId && input.eventType === "impression")) return;
    const key = [userId, input.eventType, input.targetType, input.targetId].join(":");
    if (recorded.has(key)) return;
    recorded.add(key);
    if (recorded.size > 500) recorded.clear();
    await sanadApi.recordFeedEvent({
      eventType: input.eventType,
      targetType: input.targetType,
      targetId: input.targetId,
      ownerId: input.ownerId,
      city: input.city,
      topics: input.topics,
    });
  } catch {
    // Feed personalization is optional; never block reading or interacting with content.
  }
}

export { rankSocialFeed, rankListingFeed, rankCommunityFeed };
export type { FeedContext, CommunityFeedEntry, SocialEngagement } from "@/lib/feed-ranking";
