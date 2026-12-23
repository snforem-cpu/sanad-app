"use client";
import { sanadApi } from "@/lib/sanad-runtime";
import { isValidContentViewInput } from "@/lib/content-view-rules";

export type ViewEvent = {
  userId: string; eventType: string; targetType: string; targetId: string;
  ownerId: string; city: string; topics: string; createdAt: string;
};

export async function recordContentView(input: {
  targetType: "social_post" | "listing";
  targetId: string;
  ownerId: string;
  source?: "home_feed" | "community_feed" | "profile" | "listing_detail" | "search" | "other";
}): Promise<void> {
  if (!isValidContentViewInput(input.targetId, input.ownerId)) return;
  try {
    await sanadApi.recordContentView(input);
  } catch {
    // Analytics must never block reading or interacting with content.
  }
}

export async function listOwnedContentViews(ownerId: string): Promise<ViewEvent[]> {
  const session = await sanadApi.session() as { identity?: { $id?: string } };
  if (!session.identity?.$id || session.identity.$id !== ownerId) {
    throw new Error("لا يمكنك الاطلاع على إحصاءات محتوى حساب آخر.");
  }
  const result = await sanadApi.listOwnedContentViews() as { views?: ViewEvent[] };
  return result.views || [];
}
