const CACHE_KEY = "firebase-securetoken";
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const DEFAULT_MAX_AGE_SECONDS = 3600;
const MAX_MAX_AGE_SECONDS = 21600;
const FETCH_TIMEOUT_MS = 8000;

function responseFor(keys, maxAgeSeconds) {
  return new Response(JSON.stringify({ keys }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=" + Math.max(1, Math.floor(maxAgeSeconds)),
    },
  });
}

function maxAgeFrom(response) {
  const value = Number(response.headers.get("cache-control")?.match(/max-age=(\\d+)/i)?.[1] || DEFAULT_MAX_AGE_SECONDS);
  return Math.min(Math.max(value, 60), MAX_MAX_AGE_SECONDS);
}

async function readCachedKeys(db) {
  if (!db) return null;
  try {
    const row = await db.prepare(
      "SELECT keys_json, expires_at FROM firebase_jwks_cache WHERE cache_key = ? LIMIT 1",
    ).bind(CACHE_KEY).first();
    if (!row?.keys_json) return null;
    const keys = JSON.parse(row.keys_json);
    if (!Array.isArray(keys) || !keys.length) return null;
    const remaining = Math.floor((Date.parse(row.expires_at) - Date.now()) / 1000);
    return { keys, remaining: Number.isFinite(remaining) ? remaining : 0 };
  } catch {
    return null;
  }
}

async function writeCachedKeys(db, keys, maxAgeSeconds) {
  if (!db || !Array.isArray(keys) || !keys.length) return;
  const fetchedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000).toISOString();
  await db.prepare(
    "INSERT INTO firebase_jwks_cache(cache_key, keys_json, fetched_at, expires_at) VALUES(?,?,?,?) " +
    "ON CONFLICT(cache_key) DO UPDATE SET keys_json=excluded.keys_json, fetched_at=excluded.fetched_at, expires_at=excluded.expires_at",
  ).bind(CACHE_KEY, JSON.stringify(keys), fetchedAt, expiresAt).run();
}

async function fetchFreshKeys(url, init, fetcher) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetcher(url, { ...init, signal: controller.signal });
    if (!response.ok) throw new Error("firebase-jwks-http-" + response.status);
    const body = await response.clone().json();
    if (!Array.isArray(body.keys) || !body.keys.length) throw new Error("firebase-jwks-invalid");
    return { response, keys: body.keys, maxAge: maxAgeFrom(response) };
  } finally {
    clearTimeout(timeout);
  }
}

export function createFirebaseJwksFetcher(db, fetcher = fetch) {
  return async (url = JWKS_URL, init = {}) => {
    const cached = await readCachedKeys(db);
    if (cached && cached.remaining > 0 && init.cache !== "reload") {
      return responseFor(cached.keys, cached.remaining);
    }
    try {
      const fresh = await fetchFreshKeys(url, init, fetcher);
      try { await writeCachedKeys(db, fresh.keys, fresh.maxAge); } catch { /* Keep the verified upstream response usable. */ }
      return fresh.response;
    } catch (error) {
      // D1 is shared across Worker isolates and regions. A stale public signing-key
      // set is safer than failing every login when Google's JWKS endpoint is slow.
      if (cached) return responseFor(cached.keys, 60);
      throw error;
    }
  };
}

export async function refreshFirebaseJwks(env, fetcher = fetch) {
  if (!env?.DB) return false;
  try {
    const fresh = await fetchFreshKeys(JWKS_URL, { headers: { accept: "application/json" } }, fetcher);
    await writeCachedKeys(env.DB, fresh.keys, fresh.maxAge);
    return true;
  } catch {
    return false;
  }
}
