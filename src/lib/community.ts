"use client";
import { sanadApi } from "@/lib/sanad-runtime";
import type { CollaborationStatus } from "@/lib/collaboration-rules";
export type { CollaborationStatus } from "@/lib/collaboration-rules";

export type ReportTarget = "listing" | "reply" | "post" | "comment" | "user" | "message";
export type Notice = { id: string; type: string; title: string; body: string; targetType: string; targetId: string; read: boolean; createdAt: string };

async function userId(): Promise<string> {
  const session = await sanadApi.session() as { identity?: { $id?: string } };
  if (!session.identity?.$id) throw new Error("يرجى تسجيل الدخول أولاً.");
  return session.identity.$id;
}

export async function reportContent(input: { targetType: ReportTarget; targetId: string; targetOwnerId?: string; reason: string; details?: string }) {
  const reporterId = await userId();
  if (!input.targetId || !input.reason.trim()) throw new Error("يرجى تحديد سبب البلاغ.");
  if (input.targetOwnerId === reporterId) throw new Error("لا يمكنك الإبلاغ عن محتوى حسابك.");
  const labels: Record<ReportTarget, string> = { listing: "طلب أو عرض", reply: "رد", post: "منشور", comment: "تعليق", user: "حساب", message: "رسالة" };
  const result = await sanadApi.createSupportTicket({
    category: "report",
    subject: "بلاغ عن " + labels[input.targetType],
    details: ["سبب البلاغ: " + input.reason.trim(), (input.details || "").trim()].filter(Boolean).join("\n\n"),
    targetReference: input.targetType + ":" + input.targetId,
  }) as { ticket?: unknown };
  return result.ticket;
}

export async function blockMember(blockedId: string): Promise<void> {
  const uid = await userId();
  if (!blockedId || blockedId === uid) throw new Error("لا يمكنك حظر هذا الحساب.");
  await sanadApi.blockMember(blockedId);
}
export async function unblockMember(blockedId: string): Promise<void> {
  await sanadApi.unblockMember(blockedId);
}
export async function listMyBlockedMembers(): Promise<Array<{ $id: string; blockedId: string; createdAt: string }>> {
  const result = await sanadApi.listMyBlocks() as { blocks?: Array<{ blockedId: string; createdAt: string }> };
  return (result.blocks || []).map(row => ({ $id: row.blockedId, ...row }));
}
export async function getBlockedMemberIds(): Promise<string[]> {
  return (await listMyBlockedMembers()).map(row => row.blockedId);
}

export async function startCollaboration(listingId: string) {
  const result = await sanadApi.startCollaboration(listingId) as { collaboration?: unknown };
  return result.collaboration;
}
export async function updateCollaborationStatus(collaborationId: string, status: CollaborationStatus) {
  const result = await sanadApi.updateCollaborationStatus(collaborationId, status) as { collaboration?: unknown };
  return result.collaboration;
}
export async function listMyCollaborations() {
  const result = await sanadApi.listCollaborations() as { collaborations?: Array<Record<string, unknown>> };
  return result.collaborations || [];
}
export async function submitCollaborationReview(input: { collaborationId: string; reviewedUserId: string; rating: number; comment: string }) {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) throw new Error("التقييم يجب أن يكون بين نجمة وخمس نجوم.");
  const result = await sanadApi.submitCollaborationReview(input.collaborationId, { rating: input.rating, comment: input.comment }) as { review?: unknown };
  return result.review;
}
export async function getMemberRating(memberId: string) {
  const result = await sanadApi.getMemberRating(memberId) as { rating?: { count: number; average: number } };
  return result.rating || { count: 0, average: 0 };
}

export async function createMemberNotification(input: {
  recipientId: string;
  type: "profile_follow" | "social_like" | "social_comment" | "social_share" | "listing_like" | "reply_like" | "question_follow" | "question_answer" | "message";
  title: string; body: string;
  targetType: "profile" | "social_post" | "listing" | "reply" | "conversation";
  targetId: string;
}): Promise<void> {
  try {
    const actor = await userId();
    if (!input.recipientId || input.recipientId === actor) return;
    await sanadApi.createNotification(input);
  } catch {
    // Notifications are supplementary; the authoritative action remains successful.
  }
}

export async function listMyNotifications(): Promise<Notice[]> {
  const result = await sanadApi.listNotifications() as { notifications?: Array<Record<string, unknown>> };
  return (result.notifications || []).map(row => ({
    id: String(row.id || row.$id || ""),
    type: String(row.type || ""),
    title: String(row.title || ""),
    body: String(row.body || ""),
    targetType: String(row.targetType || ""),
    targetId: String(row.targetId || ""),
    read: Boolean(row.read),
    createdAt: String(row.createdAt || ""),
  }));
}
export async function markNotificationRead(id: string): Promise<void> {
  await sanadApi.markNotificationRead(id);
}
export async function markAllNotificationsRead(): Promise<void> {
  await sanadApi.markAllNotificationsRead();
}
