import { nhost } from "./nhost-client";
import { createSanadApiClient } from "./sanad-api";

// The public site talks directly to the Nhost Functions API. No browser-side
// relay, Cloudflare Worker, or development URL is involved.
const subdomain = process.env.NEXT_PUBLIC_NHOST_SUBDOMAIN || "ayjmwnbhraxfkiujqlxk";
const region = process.env.NEXT_PUBLIC_NHOST_REGION || "eu-central-1";
const apiBaseUrl = process.env.NEXT_PUBLIC_SANAD_API_URL ||
  `https://${subdomain}.functions.${region}.nhost.run/v1`;

export const sanadApi = createSanadApiClient({
  baseUrl: apiBaseUrl,
  getAccessToken: async () => nhost.getUserSession()?.accessToken || null,
});

export function isSanadApiConfigured(): boolean {
  return Boolean(apiBaseUrl);
}

export async function getCurrentSanadUser(): Promise<{ $id: string; email?: string; name?: string } | null> {
  const session = nhost.getUserSession();
  if (!session?.user?.id) return null;
  try {
    const result = await sanadApi.session() as { identity?: { $id?: string; email?: string; name?: string } };
    return result.identity?.$id ? result.identity as { $id: string; email?: string; name?: string } : null;
  } catch {
    return null;
  }
}
