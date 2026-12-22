import { normalize, splitTopics, type FeedContext } from "./feed-ranking.ts";

type FollowRow = { ownerId: string };
type QuestionFollowRow = { listingId: string };
type ContextEvent = {
  eventType: string;
  targetType: string;
  targetId: string;
  ownerId?: string;
  topics?: string;
};

export function buildFeedContext(input: {
  userId: string;
  city: string;
  interests: string;
  followingRows: FollowRow[];
  eventRows: ContextEvent[];
  questionFollowRows: QuestionFollowRow[];
}): FeedContext {
  const interests = splitTopics(input.interests || "");
  const topicWeights = new Map<string, number>();
  for (const topic of interests) topicWeights.set(topic, 4);
  for (const event of input.eventRows) {
    const base = event.eventType === "comment"
      ? 4
      : event.eventType === "like" || event.eventType === "follow"
        ? 3
        : event.eventType === "share" ? 2 : 1;
    for (const topic of splitTopics(event.topics || "")) {
      topicWeights.set(topic, Math.min(12, (topicWeights.get(topic) || 0) + base));
    }
  }
  const impressions = input.eventRows.filter(
    event => event.targetType === "social_post" && event.eventType === "impression",
  );
  return {
    userId: input.userId,
    city: normalize(input.city || ""),
    interests,
    following: new Set(input.followingRows.map(row => row.ownerId)),
    followedListings: new Set(input.questionFollowRows.map(row => row.listingId)),
    topicWeights,
    seenPostIds: new Set(impressions.map(event => event.targetId)),
    ownerImpressions: impressions.reduce((map, event) => {
      if (event.ownerId) map.set(event.ownerId, (map.get(event.ownerId) || 0) + 1);
      return map;
    }, new Map<string, number>()),
  };
}
