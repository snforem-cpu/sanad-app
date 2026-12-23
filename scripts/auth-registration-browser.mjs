// [browser-auth-test] Real Chromium UI flow; SANAD API is isolated to in-memory test responses.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const root = path.resolve("out");
await stat(path.join(root, "index.html"));
const config = await readFile("src/lib/firebase-config.public.ts", "utf8");
const apiKey = config.match(/"apiKey":"([^"]+)"/)?.[1];
assert.ok(apiKey, "Firebase public API key must be configured");

const profiles = new Map();
const tokens = new Map();
let scenario = "success";

function decodeUid(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return payload.user_id || payload.sub;
  } catch { return null; }
}
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".json": "application/json; charset=utf-8", ".woff2": "font/woff2", ".ico": "image/x-icon",
};
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    let file = path.resolve(root, "." + pathname);
    if (file === root) file = path.join(root, "index.html");
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403); res.end("Forbidden"); return;
    }
    try {
      const info = await stat(file);
      if (info.isDirectory()) file = path.join(file, "index.html");
      await stat(file);
    } catch {
      if (!path.extname(pathname)) file = path.join(root, "index.html");
      else { res.writeHead(404); res.end("Not found"); return; }
    }
    const body = await readFile(file);
    res.writeHead(200, { "content-type": mime[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(500); res.end("Static test server error");
  }
});
await new Promise(resolve => server.listen(4173, "127.0.0.1", resolve));

const browser = await chromium.launch({ headless: true });
const created = [];
const stamp = String(Date.now()) + "-" + Math.random().toString(36).slice(2, 8);
const password = "S4nAd!" + stamp + "Aa";
async function deleteIdentity(record) {
  if (!record) return;
  if (!record.token) {
    const login = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + apiKey, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: record.email, password: record.password, returnSecureToken: true }),
    });
    const loginBody = await login.json().catch(() => ({}));
    if (!login.ok) {
      if (["EMAIL_NOT_FOUND", "INVALID_LOGIN_CREDENTIALS", "USER_DISABLED"].includes(loginBody.error?.message)) return;
      throw new Error("Unable to obtain cleanup token for " + record.email + ": " + (loginBody.error?.message || login.status));
    }
    record.token = loginBody.idToken;
  }
  const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:delete?key=" + apiKey, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken: record.token }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok && !["USER_NOT_FOUND", "INVALID_ID_TOKEN", "TOKEN_EXPIRED"].includes(body.error?.message)) {
    throw new Error("Firebase cleanup failed for " + record.email + ": " + (body.error?.message || response.status));
  }
}
async function assertIdentityDeleted(record) {
  const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + apiKey, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: record.email, password: record.password, returnSecureToken: true }),
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.ok, false, "Temporary Firebase identity still exists: " + record.email);
  assert.ok(["EMAIL_NOT_FOUND", "INVALID_LOGIN_CREDENTIALS", "USER_DISABLED"].includes(body.error?.message),
    "Unexpected post-cleanup sign-in response: " + (body.error?.message || response.status));
}

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(30000);
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const auth = request.headers().authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    const uid = token ? decodeUid(token) : null;
    if (uid && token) tokens.set(uid, token);

    if (url.pathname.endsWith("/api/v1/session")) {
      if (!uid) return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "unauthenticated", message: "Sign in required" } }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ identity: { $id: uid, name: "عضو اختبار سند", email: "" }, profile: profiles.get(uid) || null }) });
    }
    if (url.pathname.endsWith("/api/v1/me/profile")) {
      if (!uid) return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "unauthenticated" } }) });
      if (request.method() === "PUT") {
        const input = request.postDataJSON();
        if (scenario === "failure") {
          return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "profile_rejected", message: "Injected browser-test profile-save failure" } }) });
        }
        const profile = { userId: uid, username: input.username, displayName: input.displayName, city: input.city || "", bio: input.bio || "" };
        profiles.set(uid, profile);
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, profile }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, profile: profiles.get(uid) || null }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, items: [], posts: [], listings: [], notifications: [], conversations: [], users: [] }) });
  });

  await page.goto("http://127.0.0.1:4173/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /دخول/ }).first().click();
  await page.getByRole("dialog").waitFor();
  const success = { email: "sanad-ui-" + stamp + "@example.com", password };
  created.push(success);
  await page.getByLabel("الاسم المعروض").fill("عضو اختبار المتصفح");
  await page.getByLabel("البريد الإلكتروني").fill(success.email);
  await page.locator('input[autocomplete="new-password"]').fill(success.password);
  await page.locator("#sanad-policy-acceptance").check();
  await page.getByRole("button", { name: "إنشاء حسابي في سند" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden", timeout: 45000 });
  await page.getByRole("button", { name: /تسجيل الخروج/ }).waitFor();
  assert.ok(tokens.size >= 1, "The browser submitted an authenticated SANAD API request");
  const successUid = [...tokens.keys()][0];
  success.token = tokens.get(successUid);
  assert.ok(profiles.has(successUid), "The signup form saved and re-read the profile through the mocked API contract");
  console.log("PASS Chromium: opened signup modal, filled fields, accepted policies, submitted, and reached authenticated UI with a verified profile.");

  await page.getByRole("button", { name: /تسجيل الخروج/ }).click();
  await page.getByRole("button", { name: /دخول/ }).first().waitFor();

  scenario = "failure";
  const failed = { email: "sanad-ui-fail-" + stamp + "@example.com", password };
  created.push(failed);
  await page.getByRole("button", { name: /دخول/ }).first().click();
  await page.getByRole("dialog").waitFor();
  await page.getByLabel("الاسم المعروض").fill("عضو اختبار فشل الحفظ");
  await page.getByLabel("البريد الإلكتروني").fill(failed.email);
  await page.locator('input[autocomplete="new-password"]').fill(failed.password);
  await page.locator("#sanad-policy-acceptance").check();
  await page.getByRole("button", { name: "إنشاء حسابي في سند" }).click();
  await page.getByRole("status").filter({ hasText: "لم يُعتمد الحساب" }).waitFor({ timeout: 45000 });
  await page.getByRole("dialog").waitFor();
  const failedUid = [...tokens.keys()].find(uid => uid !== successUid);
  assert.ok(failedUid, "Failure scenario reached SANAD with the newly created Firebase identity");
  failed.token = tokens.get(failedUid);
  assert.equal(profiles.has(failedUid), false, "Rejected profile save must not create a profile");
  await assertIdentityDeleted(failed);
  console.log("PASS Chromium: simulated profile-save rejection; UI reported rollback and Firebase sign-in confirmed the temporary identity was deleted.");

  await page.close();
  console.log("BROWSER AUTH TEST PASSED");
} finally {
  for (const record of created.reverse()) {
    try {
      await deleteIdentity(record);
      await assertIdentityDeleted(record);
      console.log("CLEANUP PASS Firebase identity removed: " + record.email);
    } catch (error) {
      console.error("CLEANUP FAILURE: " + error.message);
      throw error;
    }
  }
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
