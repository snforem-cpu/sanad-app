import http from "node:http";
import { Readable } from "node:stream";

const PORT = Number(process.env.PORT || 8080);
const UPSTREAM_ORIGIN = String(process.env.UPSTREAM_API_ORIGIN || "https://sanad-api.snforem.workers.dev").replace(/\/+$/, "");
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "https://snforem-cpu.github.io";
const REQUEST_TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS || 120_000);

if (!/^https:\/\//i.test(UPSTREAM_ORIGIN)) {
  throw new Error("UPSTREAM_API_ORIGIN must be an HTTPS URL");
}

const allowedMethods = "GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS";
const allowedHeaders = "Authorization,Content-Type,Idempotency-Key";
const hopByHop = new Set([
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "te", "trailer", "transfer-encoding", "upgrade", "host",
]);

function corsHeaders(origin) {
  const headers = {
    "Vary": "Origin",
    "Access-Control-Allow-Methods": allowedMethods,
    "Access-Control-Allow-Headers": allowedHeaders,
    "Access-Control-Max-Age": "600",
  };
  if (origin === ALLOWED_ORIGIN) headers["Access-Control-Allow-Origin"] = ALLOWED_ORIGIN;
  return headers;
}

function sendJson(res, status, payload, origin) {
  res.writeHead(status, {
    ...corsHeaders(origin),
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-SANAD-API-GATEWAY": "external-relay",
  });
  res.end(JSON.stringify(payload));
}

function safePath(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl || "/", "http://relay.invalid");
  } catch {
    return null;
  }
  if (parsed.pathname !== "/health" && !parsed.pathname.startsWith("/api/")) return null;
  return parsed;
}

async function proxy(req, res) {
  const origin = req.headers.origin || "";
  if (origin && origin !== ALLOWED_ORIGIN) {
    sendJson(res, 403, { ok: false, error: { code: "origin_not_allowed", message: "Origin not allowed." } }, origin);
    return;
  }

  if (req.method === "OPTIONS") {
    if (origin !== ALLOWED_ORIGIN) {
      sendJson(res, 403, { ok: false, error: { code: "origin_not_allowed", message: "Origin not allowed." } }, origin);
      return;
    }
    res.writeHead(204, { ...corsHeaders(origin), "Content-Length": "0" });
    res.end();
    return;
  }

  if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    sendJson(res, 405, { ok: false, error: { code: "method_not_allowed", message: "Method not allowed." } }, origin);
    return;
  }

  const parsed = safePath(req.url);
  if (!parsed) {
    sendJson(res, 404, { ok: false, error: { code: "not_found", message: "Not found." } }, origin);
    return;
  }

  const upstreamUrl = new URL(parsed.pathname + parsed.search, UPSTREAM_ORIGIN);
  const headers = new Headers();
  for (const name of ["accept", "authorization", "content-type", "idempotency-key", "range", "if-none-match", "if-modified-since"]) {
    const value = req.headers[name];
    if (typeof value === "string") headers.set(name, value);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("upstream_timeout")), REQUEST_TIMEOUT_MS);
  const clearTimer = () => clearTimeout(timer);
  res.once("finish", clearTimer);
  res.once("close", clearTimer);
  res.once("close", () => {
    if (!res.writableEnded) controller.abort(new Error("client_disconnected"));
  });
  req.on("aborted", () => controller.abort(new Error("client_aborted")));

  try {
    const init = {
      method: req.method,
      headers,
      redirect: "manual",
      signal: controller.signal,
    };

    if (!["GET", "HEAD"].includes(req.method)) {
      init.body = Readable.toWeb(req);
      init.duplex = "half";
    }

    const upstream = await fetch(upstreamUrl, init);
    const responseHeaders = {};
    upstream.headers.forEach((value, name) => {
      const lower = name.toLowerCase();
      if (!hopByHop.has(lower) && !["content-length", "content-encoding", "set-cookie"].includes(lower)) {
        responseHeaders[name] = value;
      }
    });

    Object.assign(responseHeaders, corsHeaders(origin));
    responseHeaders["Cache-Control"] = "no-store";
    responseHeaders["X-SANAD-API-GATEWAY"] = "external-relay";
    res.writeHead(upstream.status, responseHeaders);

    if (req.method === "HEAD" || !upstream.body) {
      res.end();
      return;
    }

    Readable.fromWeb(upstream.body).on("error", () => {
      if (!res.headersSent) sendJson(res, 502, { ok: false, error: { code: "upstream_stream_failed", message: "تعذر إكمال الاتصال بخدمة سند." } }, origin);
      else res.destroy();
    }).pipe(res);
  } catch (error) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const timedOut = controller.signal.aborted && !req.aborted;
    sendJson(
      res,
      timedOut ? 504 : 502,
      {
        ok: false,
        error: {
          code: timedOut ? "api_upstream_timeout" : "api_upstream_unavailable",
          message: timedOut ? "استغرق اتصال خدمة سند وقتاً أطول من المتوقع." : "تعذر الوصول إلى خدمة سند مؤقتاً.",
        },
      },
      origin,
    );
  } finally {
    if (!res.headersSent || res.writableEnded || res.destroyed) clearTimer();
  }
}

const server = http.createServer((req, res) => {
  void proxy(req, res);
});
server.requestTimeout = REQUEST_TIMEOUT_MS + 10_000;
server.headersTimeout = REQUEST_TIMEOUT_MS + 15_000;
server.keepAliveTimeout = 5_000;

server.listen(PORT, "0.0.0.0", () => {
  console.log(`SANAD external API relay listening on ${PORT}`);
});
