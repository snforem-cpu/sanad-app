import { sanadApi } from "@/lib/sanad-runtime";
import { normalizeReplyBody, sortRepliesChronologically } from "@/lib/reply-rules";

export type Reply = {
  id: string;
  listingId: string;
  body: string;
  createdAt: string;
  ownerId?: string;
  ownerName?: string;
};

type ApiReply = {
  $id?: string; id?: string; listingId: string; ownerId?: string;
  ownerName?: string; body: string; createdAt?: string; $createdAt?: string;
};

function toReply(row: ApiReply): Reply {
  const createdAt = row.createdAt || row.$createdAt || "";
  return {
    id: row.$id || row.id || "",
    ownerId: row.ownerId,
    ownerName: row.ownerName || "عضو سند",
    listingId: row.listingId,
    body: row.body,
    createdAt: createdAt ? new Date(createdAt).toLocaleString("ar") : "",
  };
}

export async function listReplies(listingId: string): Promise<Reply[]> {
  const result = await sanadApi.listReplies(listingId) as { replies?: ApiReply[] };
  const rows = (result.replies || []).map(row => ({ ...row, createdAt: row.createdAt || row.$createdAt || "" }));
  return sortRepliesChronologically(rows).map(toReply);
}

export async function listRepliesForListings(listingIds: string[]): Promise<Record<string, Reply[]>> {
  const grouped: Record<string, Reply[]> = {};
  for (const id of listingIds) grouped[id] = [];
  if (!listingIds.length) return grouped;
  const results = await Promise.all(listingIds.map(async id => [id, await listReplies(id)] as const));
  for (const [id, rows] of results) grouped[id] = rows;
  return grouped;
}

export async function createReply(listingId: string, body: string): Promise<Reply> {
  const cleanBody = normalizeReplyBody(body);
  const result = await sanadApi.createReply(listingId, { body: cleanBody }) as { reply?: ApiReply };
  if (!result.reply) throw new Error("لم تصل استجابة صحيحة من خدمة الإجابات.");
  return toReply(result.reply);
}
