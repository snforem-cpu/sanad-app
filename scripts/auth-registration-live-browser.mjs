// [browser-auth-live-test] Real Chromium signup -> real staging D1 -> logout -> login -> reload.
// The app is served from the real GitHub Pages origin so the staging Worker CORS policy is exercised.
// Only static assets are served from this CI build; Firebase Auth and SANAD API requests are real.
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const root = path.resolve("out");
const pagesOrigin = "https://snforem-cpu.github.io";
const appUrl = pagesOrigin + "/sanad-app/";
const apiBase = (process.env.NEXT_PUBLIC_SANAD_API_URL || "https://sanad-api-staging.snforem.workers.dev").replace(/\/$/, "");
const firebaseConfig = await readFile("src/lib/firebase-config.public.ts", "utf8");
const apiKey = firebaseConfig.match(/"apiKey":"([^"]+)"/)?.[1];
const cfToken = process.env.CLOUDFLARE_API_TOKEN;
const accountId = "ff804f3607317308e194d642c5a6caf9";
const databaseId = "c67bf4a7-880e-4cd7-9898-3d3141ea8cf9";
assert.ok(apiKey, "Firebase public API config must be present");
assert.ok(cfToken, "Cloudflare API token is required for guaranteed staging cleanup");
assert.ok(apiBase.includes("sanad-api-staging"), "This test must use the staging Worker");
await stat(path.join(root, "index.html"));

const unique = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const email = "sanad-live-browser-" + unique + "@example.com";
const password = "S4nAd!" + unique + "Aa";
const displayName = "عضو اختبار المتصفح الحقيقي";
let uid = "";
let username = "";
let browser;
let profileCreated = false;

const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".json": "application/json; charset=utf-8", ".woff2": "font/woff2", ".ico": "image/x-icon",
};

