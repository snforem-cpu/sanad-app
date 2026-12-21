interface StoredMedia {
  body: ReadableStream;
  httpEtag: string;
  customMetadata?: Record<string, string>;
  writeHttpMetadata(headers: Headers): void;
}
interface MediaBucket {
  get(key: string): Promise<StoredMedia | null>;
  head(key: string): Promise<StoredMedia | null>;
  put(key: string, value: ReadableStream, options: { httpMetadata: { contentType: string; cacheControl: string }; customMetadata: Record<string, string> }): Promise<unknown>;
  delete(key: string): Promise<void>;
}

export interface Env {
  MEDIA: MediaBucket;
  APPWRITE_ENDPOINT: string;
  APPWRITE_PROJECT_ID: string;
}

const allowedOrigins = new Set([
  "https://snforem-cpu.github.io",
  "http://localhost:3000",
]);

function corsHeaders(origin: string | null): HeadersInit {
  const allowed = origin && allowedOrigins.has(origin) ? origin : "https://snforem-cpu.github.io";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Media-Purpose, X-File-Size",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(data: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(origin) },
  });
}

async function authenticatedUser(request: Request, env: Env): Promise<string | null> {
  const authorization = request.headers.get("Authorization") || "";
  const jwt = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!jwt) return null;
  const response = await fetch(`${env.APPWRITE_ENDPOINT.replace(/\/$/, "")}/account`, {
    headers: {
      "X-Appwrite-Project": env.APPWRITE_PROJECT_ID,
      "X-Appwrite-JWT": jwt,
    },
  });
  if (!response.ok) return null;
  const account = await response.json() as { $id?: string };
  return account.$id || null;
}

function decodeKey(path: string, prefix: string): string | null {
  if (!path.startsWith(prefix)) return null;
  try {
    const key = decodeURIComponent(path.slice(prefix.length));
    return key && !key.includes("..") ? key : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin");
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname.startsWith("/media/")) {
      const key = decodeKey(url.pathname, "/media/");
      if (!key) return json({ error: "Invalid media key." }, 400, origin);
      const object = await env.MEDIA.get(key);
      if (!object) return json({ error: "Media not found." }, 404, origin);
      const headers = new Headers(corsHeaders(origin));
      object.writeHttpMetadata(headers);
      headers.set("ETag", object.httpEtag);
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
      headers.set("X-Content-Type-Options", "nosniff");
      return new Response(object.body, { headers });
    }

    if (request.method === "POST" && url.pathname === "/upload") {
      const userId = await authenticatedUser(request, env);
      if (!userId) return json({ error: "Authentication required." }, 401, origin);
      const contentType = request.headers.get("Content-Type") || "";
      const purpose = request.headers.get("X-Media-Purpose") || "post";
      const isImage = contentType.startsWith("image/");
      const isVideo = ["video/mp4", "video/webm", "video/quicktime"].includes(contentType);
      if (!isImage && !(purpose === "post" && isVideo)) {
        return json({ error: "Only supported image and video formats are accepted." }, 415, origin);
      }
      const maxBytes = purpose === "avatar" ? 8 * 1024 * 1024 : isVideo ? 25 * 1024 * 1024 : 35 * 1024 * 1024;
      const announcedSize = Number(request.headers.get("X-File-Size") || 0);
      if (announcedSize > maxBytes) return json({ error: "File exceeds the allowed size." }, 413, origin);
      if (!request.body) return json({ error: "Empty upload." }, 400, origin);

      const key = `users/${userId}/${crypto.randomUUID()}`;
      let received = 0;
      const limitedBody = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          received += chunk.byteLength;
          if (received > maxBytes) throw new Error("FILE_TOO_LARGE");
          controller.enqueue(chunk);
        },
      }));

      try {
        await env.MEDIA.put(key, limitedBody, {
          httpMetadata: { contentType, cacheControl: "public, max-age=31536000, immutable" },
          customMetadata: { ownerId: userId, purpose },
        });
      } catch (error) {
        if (String(error).includes("FILE_TOO_LARGE")) return json({ error: "File exceeds the allowed size." }, 413, origin);
        return json({ error: "Upload failed." }, 500, origin);
      }
      return json({ id: `r2:${key}` }, 201, origin);
    }

    if (request.method === "DELETE" && url.pathname.startsWith("/delete/")) {
      const userId = await authenticatedUser(request, env);
      if (!userId) return json({ error: "Authentication required." }, 401, origin);
      const key = decodeKey(url.pathname, "/delete/");
      if (!key) return json({ error: "Invalid media key." }, 400, origin);
      const object = await env.MEDIA.head(key);
      if (!object) return json({ deleted: true }, 200, origin);
      if (object.customMetadata?.ownerId !== userId) return json({ error: "Forbidden." }, 403, origin);
      await env.MEDIA.delete(key);
      return json({ deleted: true }, 200, origin);
    }

    return json({ error: "Not found." }, 404, origin);
  },
};
