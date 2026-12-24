import { clearCloudflareAccessToken, createCloudflareAuthenticatedSanadApiClient, getCloudflareAccessToken } from "./cloudflare-auth-client";

// The API origin is injected at build time. An empty value deliberately fails closed;
// never fall back to Appwrite or a public/production endpoint implicitly.
const apiBaseUrl = process.env.NEXT_PUBLIC_SANAD_API_URL || "";

export const sanadApi = createCloudflareAuthenticatedSanadApiClient(apiBaseUrl);

export function isSanadApiConfigured(): boolean {
  return Boolean(apiBaseUrl);
}

export async function getCurrentSanadUser(): Promise<{ $id: string; email?: string; name?: string } | null> {
  if (!getCloudflareAccessToken()) return null;
  try {
    const session = await sanadApi.session() as { identity?: { $id?: string; email?: string; name?: string } };
    return session.identity?.$id ? session.identity as { $id: string; email?: string; name?: string } : null;
  } catch (error) {
    if (typeof error === "object" && error !== null && "status" in error && (error as { status?: number }).status === 401) {
      clearCloudflareAccessToken();
    }
    return null;
  }
}
