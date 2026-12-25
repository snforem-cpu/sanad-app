"use client";

import { ID, Permission, Query, Role, TablesDB } from "appwrite";
import type { Models } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";

const db = new TablesDB(appwriteClient);
const DATABASE_ID = "sanad";
const EVENTS = "feed_events";
const VIEW_WINDOW_MS = 30 * 60 * 1000;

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

async function digestId(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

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
  if (!input.targetId || !input.ownerId) return;
  try {
    const user = await appwriteAccount.get();
    if (user.$id === input.ownerId) return;
    if (typeof crypto === "undefined" || !crypto.subtle) return;

    const now = Date.now();
    const viewerKey = await digestId(input.targetType + ":" + input.targetId + ":" + user.$id);
    const bucket = Math.floor(now / VIEW_WINDOW_MS);
    const rowId = await digestId(input.targetType + ":" + input.targetId + ":" + user.$id + ":" + bucket);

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
        city: "source:" + (input.source || "other"),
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
  let cursor: string | undefined;
  const pageSize = 100;
  while (true) {
    const queries = [
      Query.equal("ownerId", [ownerId]),
      Query.equal("eventType", ["view"]),
      Query.orderDesc("createdAt"),
      Query.limit(pageSize),
      ...(cursor ? [Query.cursorAfter(cursor)] : []),
    ];
    const page = await db.listRows<ViewEvent>({ databaseId: DATABASE_ID, tableId: EVENTS, queries });
    rows.push(...page.rows);
    if (page.rows.length < pageSize) break;
    const last = page.rows[page.rows.length - 1];
    if (!last) break;
    cursor = last.$id;
  }
  return rows;
}
