async function hashBucket(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function consumeRateLimit(store, subject, action, limit, windowMs, now = Date.now()) {
  if (!subject || !action || !Number.isInteger(limit) || limit < 1 || !Number.isFinite(windowMs) || windowMs < 1000) {
    throw new Error("invalid-rate-limit-configuration");
  }
  const bucketKey = await hashBucket(subject + ":" + action);
  const windowStartMs = Math.floor(now / windowMs) * windowMs;
  const windowStart = new Date(windowStartMs).toISOString();
  const expiresAt = new Date(windowStartMs + windowMs * 2).toISOString();
  const result = await store.run(
    "INSERT INTO api_rate_limits(bucket_key,window_start,request_count,expires_at) VALUES(?,?,1,?) " +
    "ON CONFLICT(bucket_key,window_start) DO UPDATE SET request_count=request_count+1,expires_at=excluded.expires_at " +
    "WHERE request_count < ?",
    [bucketKey, windowStart, expiresAt, limit],
  );
  const allowed = Number(result?.meta?.changes || 0) > 0;
  const retryAfterSeconds = Math.max(1, Math.ceil((windowStartMs + windowMs - now) / 1000));
  return { allowed, retryAfterSeconds, bucketKey };
}

export async function enforceIpRateLimit(store, request, action, limit, windowMs, now = Date.now()) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  return consumeRateLimit(store, "ip:" + ip, action, limit, windowMs, now);
}

export async function enforceUserRateLimit(store, userId, action, limit, windowMs, now = Date.now()) {
  return consumeRateLimit(store, "user:" + userId, action, limit, windowMs, now);
}
