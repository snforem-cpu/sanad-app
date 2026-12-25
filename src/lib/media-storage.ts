"use client";
import { Functions } from "appwrite";
import { appwriteClient } from "@/lib/appwrite";

const functions = new Functions(appwriteClient);
const FUNCTION_ID = "sanad-media-storage";

async function invoke(payload: Record<string, unknown>) {
  const execution = await functions.createExecution({
    functionId: FUNCTION_ID,
    body: JSON.stringify(payload),
    async: false,
  });
  if (execution.responseStatusCode < 200 || execution.responseStatusCode >= 300) {
    throw new Error("تعذر تنفيذ عملية تخزين الصورة.");
  }
  let result: { ok?: boolean; error?: string; key?: string; uploadUrl?: string; uploadHeaders?: Record<string,string>; viewUrl?: string };
  try { result = JSON.parse(execution.responseBody || "{}"); }
  catch { throw new Error("استجابة خدمة تخزين الصور غير صالحة."); }
  if (!result.ok) throw new Error(result.error || "فشلت عملية تخزين الصورة.");
  return result;
}

export async function uploadPostImage(file: File): Promise<string> {
  const signed = await invoke({ action: "create-upload", purpose: "post", contentType: file.type, size: file.size });
  if (!signed.uploadUrl || !signed.key || !signed.uploadHeaders) throw new Error("لم يتم استلام بيانات رفع الصورة.");
  const uploaded = await fetch(signed.uploadUrl, { method: "PUT", headers: signed.uploadHeaders, body: file });
  if (!uploaded.ok) throw new Error("تعذر رفع الصورة إلى مساحة التخزين.");
  return signed.key;
}

export async function uploadProfileImageToB2(kind: "avatar" | "cover", file: File): Promise<string> {
  const signed = await invoke({ action: "create-upload", purpose: kind, contentType: file.type, size: file.size });
  if (!signed.uploadUrl || !signed.key || !signed.uploadHeaders) throw new Error("لم يتم استلام بيانات رفع الصورة.");
  const uploaded = await fetch(signed.uploadUrl, { method: "PUT", headers: signed.uploadHeaders, body: file });
  if (!uploaded.ok) throw new Error("تعذر رفع الصورة إلى مساحة التخزين.");
  return signed.key;
}

export async function getProfileImageUrl(kind: "avatar" | "cover", key: string, userId: string): Promise<string> {
  const result = await invoke({ action: "create-profile-view", kind, key, userId });
  if (!result.viewUrl) throw new Error("تعذر إنشاء رابط عرض صورة الملف الشخصي.");
  return result.viewUrl;
}

export async function getPublicPostImageUrl(postId: string, key: string): Promise<string> {
  const result = await invoke({ action: "create-view", postId, key });
  if (!result.viewUrl) throw new Error("تعذر إنشاء رابط عرض الصورة.");
  return result.viewUrl;
}

export async function deletePostImage(key: string): Promise<void> {
  await invoke({ action: "delete", key });
}
