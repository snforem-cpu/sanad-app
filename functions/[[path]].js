/**
 * Pages-hosted same-origin gateway for the SANAD API.
 *
 * GitHub Pages remains the public application host. This Pages Function
 * forwards API requests to the production Worker so browsers only need to
 * reach one Cloudflare Pages hostname.
 */
const API_ORIGIN = "https://sanad-api.snforem.workers.dev";

export async function onRequest(context) {
  const incoming = new URL(context.request.url);
  if (incoming.pathname !== "/health" && !incoming.pathname.startsWith("/api/")) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const upstream = new URL(incoming.pathname + incoming.search, API_ORIGIN);
  const source = context.request;
  const headers = new Headers(source.headers);

  // Hop-by-hop and Cloudflare-generated headers must be regenerated upstream.
  for (const name of [
    "host", "connection", "content-length", "cf-ray", "cf-ipcountry",
    "cf-visitor", "cf-worker", "accept-encoding",
  ]) headers.delete(name);

  // Buffer JSON API payloads before proxying. This avoids forwarding a
  // one-shot request stream through two Worker runtimes.
  let body;
  if (source.method !== "GET" && source.method !== "HEAD") {
    try {
      body = await source.arrayBuffer();
    } catch {
      return Response.json(
        { ok: false, error: { code: "api_request_body_unreadable", message: "تعذر قراءة طلب خدمة سند. حاول مجدداً." } },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  const init = {
    method: source.method,
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(25000),
  };
  if (body !== undefined) init.body = body;

  try {
    const response = await fetch(new Request(upstream, init));
    const responseHeaders = new Headers(response.headers);
    responseHeaders.set("Cache-Control", "no-store");
    responseHeaders.set("X-SANAD-API-GATEWAY", "cloudflare-pages");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return Response.json(
      {
        ok: false,
        error: {
          code: timedOut ? "api_upstream_timeout" : "api_upstream_unavailable",
          message: timedOut
            ? "استغرق اتصال خدمة سند الداخلي وقتاً أطول من المتوقع. حاول مجدداً."
            : "تعذر الوصول إلى خدمة سند مؤقتاً.",
        },
      },
      { status: timedOut ? 504 : 502, headers: { "Cache-Control": "no-store", "X-SANAD-API-GATEWAY": "cloudflare-pages" } },
    );
  }
}
