const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let cachedJwks = null;

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function loadFirebaseJwks(fetcher, now) {
  if (cachedJwks && cachedJwks.expiresAt > now) return cachedJwks.keys;
  const response = await fetcher(FIREBASE_JWKS_URL, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("firebase-jwks-unavailable");
  const body = await response.json();
  if (!Array.isArray(body.keys)) throw new Error("firebase-jwks-invalid");
  const cacheControl = response.headers.get("cache-control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] || 3600);
  cachedJwks = { keys: body.keys, expiresAt: now + Math.min(Math.max(maxAge, 60), 21_600) * 1000 };
  return cachedJwks.keys;
}

export function resetFirebaseJwksCacheForTests() {
  cachedJwks = null;
}

export async function verifyFirebaseIdToken(token, projectId, options = {}) {
  if (!projectId) return { ok: false, reason: "not_configured" };
  if (typeof token !== "string" || token.length > 8192) return { ok: false, reason: "invalid_token" };
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some(part => !part)) return { ok: false, reason: "invalid_token" };

  let header;
  let payload;
  try {
    header = decodeJsonPart(parts[0]);
    payload = decodeJsonPart(parts[1]);
  } catch {
    return { ok: false, reason: "invalid_token" };
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    return { ok: false, reason: "invalid_token" };
  }

  const now = options.now ?? Date.now();
  const fetcher = options.fetcher || fetch;
  let keys;
  try {
    keys = await loadFirebaseJwks(fetcher, now);
  } catch {
    return { ok: false, reason: "provider_unavailable" };
  }
  const findKey = list => list.find(key => key.kid === header.kid && key.kty === "RSA" && (!key.use || key.use === "sig") && (!key.alg || key.alg === "RS256"));
  let jwk = findKey(keys);
  if (!jwk) {
    // Google can rotate signing keys before the cached set expires. Force one refresh
    // before rejecting a token signed by a newly introduced key.
    cachedJwks = null;
    try {
      keys = await loadFirebaseJwks((url, init = {}) => fetcher(url, { ...init, cache: "reload" }), now);
      jwk = findKey(keys);
    } catch {
      // The caller will report an invalid token if the refreshed key set is unavailable.
    }
  }
  if (!jwk) return { ok: false, reason: "invalid_token" };

  try {
    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const signature = decodeBase64Url(parts[2]);
    const signedContent = new TextEncoder().encode(parts[0] + "." + parts[1]);
    const validSignature = await crypto.subtle.verify(
      { name: "RSASSA-PKCS1-v1_5" },
      publicKey,
      signature,
      signedContent,
    );
    if (!validSignature) return { ok: false, reason: "invalid_token" };
  } catch {
    return { ok: false, reason: "invalid_token" };
  }

  const nowSeconds = Math.floor(now / 1000);
  const issuer = "https://securetoken.google.com/" + projectId;
  if (
    payload.aud !== projectId ||
    payload.iss !== issuer ||
    typeof payload.sub !== "string" ||
    payload.sub.length < 1 ||
    payload.sub.length > 128 ||
    !Number.isFinite(Number(payload.exp)) ||
    Number(payload.exp) <= nowSeconds ||
    !Number.isFinite(Number(payload.iat)) ||
    Number(payload.iat) > nowSeconds + 300 ||
    !Number.isFinite(Number(payload.auth_time)) ||
    Number(payload.auth_time) > nowSeconds + 300 ||
    (payload.user_id && payload.user_id !== payload.sub)
  ) {
    return { ok: false, reason: "invalid_token" };
  }

  return {
    ok: true,
    identity: {
      uid: payload.sub,
      email: typeof payload.email === "string" ? payload.email : "",
      name: typeof payload.name === "string" ? payload.name : "",
      emailVerified: payload.email_verified === true,
      authTime: Number(payload.auth_time),
    },
  };
}
