import { createHmac, timingSafeEqual } from "node:crypto";

export function safeEqual(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signAdminToken(payload, sessionSecret) {
  if (!sessionSecret) throw new Error("admin-session-secret-required");
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", sessionSecret).update(encoded).digest("base64url");
  return encoded + "." + signature;
}

export function verifyAdminToken(token, sessionSecret, now = Date.now()) {
  if (!sessionSecret || typeof token !== "string") return false;
  const [encoded, signature, ...extra] = token.split(".");
  if (!encoded || !signature || extra.length) return false;
  const expected = createHmac("sha256", sessionSecret).update(encoded).digest("base64url");
  if (!safeEqual(signature, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return payload.role === "admin" && Number(payload.exp) > now;
  } catch {
    return false;
  }
}
