export const VIEW_WINDOW_MS = 30 * 60 * 1000;

const ALLOWED_VIEW_SOURCES = new Set([
  "home_feed",
  "community_feed",
  "profile",
  "listing_detail",
  "search",
  "other",
]);

export function isValidContentViewInput(targetId: string, ownerId: string): boolean {
  return Boolean(targetId && ownerId);
}

export function isOwnerContentView(viewerId: string, ownerId: string): boolean {
  return Boolean(viewerId && ownerId && viewerId === ownerId);
}

export function contentViewBucket(now: number): number {
  return Math.floor(now / VIEW_WINDOW_MS);
}

export function normalizeContentViewSource(source?: string): string {
  return source && ALLOWED_VIEW_SOURCES.has(source) ? source : "other";
}

async function digestId(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

export async function buildContentViewIds(
  targetType: "social_post" | "listing",
  targetId: string,
  userId: string,
  now: number,
): Promise<{ viewerKey: string; rowId: string }> {
  const identity = targetType + ":" + targetId + ":" + userId;
  const viewerKey = await digestId(identity);
  const rowId = await digestId(identity + ":" + contentViewBucket(now));
  return { viewerKey, rowId };
}
