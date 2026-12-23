"use client";
import { sanadApi } from "@/lib/sanad-runtime";

export async function uploadPostImage(file: File): Promise<string> {
  const result = await sanadApi.createMediaUploadIntent({ purpose: "post", contentType: file.type, sizeBytes: file.size }) as { intentId?: string; uploadUrl?: string };
  if (!result.intentId || !result.uploadUrl) throw new Error("لم يتم استلام بيانات رفع الصورة.");
  await sanadApi.uploadMedia(result.uploadUrl, file);
  return result.intentId;
}

export async function getPublicPostImageUrl(_postId: string, key: string): Promise<string> {
  const base = process.env.NEXT_PUBLIC_SANAD_API_URL || "";
  if (!base || !key) throw new Error("خدمة عرض الصور غير مهيأة.");
  const url = new URL("/api/v1/media/content", base);
  url.searchParams.set("key", key);
  return url.toString();
}

// Uploaded, unattached objects are private and removed by the server's orphan cleanup.
// Deletion of attached post media is performed atomically by the social-post API.
export async function deletePostImage(key: string): Promise<void> {
  void key;
  throw new Error("لا يمكن حذف وسيط منفصل دون معرّف طلب الرفع؛ ستزيله عملية التنظيف الآمن إذا بقي غير مرتبط.");
}
