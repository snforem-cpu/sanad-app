import { handleRequest } from "../backend/worker/src/index.js";
import { createHasuraStore } from "../backend/worker/src/hasura-store.js";

function requestBody(req) {
  if (req.rawBody && (Buffer.isBuffer(req.rawBody) || req.rawBody instanceof Uint8Array)) {
    return Buffer.from(req.rawBody);
  }
  if (req.body === undefined || req.body === null) return undefined;
  if (Buffer.isBuffer(req.body)) return req.body;
  return Buffer.from(typeof req.body === "string" ? req.body : JSON.stringify(req.body));
}

export default async function sanadApi(req, res) {
  try {
    const requestedPath = typeof req.query?.path === "string" ? req.query.path : "/";
    let target;
    try {
      target = new URL(requestedPath, "https://sanad.internal");
    } catch {
      return res.status(400).json({ ok: false, error: { code: "invalid_path", message: "مسار الطلب غير صالح." } });
    }
    if (!target.pathname.startsWith("/api/") && target.pathname !== "/health") {
      return res.status(404).json({ ok: false, error: { code: "not_found", message: "المسار غير موجود." } });
    }

    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers || {})) {
      if (typeof value === "string") headers.set(name, value);
      else if (Array.isArray(value)) headers.set(name, value.join(", "));
    }
    headers.delete("host");
    headers.delete("content-length");

    const method = String(req.method || "GET").toUpperCase();
    const body = method === "GET" || method === "HEAD" ? undefined : requestBody(req);
    const request = new Request(target, { method, headers, body });
    const subdomain = process.env.NHOST_SUBDOMAIN || "ayjmwnbhraxfkiujqlxk";
    const region = process.env.NHOST_REGION || "eu-central-1";
    const hasuraEndpoint = process.env.NHOST_HASURA_URL || `https://${subdomain}.hasura.${region}.nhost.run`;
    const adminSecret = process.env.NHOST_ADMIN_SECRET || process.env.HASURA_GRAPHQL_ADMIN_SECRET || "";
    const store = createHasuraStore({ endpoint: hasuraEndpoint, adminSecret });
    const response = await handleRequest(request, {
      ...process.env,
      STORE: store,
      NHOST_HASURA_URL: hasuraEndpoint,
      NHOST_ADMIN_SECRET: adminSecret,
      NHOST_AUTH_URL: process.env.NHOST_AUTH_URL || `https://${subdomain}.auth.${region}.nhost.run`,
      B2_KEY_ID: process.env.B2_KEY_ID,
      B2_APPLICATION_KEY: process.env.B2_APPLICATION_KEY,
      B2_BUCKET_NAME: process.env.B2_BUCKET_NAME || "sanad-community-media",
      B2_REGION: process.env.B2_REGION || "eu-central-003",
      B2_S3_ENDPOINT: process.env.B2_S3_ENDPOINT || "https://s3.eu-central-003.backblazeb2.com",
    });

    response.headers.forEach((value, name) => res.setHeader(name, value));
    res.status(response.status);
    const bytes = Buffer.from(await response.arrayBuffer());
    return res.send(bytes);
  } catch (error) {
    console.error("SANAD Nhost API failure:", error?.message || String(error));
    return res.status(503).json({
      ok: false,
      error: { code: "service_unavailable", message: "خدمة سند غير متاحة مؤقتاً. حاول مجدداً." },
    });
  }
}
