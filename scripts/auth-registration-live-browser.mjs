// [browser-auth-live-test] Real Chromium signup -> real SANAD API and D1 -> logout -> login -> reload.
// The app is served from the real GitHub Pages origin so the selected SANAD API CORS policy is exercised.
// Only static assets are served from this CI build; Cloudflare Auth and SANAD API requests are real.
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const root = path.resolve("out");
const pagesOrigin = "https://snforem-cpu.github.io";
const appUrl = pagesOrigin + "/sanad-app/";
const apiBase = (process.env.NEXT_PUBLIC_SANAD_API_URL || "https://sanad-api-staging.snforem.workers.dev").replace(/\/$/, "");
assert.ok(apiBase.includes("sanad-api-staging") || apiBase.includes("sanad-api-gateway.pages.dev"), "Use only the known staging Worker or production Pages gateway");
await stat(path.join(root, "index.html"));

const unique = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const email = "sanad-live-browser-" + unique + "@example.com";
const password = "S4nAd!" + unique + "Aa";
const displayName = "عضو اختبار المتصفح الحقيقي";
let uid = "";
let username = "";
let browser;

const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".json": "application/json; charset=utf-8", ".woff2": "font/woff2", ".ico": "image/x-icon",
};

async function cleanup() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID || "ff804f3607317308e194d642c5a6caf9";
  const database = "c67bf4a7-880e-4cd7-9898-3d3141ea8cf9";
  if (!token) throw new Error("Cloudflare API token is required to clean the temporary staging account.");
  const sql = [
    { sql: "DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM auth_users WHERE email = ?)", params: [email] },
    { sql: "DELETE FROM username_aliases WHERE user_id IN (SELECT id FROM auth_users WHERE email = ?)", params: [email] },
    { sql: "DELETE FROM username_reservations WHERE user_id IN (SELECT id FROM auth_users WHERE email = ?)", params: [email] },
    { sql: "DELETE FROM user_profiles WHERE user_id IN (SELECT id FROM auth_users WHERE email = ?)", params: [email] },
    { sql: "DELETE FROM auth_users WHERE email = ?", params: [email] },
  ];
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}/query`, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ batch: sql }),
    signal: AbortSignal.timeout(25000),
  });
  const result = await response.json().catch(() => ({}));
  assert.equal(response.ok && result.success, true, "Temporary Cloudflare staging identity cleanup failed.");
  console.log("CLEANUP PASS: temporary Cloudflare account, session and profile deleted.");
}

try {
  const page = await (browser = await chromium.launch({ headless: true })).newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(35000);

  // Serve the freshly built static export under the exact production Pages origin.
  // API and Cloudflare traffic are deliberately NOT intercepted.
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

  page.on("response", async response => {
    if (!response.url().startsWith(apiBase)) return;
    const pathname = new URL(response.url()).pathname;
    if (pathname.endsWith("/api/v1/auth/register") && response.status() === 201) {
      try {
        const data = await response.json();
        uid = data.identity?.$id || "";
        username = data.profile?.username || "";
      } catch { /* Assertions below report missing identity data. */ }
    }
  });

  await page.goto(appUrl, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /دخول/ }).first().click();
  await page.getByRole("dialog").waitFor();
  await page.getByLabel("الاسم المعروض").fill(displayName);
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.locator('input[autocomplete="new-password"]').fill(password);
  await page.locator("#sanad-policy-acceptance").check();

  const registrationResponse = page.waitForResponse(response =>
    response.url().startsWith(apiBase) &&
    new URL(response.url()).pathname.endsWith("/api/v1/auth/register") &&
    response.request().method() === "POST" && response.status() === 201
  );
  await page.getByRole("button", { name: "إنشاء حسابي في سند" }).click();
  const registered = await (await registrationResponse).json();
  assert.equal(registered.ok, true, "Cloudflare Auth must create the account");
  assert.ok(registered.token, "Cloudflare Auth must return a session token");
  uid = registered.identity?.$id || "";
  username = registered.profile?.username || "";
  assert.ok(uid, "The Cloudflare account must contain a stable identity");
  assert.ok(username, "The SANAD profile must contain the assigned username");
  const publicProfile = await page.evaluate(async ({ base, name }) => {
    const response = await fetch(base + "/api/v1/profiles/by-username/" + encodeURIComponent(name), { cache: "no-store" });
    return { status: response.status, body: await response.json() };
  }, { base: apiBase, name: username });
  assert.equal(publicProfile.status, 200, "The saved profile must be publicly discoverable");
  assert.equal(publicProfile.body.profile?.userId, uid);
  await page.getByRole("dialog").waitFor({ state: "hidden", timeout: 60000 });
  await page.getByRole("button", { name: /تسجيل الخروج/ }).waitFor();
  console.log("PASS: Chromium created a real Cloudflare account; the staging Worker saved the profile and read it back from D1.");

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
  assert.equal(sessionBody.identity?.$id, uid, "Login must restore the same Cloudflare identity");
  assert.equal(sessionBody.profile?.userId, uid, "Login must return the saved SANAD profile");
  await page.getByRole("dialog").waitFor({ state: "hidden", timeout: 60000 });
  await page.getByRole("button", { name: /تسجيل الخروج/ }).waitFor();
  console.log("PASS: user logged in again through the actual UI; same Cloudflare identity and D1 profile restored.");

  const restoredSessionResponse = page.waitForResponse(response =>
    response.url().startsWith(apiBase) &&
    new URL(response.url()).pathname.endsWith("/api/v1/session") &&
    response.status() === 200
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /تسجيل الخروج/ }).waitFor({ timeout: 60000 });
  const restored = await (await restoredSessionResponse).json();
  assert.equal(restored.identity?.$id, uid, "Reload must restore the same Cloudflare identity");
  assert.equal(restored.profile?.userId, uid, "Reload must restore the saved SANAD profile");
  console.log("PASS: page reload restored the signed-in session and saved profile without re-registering.");
  console.log("LIVE BROWSER AUTH ROUNDTRIP PASSED");
} finally {
  if (browser) await browser.close();
  await cleanup();
}
