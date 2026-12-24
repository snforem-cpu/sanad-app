import { createCloudflareAuthenticatedSanadApiClient } from "./cloudflare-auth-client";

// The API origin is injected at build time. An empty value deliberately fails closed;
// never fall back to Appwrite or a public/production endpoint implicitly.
const apiBaseUrl = process.env.NEXT_PUBLIC_SANAD_API_URL || "";

export const sanadApi = createCloudflareAuthenticatedSanadApiClient(apiBaseUrl, [
  "https://sanad-api.snforem.workers.dev",
]);

export function isSanadApiConfigured(): boolean {
  return Boolean(apiBaseUrl);
}
