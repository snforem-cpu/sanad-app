"use client";

export type KernelUser = { user_id: number; username: string; ok?: boolean };
export type KernelRecord = { $id: string; [key: string]: unknown };

const TOKEN_KEY = "sanad.kernel.session";
const API_BASE = (process.env.NEXT_PUBLIC_SANAD_API_BASE || "http://127.0.0.1:18080").replace(/\\/$/, "");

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
  const response = await fetch(API_BASE + path, {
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
  return kernelRequest<T[]>("/v1/" + collection);
}
