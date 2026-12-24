/**
 * Pages-hosted same-origin gateway for the SANAD API.
 *
 * GitHub Pages remains the public application host. This Pages Function
 * forwards API requests to the production Worker so browsers only need to
 * reach one Cloudflare Pages hostname. More-specific Pages Functions (for
 * example /media-storage and /message-push) keep their own routes.
 */
const API_ORIGIN = "https://sanad-api.snforem.workers.dev";

export async function onRequest(context) {
  const incoming = new URL(context.request.url);
  const upstream = new URL(incoming.pathname + incoming.search, API_ORIGIN);

  // Do not proxy static assets or arbitrary methods outside the API surface.
  if (incoming.pathname !== "/health" && !incoming.pathname.startsWith("/api/")) {
    return new Response("Not found", { status: 404 });
  }

  const headers = new Headers(context.request.headers);
  headers.delete("host");
  headers.delete("cf-connecting-ip");
  headers.delete("cf-ipcountry");
  headers.delete("cf-ray");

  const request = new Request(upstream, {
    method: context.request.method,
    headers,
    body: ["GET", "HEAD"].includes(context.request.method) ? undefined : context.request.body,
    redirect: "manual",
  });

  try {
    return await fetch(request);
  } catch {
    return Response.json(
      { ok: false, error: { code: "api_upstream_unavailable", message: "تعذر الوصول إلى خدمة سند مؤقتاً." } },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
