"use client";
import { sanadApi } from "@/lib/sanad-runtime";
export const SUPPORT_FUNCTION_ID = "sanad-api";
export type SupportStatus = "new" | "in_progress" | "waiting_user" | "resolved" | "closed";
export type SupportTicket = {
  $id: string; ticketNumber: string; requesterId: string; requesterName?: string;
  category: "report" | "complaint" | "technical" | "suggestion"; subject: string;
  details: string; targetReference?: string; status: SupportStatus; createdAt: string; updatedAt: string;
};
export type SupportMessage = { $id: string; ticketId: string; senderType: "user" | "admin"; senderId?: string; body: string; createdAt: string };
export type SupportEvent = { $id: string; ticketId: string; actorType: "user" | "admin" | "system"; eventType: string; details?: string; createdAt: string };

export async function supportAction<T = unknown>(payload: Record<string, unknown>): Promise<T> {
  const action = String(payload.action || "");
  let result: unknown;
  switch (action) {
    case "support-create":
      result = await sanadApi.createSupportTicket({
        category: payload.category as "report" | "complaint" | "technical" | "suggestion",
        subject: String(payload.subject || ""),
        details: String(payload.details || ""),
        targetReference: payload.targetReference ? String(payload.targetReference) : undefined,
      });
      break;
    case "support-my-list":
      result = await sanadApi.listMySupportTickets();
      break;
    case "support-my-get":
      result = await sanadApi.getMySupportTicket(String(payload.ticketId || ""));
      break;
    case "support-user-reply":
      result = await sanadApi.replyToMySupportTicket(String(payload.ticketId || ""), String(payload.body || ""));
      break;
    case "admin-login":
      result = await sanadApi.adminLogin(String(payload.password || ""));
      break;
    case "admin-list-tickets":
      result = await sanadApi.adminListTickets(String(payload.adminToken || ""));
      break;
    case "admin-get-ticket":
      result = await sanadApi.adminGetTicket(String(payload.adminToken || ""), String(payload.ticketId || ""));
      break;
    case "admin-update-ticket-status":
      result = await sanadApi.adminUpdateTicketStatus(
        String(payload.adminToken || ""), String(payload.ticketId || ""),
        payload.status as SupportStatus,
      );
      break;
    case "admin-reply-ticket":
      result = await sanadApi.adminReplyTicket(String(payload.adminToken || ""), String(payload.ticketId || ""), String(payload.body || ""));
      break;
    case "admin-list-users":
      result = await sanadApi.adminListUsers(String(payload.adminToken || ""));
      break;
    default:
      throw new Error("عملية الدعم المطلوبة غير مدعومة.");
  }
  return result as T;
}
