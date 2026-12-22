export type FeedContext = {
  userId: string; city: string; interests: string[];
  following: Set<string>; followedListings: Set<string>; topicWeights: Map<string, number>;
  seenPostIds: Set<string>; ownerImpressions: Map<string, number>;
};
export type SocialEngagement = { likes?: number; comments?: number; shares?: number; activityAt?: string };
export type FeedSocialPost = {
  $id: string; ownerId: string; createdAt: string; body?: string;
  sharedOriginal?: { ownerId: string; body?: string } | null;
};
export type FeedListing = {
  id: string; ownerId?: string; kind: string; postType?: string; title: string;
  description: string; category: string; skills?: string[]; city: string;
  remote: boolean; createdAt: string; status?: string;
};
export type CommunityFeedEntry<TPost extends FeedSocialPost = FeedSocialPost, TListing extends FeedListing = FeedListing> =
  | { type: "post"; id: string; ownerId: string; createdAt: string; post: TPost }
  | { type: "question"; id: string; ownerId: string; createdAt: string; question: TListing };

export const normalize = (value: string) => value.trim().toLocaleLowerCase("ar").replace(/[ًٌٍَُِّْـ]/g, "");
export const splitTopics = (value: string) => value.split(/[،,;|\n\s]+/).map(x => normalize(x)).filter(x => x.length > 1);
function textTopics(value: string) {
  return splitTopics(value).filter(topic => topic.length >= 2);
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

export function rankSocialFeed<TPost extends FeedSocialPost>(posts: TPost[], context: FeedContext | null, engagement: Record<string, SocialEngagement> = {}): TPost[] {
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

export function rankListingFeed<TListing extends FeedListing>(items: TListing[], context: FeedContext | null): TListing[] {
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

export function rankCommunityFeed<TPost extends FeedSocialPost, TListing extends FeedListing>(posts: TPost[], questions: TListing[], context: FeedContext | null, engagement: Record<string, SocialEngagement> = {}): CommunityFeedEntry<TPost, TListing>[] {
  const entries: CommunityFeedEntry<TPost, TListing>[] = [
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
