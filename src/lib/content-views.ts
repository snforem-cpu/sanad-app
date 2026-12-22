"use client";

import { ID, Permission, Query, Role, TablesDB } from "appwrite";
import type { Models } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { isValidContentViewInput, isOwnerContentView, buildContentViewIds, normalizeContentViewSource } from "@/lib/content-view-rules";

const db = new TablesDB(appwriteClient);
const DATABASE_ID = "sanad";
const EVENTS = "feed_events";

type ViewEvent = Models.Row & { [key: string]: unknown;
  userId: string;
  eventType: string;
  targetType: string;
  targetId: string;
  ownerId: string;
  city: string;
  topics: string;
  createdAt: string;
};

/**
 * Records one authenticated member view per content item per 30-minute window.
 * The viewer identifier stored in feed_events is a content-scoped pseudonym,
 * not the Appwrite account ID. Only the content owner can read the event.
 */
export async function recordContentView(input: {
  targetType: "social_post" | "listing";
  targetId: string;
  ownerId: string;
  source?: "home_feed" | "community_feed" | "profile" | "listing_detail" | "search" | "other";
}): Promise<void> {
  if (!isValidContentViewInput(input.targetId,input.ownerId)) return;
  try {
    const user = await appwriteAccount.get();
    if (isOwnerContentView(user.$id,input.ownerId)) return;
    if (typeof crypto === "undefined" || !crypto.subtle) return;

    const now = Date.now();
    const { viewerKey, rowId } = await buildContentViewIds(input.targetType,input.targetId,user.$id,now);

    await db.createRow<ViewEvent>({
      databaseId: DATABASE_ID,
      tableId: EVENTS,
      rowId: ID.custom(rowId),
      data: {
        userId: viewerKey,
        eventType: "view",
        targetType: input.targetType,
        targetId: input.targetId,
        ownerId: input.ownerId,
        city: "source:" + normalizeContentViewSource(input.source),
        topics: "",
        createdAt: new Date(now).toISOString(),
      },
      permissions: [Permission.read(Role.user(input.ownerId)), Permission.read(Role.user(user.$id))],
    });
  } catch {
    // A duplicate deterministic row ID means this member already viewed
    // this content during the current window. Analytics must never block UI.
  }
}

export async function listOwnedContentViews(ownerId: string): Promise<ViewEvent[]> {
  const rows: ViewEvent[] = [];
  let offset = 0;
  while (true) {
    const page = await db.listRows<ViewEvent>({
      databaseId: DATABASE_ID,
      tableId: EVENTS,
      queries: [Query.limit(100), Query.offset(offset)],
    });
    rows.push(...page.rows.filter(row => row.eventType === "view" && row.ownerId === ownerId));
    if (page.rows.length < 100) break;
    offset += page.rows.length;
  }
  return rows;
}