async function d1(sql, params = []) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`, {
    method: "POST",
    headers: { Authorization: "Bearer " + cfToken, "Content-Type": "application/json" },
    body: JSON.stringify({ sql, params }),
    signal: AbortSignal.timeout(30000),
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.ok && body.success, true, "Cloudflare D1 operation failed: " + JSON.stringify(body.errors || body));
  return body.result?.[0]?.results || [];
}
async function firebase(method, body) {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${method}?key=${apiKey}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(25000),
  });
  const data = await response.json().catch(() => ({}));
  assert.equal(response.ok, true, `Firebase ${method} failed: ${data.error?.message || response.status}`);
  return data;
}
async function cleanup() {
  const errors = [];
  if (uid) {
    for (const [table, column] of [["username_aliases", "user_id"], ["username_reservations", "user_id"], ["user_profiles", "user_id"]]) {
      try { await d1(`DELETE FROM ${table} WHERE ${column} = ?`, [uid]); }
      catch (error) { errors.push("D1 " + table + ": " + error.message); }
    }
    try {
      const rows = await d1("SELECT COUNT(*) AS count FROM user_profiles WHERE user_id = ?", [uid]);
      assert.equal(Number(rows[0]?.count || 0), 0, "Temporary D1 profile was not removed");
    } catch (error) { errors.push("D1 verify: " + error.message); }
  }
  try {
    const signedIn = await firebase("signInWithPassword", { email, password, returnSecureToken: true });
    await firebase("delete", { idToken: signedIn.idToken });
    console.log("CLEANUP PASS: temporary Firebase identity deleted.");
  } catch (error) {
    const message = String(error.message || error);
    if (!/EMAIL_NOT_FOUND|USER_NOT_FOUND|INVALID_LOGIN_CREDENTIALS|INVALID_ID_TOKEN/i.test(message)) errors.push("Firebase cleanup: " + message);
    else console.log("CLEANUP PASS: no temporary Firebase identity remains.");
  }
  if (errors.length) throw new Error("Temporary test data cleanup failed: " + errors.join(" | "));
  console.log("CLEANUP PASS: temporary D1 profile and username records removed.");
}

try {
  const page = await (browser = await chromium.launch({ headless: true })).newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(35000);

  // Serve the freshly built static export under the exact production Pages origin.
  // API and Firebase traffic are deliberately NOT intercepted.
  await page.route(pagesOrigin + "/**", async route => {
    const pathname = decodeURIComponent(new URL(route.request().url()).pathname);
    let relative = pathname.replace(/^\/sanad-app\/?/, "");
    if (!relative) relative = "index.html";
    let file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) && file !== path.join(root, "index.html")) {
      return route.fulfill({ status: 403, body: "Forbidden" });
    }
    try {
      const info = await stat(file);
      if (info.isDirectory()) file = path.join(file, "index.html");
      await stat(file);
    } catch {
      if (!path.extname(relative)) file = path.join(file, relative, "index.html");
      else return route.fulfill({ status: 404, body: "Not found" });
    }
    const body = await readFile(file);
    return route.fulfill({
      status: 200,
      contentType: mime[path.extname(file)] || "application/octet-stream",
      headers: { "cache-control": "no-store" },
      body,
    });
  });

  const apiResponses = [];
  page.on("response", async response => {
    if (!response.url().startsWith(apiBase)) return;
    const request = response.request();
    const authorization = request.headers()["authorization"] || "";
    if (!uid && authorization.startsWith("Bearer ")) {
      try {
        const payload = JSON.parse(Buffer.from(authorization.slice(7).split(".")[1], "base64url").toString("utf8"));
        uid = payload.user_id || payload.sub || "";
      } catch { /* Firebase token parsing is only used to make cleanup resilient. */ }
    }
    const item = { path: new URL(response.url()).pathname, method: request.method(), status: response.status(), body: null };
    try { item.body = await response.json(); } catch { /* no JSON body */ }
    apiResponses.push(item);
  });

  await page.goto(appUrl, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /دخول/ }).first().click();
  await page.getByRole("dialog").waitFor();
  await page.getByLabel("الاسم المعروض").fill(displayName);
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.locator('input[autocomplete="new-password"]').fill(password);
  await page.locator("#sanad-policy-acceptance").check();

  const createProfileResponse = page.waitForResponse(response =>
    response.url().startsWith(apiBase) &&
    new URL(response.url()).pathname.endsWith("/api/v1/me/profile") &&
    response.request().method() === "PUT" && response.status() === 200
  );
  await page.getByRole("button", { name: "إنشاء حسابي في سند" }).click();
  const savedResponse = await createProfileResponse;
  const savedBody = await savedResponse.json();
  assert.equal(savedBody.ok, true, "Real staging API must accept the profile save");
  uid = savedBody.profile?.userId || "";
  username = savedBody.profile?.username || "";
  assert.ok(uid, "The saved profile must contain the Firebase UID");
  assert.ok(username, "The saved profile must contain the assigned username");
  profileCreated = true;
  await page.getByRole("dialog").waitFor({ state: "hidden", timeout: 60000 });
  await page.getByRole("button", { name: /تسجيل الخروج/ }).waitFor();
  console.log("PASS: Chromium created a real Firebase identity and saved the profile through the live staging Worker.");

  let rows = await d1("SELECT user_id, username, display_name FROM user_profiles WHERE user_id = ?", [uid]);
  assert.equal(rows.length, 1, "The account profile must be persisted in the real staging D1 database");
  assert.equal(rows[0].username, username);
  assert.equal(rows[0].display_name, displayName);
  console.log("PASS: D1 confirms the profile and username are durably stored.");

  await page.getByRole("button", { name: /تسجيل الخروج/ }).click();
  await page.getByRole("button", { name: /دخول/ }).first().waitFor();
  const signedOut = await page.evaluate(async base => {
    const response = await fetch(base + "/api/v1/session", { cache: "no-store" });
    return response.status;
  }, apiBase);
  assert.equal(signedOut, 401, "After logout, the app must no longer present an authenticated API session");
  console.log("PASS: user signed out; unauthenticated session guard returned 401.");

  await page.getByRole("button", { name: /دخول/ }).first().click();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "تسجيل الدخول" }).first().click();
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  const loginSessionResponse = page.waitForResponse(response =>
    response.url().startsWith(apiBase) &&
    new URL(response.url()).pathname.endsWith("/api/v1/session") &&
    response.status() === 200
  );
  await page.getByRole("button", { name: "تسجيل الدخول" }).last().click();
  const sessionResponse = await loginSessionResponse;
  const sessionBody = await sessionResponse.json();
  assert.equal(sessionBody.identity?.$id, uid, "Login must restore the same Firebase identity");
  assert.equal(sessionBody.profile?.userId, uid, "Login must return the saved SANAD profile");
  await page.getByRole("dialog").waitFor({ state: "hidden", timeout: 60000 });
  await page.getByRole("button", { name: /تسجيل الخروج/ }).waitFor();
  console.log("PASS: user logged in again through the actual UI; same Firebase UID and D1 profile restored.");

  rows = await d1("SELECT user_id, username, display_name FROM user_profiles WHERE user_id = ?", [uid]);
  assert.equal(rows.length, 1, "Login must not duplicate the profile");
  assert.equal(rows[0].username, username);
  assert.equal(rows[0].display_name, displayName);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /تسجيل الخروج/ }).waitFor({ timeout: 60000 });
  const restored = await page.evaluate(async base => {
    const response = await fetch(base + "/api/v1/session", { cache: "no-store" });
    return { status: response.status, body: await response.json() };
  }, apiBase);
  assert.equal(restored.status, 200, "Reload must restore the persisted Firebase session");
  assert.equal(restored.body.identity?.$id, uid);
  assert.equal(restored.body.profile?.userId, uid);
  console.log("PASS: page reload restored the signed-in session and saved profile without re-registering.");
  console.log("LIVE BROWSER AUTH ROUNDTRIP PASSED");
} finally {
  if (browser) await browser.close();
  await cleanup();
}
