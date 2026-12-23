// [auth-production-browser-diagnostic] Real Chromium signup through production API gateway.
// The app is served under the real GitHub Pages origin and uses the production API gateway.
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
assert.ok(apiKey, "Firebase public API config must be present");
assert.ok(apiBase.includes("sanad-api-gateway.pages.dev"), "This diagnostic must use the production API gateway");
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
  try {
    const signedIn = await firebase("signInWithPassword", { email, password, returnSecureToken: true });
    await firebase("delete", { idToken: signedIn.idToken });
    console.log("CLEANUP PASS: temporary Firebase identity deleted.");
  } catch (error) {
    const message = String(error.message || error);
    if (!/EMAIL_NOT_FOUND|USER_NOT_FOUND|INVALID_LOGIN_CREDENTIALS|INVALID_ID_TOKEN/i.test(message)) throw error;
    console.log("CLEANUP PASS: no temporary Firebase identity remains.");
  }
}

try {
  const page = await (browser = await chromium.launch({ headless: true })).newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(35000);

  // Serve the freshly built static export under the exact production Pages origin.
  // Production API and Firebase traffic are deliberately NOT intercepted.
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
    const request = response.request();
    const authorization = request.headers()["authorization"] || "";
    if (!uid && authorization.startsWith("Bearer ")) {
      try {
        const payload = JSON.parse(Buffer.from(authorization.slice(7).split(".")[1], "base64url").toString("utf8"));
        uid = payload.user_id || payload.sub || "";
      } catch { /* Firebase token parsing is only used to make cleanup resilient. */ }
    }
  });

  await page.goto(appUrl, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /دخول/ }).first().click();
  await page.getByRole("dialog").waitFor();
  await page.getByLabel("الاسم المعروض").fill(displayName);
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.locator('input[autocomplete="new-password"]').fill(password);
  await page.locator("#sanad-policy-acceptance").check();

  const readbackPromise = page.waitForResponse(async response => {
    if (!response.url().startsWith(apiBase) ||
        !new URL(response.url()).pathname.endsWith("/api/v1/me/profile") ||
        response.request().method() !== "GET" || response.status() !== 200) return false;
    const data = await response.json().catch(() => ({}));
    return Boolean(data.profile?.userId);
  });
  const createProfileResponse = page.waitForResponse(response =>
    response.url().startsWith(apiBase) &&
    new URL(response.url()).pathname.endsWith("/api/v1/me/profile") &&
    response.request().method() === "PUT" && response.status() === 200
  );
  await page.getByRole("button", { name: "إنشاء حسابي في سند" }).click();
  const savedResponse = await createProfileResponse;
  const savedBody = await savedResponse.json();
  assert.equal(savedBody.ok, true, "Production API gateway must accept the profile save");
  uid = savedBody.profile?.userId || "";
  username = savedBody.profile?.username || "";
  assert.ok(uid, "The saved profile must contain the Firebase UID");
  console.log("PRODUCTION_DIAGNOSTIC_PROFILE uid=" + uid + " username=" + username);
  assert.ok(username, "The saved profile must contain the assigned username");
  const readback = await (await readbackPromise).json();
  assert.equal(readback.profile?.userId, uid, "The profile must be read back from the production D1-backed API");
  assert.equal(readback.profile?.username, username);
  assert.equal(readback.profile?.displayName, displayName, "The saved display name must persist.");
  const publicProfile = await page.evaluate(async ({ base, name }) => {
    const response = await fetch(base + "/api/v1/profiles/by-username/" + encodeURIComponent(name), { cache: "no-store" });
    return { status: response.status, body: await response.json() };
  }, { base: apiBase, name: username });
  assert.equal(publicProfile.status, 200, "The saved profile must be publicly discoverable");
  assert.equal(publicProfile.body.profile?.userId, uid);
  await page.getByRole("dialog").waitFor({ state: "hidden", timeout: 60000 });
  await page.getByRole("button", { name: /تسجيل الخروج/ }).waitFor();
  console.log("PASS: Chromium created a real Firebase identity; the production API gateway saved the profile and read it back from D1.");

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

  const restoredSessionResponse = page.waitForResponse(response =>
    response.url().startsWith(apiBase) &&
    new URL(response.url()).pathname.endsWith("/api/v1/session") &&
    response.status() === 200
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /تسجيل الخروج/ }).waitFor({ timeout: 60000 });
  const restored = await (await restoredSessionResponse).json();
  assert.equal(restored.identity?.$id, uid, "Reload must restore the same Firebase identity");
  assert.equal(restored.profile?.userId, uid, "Reload must restore the saved SANAD profile");
  console.log("PASS: page reload restored the signed-in session and saved profile without re-registering.");
  console.log("PRODUCTION BROWSER AUTH ROUNDTRIP PASSED");
} finally {
  if (browser) await browser.close();
  await cleanup();
}
