import { createSanadApiClient } from "./sanad-api";

const SESSION_TOKEN_KEY = "sanad.auth.token";

export type SanadAuthenticatedUser = { $id: string; name: string; email: string };

export function getCloudflareAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage.getItem(SESSION_TOKEN_KEY); } catch { return null; }
}

export function setCloudflareAccessToken(token: string): void {
  if (typeof window === "undefined") throw new Error("browser-storage-unavailable");
  window.localStorage.setItem(SESSION_TOKEN_KEY, token);
}

export function clearCloudflareAccessToken(): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.removeItem(SESSION_TOKEN_KEY); } catch { /* Browser storage may be disabled. */ }
}

export function createCloudflareAuthenticatedSanadApiClient(baseUrl: string, fallbackBaseUrls: string[] = []) {
  return createSanadApiClient({ baseUrl, fallbackBaseUrls, getAccessToken: async () => getCloudflareAccessToken() });
}
