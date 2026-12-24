// SANAD identity and sessions are owned by Cloudflare D1; no third-party auth provider.
// All protected API routes validate opaque, revocable D1 sessions.
// Staging browser validation also checks signup response errors explicitly.
const PASSWORD_ITERATIONS = 100_000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function toHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function derivePasswordHash(password, salt, iterations = PASSWORD_ITERATIONS) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromBase64Url(salt), iterations },
    key,
    256,
  );
  return toBase64Url(new Uint8Array(bits));
}

function equalSecret(left, right) {
  const a = fromBase64Url(left);
  const b = fromBase64Url(right);
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

export async function authenticateCloudflareSession(request, store, now = Date.now()) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\s+([A-Za-z0-9_-]{40,100})$/i);
  if (!match) return { ok: false };
  const tokenHash = toHex(await sha256(match[1]));
  const row = await store.first(
    "SELECT u.id,u.email,u.display_name,u.status,s.expires_at FROM auth_sessions s JOIN auth_users u ON u.id=s.user_id WHERE s.token_hash=? LIMIT 1",
    [tokenHash],
  );
  if (!row || row.status !== "active" || !row.expires_at || Date.parse(row.expires_at) <= now) {
    if (row?.expires_at && Date.parse(row.expires_at) <= now) {
      await store.run("DELETE FROM auth_sessions WHERE token_hash=?", [tokenHash]);
    }
    return { ok: false };
  }
  return { ok: true, identity: { uid: row.id, email: row.email, name: row.display_name } };
}

async function issueSession(store, user, now = Date.now()) {
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = toBase64Url(tokenBytes);
  const tokenHash = toHex(await sha256(token));
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + SESSION_TTL_MS).toISOString();
  await store.run(
    "INSERT INTO auth_sessions(token_hash,user_id,created_at,expires_at,last_seen_at) VALUES(?,?,?,?,?)",
    [tokenHash, user.id, createdAt, expiresAt, createdAt],
  );
  return { token, expiresAt };
}

export async function registerCloudflareAccount(store, input, now = Date.now()) {
  const email = String(input.email || "").trim().toLowerCase();
  const password = String(input.password || "");
  const displayName = String(input.displayName || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return { status: 400, body: { ok: false, error: { code: "invalid_email", message: "يرجى إدخال بريد إلكتروني صحيح." } } };
  }
  if (password.length < 8 || password.length > 128) {
    return { status: 400, body: { ok: false, error: { code: "invalid_password", message: "يجب أن تتكون كلمة المرور من 8 أحرف على الأقل." } } };
  }
  if (!displayName || displayName.length > 70) {
    return { status: 400, body: { ok: false, error: { code: "invalid_display_name", message: "يرجى إدخال اسم معروض لا يتجاوز 70 حرفاً." } } };
  }
  const existing = await store.first("SELECT id FROM auth_users WHERE email=? COLLATE NOCASE LIMIT 1", [email]);
  if (existing) return { status: 409, body: { ok: false, error: { code: "email_already_registered", message: "هذا البريد مرتبط بحساب موجود. انتقل إلى تسجيل الدخول." } } };

  const id = crypto.randomUUID();
  const username = "member_" + id.replace(/-/g, "").slice(0, 8).toLowerCase();
  const salt = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
  const passwordHash = await derivePasswordHash(password, salt);
  const timestamp = new Date(now).toISOString();
  const operations = [
    { sql: "INSERT INTO auth_users(id,email,password_salt,password_hash,password_iterations,display_name,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'active',?,?)", params: [id,email,salt,passwordHash,PASSWORD_ITERATIONS,displayName,timestamp,timestamp] },
    { sql: "INSERT INTO user_profiles(id,user_id,username,display_name,city,website,avatar_id,cover_id,email) VALUES(?,?,?,?,?,?,?,?,?)", params: [crypto.randomUUID(),id,username,displayName,"","","","",email] },
    { sql: "INSERT INTO username_reservations(username,user_id,reservation_type) VALUES(?,?,'current')", params: [username,id] },
  ];
  try {
    await store.batch(operations);
  } catch (error) {
    const raced = await store.first("SELECT id FROM auth_users WHERE email=? COLLATE NOCASE LIMIT 1", [email]);
    if (raced) return { status: 409, body: { ok: false, error: { code: "email_already_registered", message: "هذا البريد مرتبط بحساب موجود. انتقل إلى تسجيل الدخول." } } };
    throw new Error("account_creation_failed: " + String(error?.message || error));
  }
  const session = await issueSession(store, { id }, now);
  return {
    status: 201,
    body: { ok: true, token: session.token, expiresAt: session.expiresAt, identity: { $id: id, email, name: displayName }, profile: { userId: id, username, displayName, city: "" } },
  };
}

export async function loginCloudflareAccount(store, input, now = Date.now()) {
  const email = String(input.email || "").trim().toLowerCase();
  const password = String(input.password || "");
  const user = await store.first("SELECT id,email,password_salt,password_hash,password_iterations,display_name,status FROM auth_users WHERE email=? COLLATE NOCASE LIMIT 1", [email]);
  if (!user || user.status !== "active") {
    return { status: 401, body: { ok: false, error: { code: "invalid_credentials", message: "البريد الإلكتروني أو كلمة المرور غير صحيحة." } } };
  }
  const candidate = await derivePasswordHash(password, user.password_salt, Number(user.password_iterations));
  if (!equalSecret(candidate, user.password_hash)) {
    return { status: 401, body: { ok: false, error: { code: "invalid_credentials", message: "البريد الإلكتروني أو كلمة المرور غير صحيحة." } } };
  }
  const session = await issueSession(store, user, now);
  return {
    status: 200,
    body: { ok: true, token: session.token, expiresAt: session.expiresAt, identity: { $id: user.id, email: user.email, name: user.display_name } },
  };
}

export async function revokeCloudflareSession(request, store) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\s+([A-Za-z0-9_-]{40,100})$/i);
  if (!match) return false;
  const tokenHash = toHex(await sha256(match[1]));
  await store.run("DELETE FROM auth_sessions WHERE token_hash=?", [tokenHash]);
  return true;
}

// Production lifecycle smoke tests are run by the Worker deployment workflow.
