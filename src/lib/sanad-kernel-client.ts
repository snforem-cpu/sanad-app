"use client";

export type KernelUser = { user_id: number; username: string; ok?: boolean };
export type KernelRecord = { $id: string; [key: string]: unknown };

const TOKEN_KEY = "sanad.kernel.session";
function apiBase(): string {
  const configured = process.env.NEXT_PUBLIC_SANAD_API_BASE;
  if (configured) return configured.replace(/\/$/, "");
  if (process.env.NODE_ENV === "development") return "http://127.0.0.1:18080";
  throw new Error("لم يتم ضبط عنوان خادم نواة سند لهذا النشر.");
}

export function getKernelToken(): string {
  return typeof window === "undefined" ? "" : window.localStorage.getItem(TOKEN_KEY) || "";
}

export function clearKernelToken(): void {
  if (typeof window !== "undefined") window.localStorage.removeItem(TOKEN_KEY);
}

export async function kernelRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const token = options.auth === false ? "" : getKernelToken();
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(apiBase() + path, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    mode: "cors",
    cache: "no-store",
    credentials: "omit",
  });
  const text = await response.text();
  let value: unknown = {};
  try { value = text ? JSON.parse(text) : {}; } catch { throw new Error("استجابة نواة سند ليست JSON صالحاً."); }
  if (!response.ok) {
    const detail = value && typeof value === "object" && "error" in value
      ? String((value as { error: unknown }).error) : "HTTP " + response.status;
    throw new Error(detail);
  }
  return value as T;
}

export async function kernelLogin(username: string, password: string): Promise<KernelUser> {
  const result = await kernelRequest<KernelUser & { token: string }>("/v1/auth/login", {
    method: "POST", auth: false, body: { username, password },
  });
  if (!result.token) throw new Error("لم تُرجع النواة رمز جلسة صالحاً.");
  window.localStorage.setItem(TOKEN_KEY, result.token);
  return result;
}

export async function kernelLogout(): Promise<void> {
  try { await kernelRequest("/v1/auth/logout", { method: "POST", body: {} }); }
  finally { clearKernelToken(); }
}

export async function kernelCreate<T extends KernelRecord>(collection: string, data: Record<string, unknown>): Promise<string> {
  const result = await kernelRequest<{ id: number }>("/v1/" + collection, { method: "POST", body: data });
  if (!result.id) throw new Error("لم تُرجع النواة معرّف السجل.");
  return String(result.id);
}

export async function kernelRead<T extends KernelRecord>(collection: string, id: string): Promise<T> {
  return kernelRequest<T>("/v1/" + collection + "/" + encodeURIComponent(id));
}

export async function kernelList<T extends KernelRecord>(collection: string): Promise<T[]> {
  const all: T[] = [];
  let cursor = 0;
  for (;;) {
    const page = await kernelRequest<{ items: T[]; nextCursor: number }>(
      "/v1/" + collection + (cursor ? "?after=" + cursor : ""),
    );
    if (!Array.isArray(page.items)) throw new Error("استجابة قائمة سجلات النواة غير صالحة.");
    all.push(...page.items);
    const next = Number(page.nextCursor || 0);
    if (!next || next <= cursor) return all;
    cursor = next;
  }
}

export async function kernelUpdate<T>(collection: string, id: string, data: Record<string, unknown>): Promise<T> {
  return kernelRequest<T>("/v1/" + collection + "/" + encodeURIComponent(id), { method: "PUT", body: data });
}

export async function kernelDelete(collection: string, id: string): Promise<void> {
  await kernelRequest("/v1/" + collection + "/" + encodeURIComponent(id), { method: "DELETE" });
}

export async function kernelRegister(username: string, password: string): Promise<KernelUser> {
  return kernelRequest<KernelUser>("/v1/auth/register", {
    method: "POST", auth: false, body: { username, password },
  });
}

async function stableKernelCredentials(appwriteUserId: string, password: string): Promise<{ username: string; password: string }> {
  const bytes = new TextEncoder().encode(appwriteUserId);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const secretBytes = new TextEncoder().encode(appwriteUserId + ":" + password);
  const secretDigest = await crypto.subtle.digest("SHA-256", secretBytes);
  const secret = Array.from(new Uint8Array(secretDigest), byte => byte.toString(16).padStart(2, "0")).join("");
  return { username: "m" + hex.slice(0, 22), password: secret };
}

/** Create or authenticate the matching kernel identity for an existing SANAD account. */
export async function ensureKernelSession(appwriteUserId: string, password: string): Promise<KernelUser> {
  const credentials = await stableKernelCredentials(appwriteUserId, password);
  try {
    return await kernelLogin(credentials.username, credentials.password);
  } catch {
    try { await kernelRegister(credentials.username, credentials.password); }
    catch (error) {
      if (!(error instanceof Error) || !/registration_rejected|409|conflict/i.test(error.message)) throw error;
    }
    return kernelLogin(credentials.username, credentials.password);
  }
}

export type KernelIdentity = { $id: string; user_id: number; username: string; email: string; name: string };

async function emailUsername(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return "m" + hex.slice(0, 22);
}

export async function kernelRegisterWithEmail(email: string, password: string, displayName: string): Promise<KernelIdentity> {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(normalized)) throw new Error("يرجى إدخال بريد إلكتروني صحيح.");
  if (password.length < 12 || password.length > 128) throw new Error("يجب أن تتكون كلمة المرور من 12 حرفاً على الأقل.");
  const username = await emailUsername(normalized);
  await kernelRegister(username, password);
  await kernelLogin(username, password);
  const user = await kernelRequest<KernelUser>("/v1/auth/me");
  const identity: KernelIdentity = { $id: String(user.user_id), user_id: user.user_id, username, email: normalized, name: displayName.trim().slice(0, 70) || "عضو سند" };
  await kernelCreate("accounts", { userId: identity.$id, email: normalized, displayName: identity.name, username, createdAt: new Date().toISOString() });
  return identity;
}

export async function kernelLoginWithEmail(email: string, password: string): Promise<KernelIdentity> {
  const normalized = email.trim().toLowerCase();
  const username = await emailUsername(normalized);
  await kernelLogin(username, password);
  const user = await kernelRequest<KernelUser>("/v1/auth/me");
  const accounts = await kernelList<KernelRecord & { email?: string; displayName?: string }>("accounts");
  const account = accounts.find(row => row.email === normalized);
  return { $id: String(user.user_id), user_id: user.user_id, username, email: normalized, name: account?.displayName || username };
}

export async function kernelCurrentUser(): Promise<KernelIdentity> {
  const user = await kernelRequest<KernelUser>("/v1/auth/me");
  const accounts = await kernelList<KernelRecord & { email?: string; displayName?: string; username?: string }>("accounts");
  const account = accounts.find(row => row.userId === String(user.user_id));
  return { $id: String(user.user_id), user_id: user.user_id, username: user.username, email: account?.email || "", name: account?.displayName || user.username };
}
