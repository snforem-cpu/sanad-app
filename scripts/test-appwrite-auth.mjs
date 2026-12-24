import crypto from "node:crypto";

const endpoint = process.env.APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b2d2fbc00318dc7526e";
const apiKey = process.env.APPWRITE_API_KEY;
if (!apiKey) throw new Error("APPWRITE_API_KEY is required.");

const projectHeaders = {
  "X-Appwrite-Project": projectId,
  "Content-Type": "application/json",
};
const adminHeaders = { ...projectHeaders, "X-Appwrite-Key": apiKey };

const cleanupProbe = await fetch(`${endpoint}/users/sanad-auth-cleanup-probe`, {
  method: "DELETE",
  headers: adminHeaders,
});
if (cleanupProbe.status !== 404) {
  throw new Error(`Safe cleanup preflight failed (HTTP ${cleanupProbe.status}); no test account was created.`);
}

const userId = crypto.randomUUID().replaceAll("-", "");
const email = `sanad-restore-check-${Date.now()}@example.com`;
const password = crypto.randomBytes(24).toString("base64url") + "aA1!";
let created = false;
let sessionCreated = false;

try {
  const create = await fetch(`${endpoint}/account`, {
    method: "POST",
    headers: projectHeaders,
    body: JSON.stringify({ userId, email, password, name: "SANAD temporary verification" }),
  });
  if (!create.ok) {
    const detail = await create.json().catch(() => ({}));
    throw new Error(`Account registration failed (HTTP ${create.status}, ${detail.type || "unknown"}).`);
  }
  created = true;

  const login = await fetch(`${endpoint}/account/sessions/email`, {
    method: "POST",
    headers: projectHeaders,
    body: JSON.stringify({ email, password }),
  });
  if (!login.ok) {
    const detail = await login.json().catch(() => ({}));
    throw new Error(`Login after registration failed (HTTP ${login.status}, ${detail.type || "unknown"}).`);
  }
  sessionCreated = true;
} finally {
  if (created) {
    const remove = await fetch(`${endpoint}/users/${encodeURIComponent(userId)}`, {
      method: "DELETE",
      headers: adminHeaders,
    });
    if (!remove.ok && remove.status !== 404) {
      throw new Error(`Temporary test account cleanup failed (HTTP ${remove.status}); manual cleanup is required.`);
    }
  }
}

if (!created || !sessionCreated) throw new Error("Registration/session verification did not complete.");
console.log("PASS: Appwrite account registration succeeded.");
console.log("PASS: Email/password login immediately after registration succeeded.");
console.log("PASS: Temporary verification account was deleted.");
