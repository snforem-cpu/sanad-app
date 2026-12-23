import { sanadApi } from "@/lib/sanad-runtime";

export type InteractionTarget = "listing" | "reply";
export type ReactionType = "like" | "endorse";
export type InteractionSummary = {
  likeCount: number;
  endorseCount: number;
  liked: boolean;
  endorsed: boolean;
};
export type FollowSummary = { followerCount: number; following: boolean };

export async function getInteractionSummaries(
  targetType: InteractionTarget,
  targetIds: string[],
): Promise<Record<string, InteractionSummary>> {
  const summaries: Record<string, InteractionSummary> = {};
  for (const id of targetIds) summaries[id] = { likeCount: 0, endorseCount: 0, liked: false, endorsed: false };
  if (!targetIds.length) return summaries;
  const result = await sanadApi.getInteractionSummaries(targetType, targetIds) as {
    summaries?: Record<string, InteractionSummary>;
  };
  return { ...summaries, ...(result.summaries || {}) };
}

export async function toggleReaction(
  targetType: InteractionTarget,
  targetId: string,
  reactionType: ReactionType,
): Promise<void> {
  await sanadApi.toggleInteraction(targetType, targetId, reactionType);
}

export async function getFollowSummaries(listingIds: string[]): Promise<Record<string, FollowSummary>> {
  const summaries: Record<string, FollowSummary> = {};
  for (const id of listingIds) summaries[id] = { followerCount: 0, following: false };
  if (!listingIds.length) return summaries;
  const result = await sanadApi.getQuestionFollowSummaries(listingIds) as {
    summaries?: Record<string, FollowSummary>;
  };
  return { ...summaries, ...(result.summaries || {}) };
}

export async function toggleQuestionFollow(listingId: string): Promise<void> {
  await sanadApi.toggleQuestionFollow(listingId);
}
