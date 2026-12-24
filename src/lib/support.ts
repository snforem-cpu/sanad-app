"use client";
import { Functions } from "appwrite";
import { appwriteClient } from "@/lib/appwrite";

const functions = new Functions(appwriteClient);
export const SUPPORT_FUNCTION_ID = "6b26a094002b222b2ef7";
export type SupportStatus = "new" | "in_progress" | "waiting_user" | "resolved" | "closed";
export type SupportTicket = {
  $id: string; ticketNumber: string; requesterId: string; requesterName?: string;
  category: "report" | "complaint" | "technical" | "suggestion"; subject: string;
  details: string; targetReference?: string; status: SupportStatus; createdAt: string; updatedAt: string;
};
export type SupportMessage = { $id: string; ticketId: string; senderType: "user" | "admin"; senderId?: string; body: string; createdAt: string };
export type SupportEvent = { $id: string; ticketId: string; actorType: "user" | "admin" | "system"; eventType: string; details?: string; createdAt: string };

export async function supportAction<T = unknown>(payload: Record<string, unknown>): Promise<T> {
  const execution = await functions.createExecution({
    functionId: SUPPORT_FUNCTION_ID,
    body: JSON.stringify(payload),
    async: false,
  });
  let result: Record<string, unknown>;
  try { result = JSON.parse(execution.responseBody || "{}"); }
  catch { throw new Error("تعذر قراءة استجابة خدمة الدعم."); }
  if (execution.responseStatusCode < 200 || execution.responseStatusCode >= 300 || !result.ok) {
    const messages: Record<string,string> = {
      "authentication-required": "يرجى تسجيل الدخول إلى سند أولاً.",
      "admin-not-configured": "بوابة الإدارة لم تُفعّل بعد. يرجى إكمال إعدادات الحماية.",
      "invalid-admin-credentials": "بيانات الدخول غير صحيحة.",
      "admin-session-invalid": "انتهت جلسة الإدارة. سجّل الدخول مجدداً.",
      "ticket-not-found": "لم نعثر على التذكرة المطلوبة.",
      "not-ticket-owner": "لا تملك صلاحية الوصول إلى هذه التذكرة.",
      "invalid-ticket": "يرجى إدخال عنوان وتفاصيل صحيحة.",
      "invalid-status": "حالة التذكرة غير صحيحة.",
      "duplicate-report": "سبق أن أرسلت بلاغاً عن هذا المحتوى وما زال قيد المتابعة.",
    };
    const errorCode = typeof result.error === "string" ? result.error : "";
    throw new Error(messages[errorCode] || errorCode || "تعذر تنفيذ العملية.");
  }
  return result as T;
}
