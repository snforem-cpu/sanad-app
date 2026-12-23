import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const config = await readFile("src/lib/firebase-config.public.ts", "utf8");
const apiKey = config.match(/"apiKey":"([^"]+)"/)?.[1];
const base = (process.env.SANAD_STAGING_API_URL || "https://sanad-api-staging.snforem.workers.dev").replace(/\/$/, "");
assert.ok(apiKey, "Firebase public API key is configured");
assert.ok(base.includes("sanad-api-staging"), "Integration tests must target the staging Worker");

const created = [];
const unique = () => `sanad-ci-${Date.now()}-${Math.random().toString(36).slice(2, 9)}@example.com`;
const password = () => `S4nAd!${crypto.randomUUID()}a`;

async function jsonRequest(url, init = {}) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
  const data = await response.json().catch(() => ({}));
  return { response, data };
}
async function firebase(method, body) {
  const { response, data } = await jsonRequest(`https://identitytoolkit.googleapis.com/v1/accounts:${method}?key=${apiKey}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  assert.equal(response.ok, true, `Firebase ${method} failed: ${data.error?.message || response.status}`);
  return data;
}
async function api(path, token, init = {}) {
  return jsonRequest(base + path, {
    ...init,
    headers: { ...(init.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json" },
  });
}
async function createIdentity() {
  const email = unique();
  const pass = password();
  const user = await firebase("signUp", { email, password: pass, returnSecureToken: true });
  const record = { email, pass, uid: user.localId, token: user.idToken };
  created.push(record);
  return record;
}
async function cleanup(record) {
  if (!record?.token) return;
  try {
    await firebase("delete", { idToken: record.token });
    console.log(`CLEANUP Firebase identity deleted: ${record.uid}`);
  } catch (error) {
    console.error(`CLEANUP REQUIRED for Firebase UID ${record.uid}: ${error.message}`);
    throw error;
  }
}

console.log("STAGING AUTH INTEGRATION START");
const health = await api("/health", null);
assert.equal(health.response.status, 200);
assert.equal(health.data.ok, true);
console.log("PASS staging API health");

try {
  // Real Firebase identity creation -> real staging Worker session -> real D1 profile write/read.
  const member = await createIdentity();
  const before = await api("/api/v1/session", member.token);
  assert.equal(before.response.status, 200);
  assert.equal(before.data.identity?.$id, member.uid);
  assert.equal(before.data.profile, null);
  console.log("PASS Firebase signup and authenticated SANAD session");

  const username = `test_${member.uid.slice(0, 8)}`.toLowerCase();
  const saved = await api("/api/v1/me/profile", member.token, {
    method: "PUT",
    body: JSON.stringify({
      username,
      displayName: "عضو اختبار سند",
      bio: "ملف اختبار آلي مؤقت",
      city: "أم درمان",
      interests: "اختبار التسجيل",
      website: "",
      phone: "",
    }),
  });
  assert.equal(saved.response.status, 200, `Profile save failed: ${JSON.stringify(saved.data.error || saved.data)}`);
  assert.equal(saved.data.profile?.userId, member.uid);
  assert.equal(saved.data.profile?.username, username);

  const verified = await api("/api/v1/me/profile", member.token);
  assert.equal(verified.response.status, 200);
  assert.equal(verified.data.profile?.userId, member.uid);
  assert.equal(verified.data.profile?.displayName, "عضو اختبار سند");
  assert.equal(verified.data.profile?.city, "أم درمان");
  const publicProfile = await api(`/api/v1/profiles/by-username/${username}`, null);
  assert.equal(publicProfile.response.status, 200);
  assert.equal(publicProfile.data.profile?.userId, member.uid);
  console.log(`PASS D1 profile created, read back, and publicly discoverable (UID ${member.uid})`);

  const loggedIn = await firebase("signInWithPassword", {
    email: member.email, password: member.pass, returnSecureToken: true,
  });
  const loginSession = await api("/api/v1/session", loggedIn.idToken);
  assert.equal(loginSession.response.status, 200);
  assert.equal(loginSession.data.identity?.$id, member.uid);
  assert.equal(loginSession.data.profile?.userId, member.uid);
  console.log("PASS login returns the same identity with its completed profile");

  // A second real Firebase account receives an invalid profile payload; the app must not accept it.
  const failed = await createIdentity();
  const failedSession = await api("/api/v1/session", failed.token);
  assert.equal(failedSession.response.status, 200);
  assert.equal(failedSession.data.profile, null);
  const rejected = await api("/api/v1/me/profile", failed.token, {
    method: "PUT",
    body: JSON.stringify({
      username: "!invalid!", displayName: "حساب غير مكتمل",
      bio: "", city: "", interests: "", website: "", phone: "",
    }),
  });
  assert.equal(rejected.response.status, 400);
  const stillMissing = await api("/api/v1/me/profile", failed.token);
  assert.equal(stillMissing.response.status, 200);
  assert.equal(stillMissing.data.profile, null);
  console.log("PASS failed profile creation is rejected and no D1 profile is created");

  // Orphan-login guard condition: Firebase can authenticate, but SANAD has no profile.
  const orphan = await createIdentity();
  const orphanLogin = await firebase("signInWithPassword", {
    email: orphan.email, password: orphan.pass, returnSecureToken: true,
  });
  const orphanSession = await api("/api/v1/session", orphanLogin.idToken);
  assert.equal(orphanSession.response.status, 200);
  assert.equal(orphanSession.data.profile, null);
  assert.equal(Boolean(orphanSession.data.profile), false, "SANAD must reject a Firebase identity without a profile");
  console.log("PASS orphan Firebase identity is distinguishable and must be blocked by the app session gate");

  console.log("STAGING AUTH INTEGRATION PASSED");
} finally {
  for (const record of created.reverse()) await cleanup(record);
}
