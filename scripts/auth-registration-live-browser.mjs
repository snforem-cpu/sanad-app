// [browser-auth-live-test] Real Chromium signup -> real SANAD API and D1 -> logout -> login -> reload.
// The app is served from the real GitHub Pages origin so the selected SANAD API CORS policy is exercised.
// Only static assets are served from this CI build; Cloudflare Auth and SANAD API requests are real.
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const root = path.resolve("out");
const pagesOrigin = "https://snforem-cpu.github.io";
const useDeployedSite = process.env.SANAD_TEST_DEPLOYED_SITE === "true";
const appUrl = useDeployedSite
  ? pagesOrigin + "/sanad-app/?sanad-live-check=" + encodeURIComponent(process.env.GITHUB_RUN_ID || Date.now().toString())
  : pagesOrigin + "/sanad-app/";
const apiBase = (process.env.NEXT_PUBLIC_SANAD_API_URL || "https://sanad-api-staging.snforem.workers.dev").replace(/\/$/, "");
const isProductionGateway = apiBase === "https://lucky-kelpie-daa2e8.netlify.app";
assert.ok(apiBase.includes("sanad-api-staging") || apiBase === "https://sanad-api.snforem.workers.dev" || apiBase === "https://sanad-api-gateway.pages.dev" || isProductionGateway, "Use only a known SANAD staging or production API gateway");
if (!useDeployedSite) await stat(path.join(root, "index.html"));

const unique = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const email = process.env.SANAD_AUTH_TEST_EMAIL || ("sanad-live-browser-" + unique + "@example.com");
const password = "S4nAd!" + unique + "Aa";
const displayName = "عضو اختبار المتصفح الحقيقي";
console.log("BROWSER TEST EMAIL: " + email);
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
  try {
    const response = await fetch(apiBase + "/api/v1/test/cleanup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(25000),
    });
    const result = await response.json().catch(() => ({}));
    assert.equal(response.ok && result.ok, true, "Temporary SANAD test identity cleanup failed: " + JSON.stringify(result));
    if (uid) assert.equal(result.deleted, true, "The temporary account was created but was not confirmed deleted: " + JSON.stringify(result));
    console.log(uid ? "CLEANUP PASS: temporary account, sessions, username reservation and profile deleted." : "CLEANUP PASS: no temporary account was created.");
  } catch (error) {
    console.error("CLEANUP FAILURE: " + String(error?.message || error));
    if (isProductionGateway) process.exitCode = 1;
  }
}

try {
  const page = await (browser = await chromium.launch({ headless: true })).newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(35000);
  console.log("BROWSER TEST API BASE: " + apiBase);
  page.on("requestfailed", request => { if (request.url().startsWith(apiBase)) console.error("API REQUEST FAILED: " + request.method() + " " + request.url() + " " + (request.failure()?.errorText || "")); });
  page.on("response", response => { if (response.url().startsWith(apiBase)) console.log("API RESPONSE: " + response.status() + " " + response.request().method() + " " + new URL(response.url()).pathname); });
  page.on("pageerror", error => console.error("PAGE ERROR: " + error.message));

  // In deployed-site mode, navigate to the real published GitHub Pages app without
  // intercepting its HTML, JS, CSS, or assets. The default mode remains useful for
  // testing a fresh local export while keeping API traffic real.
  if (!useDeployedSite) await page.route(pagesOrigin + "/**", async route => {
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
  console.log("BROWSER STEP: " + (useDeployedSite ? "published GitHub Pages application loaded without asset interception" : "local build served under GitHub Pages origin"));
  const desktopLogin = page.getByRole("button", { name: "دخول / حساب جديد" });
  if (await desktopLogin.count()) {
    await desktopLogin.first().click();
  } else {
    await page.getByRole("button", { name: "فتح القائمة" }).click();
    await page.getByRole("button", { name: /دخول/ }).last().click();
  }
  await page.locator('[role="dialog"][aria-modal="true"]').waitFor({ timeout: 15000 }).catch(async error => {
    const diagnostic = await page.evaluate(() => ({
      buttons: Array.from(document.querySelectorAll("button")).filter(b => /دخول/.test(b.innerText)).map(b => ({ text: b.innerText, visible: !!(b.offsetWidth || b.offsetHeight) })),
      authPanelPresent: !!document.querySelector('[role="dialog"]'),
      body: document.body.innerText.slice(0, 1200),
    }));
    throw new Error("Signup dialog did not open after clicking the visible login control: " + JSON.stringify(diagnostic) + " | " + error.message);
  });
  console.log("BROWSER STEP: signup dialog opened");
  await page.getByLabel("الاسم المعروض").fill(displayName);
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.locator('input[autocomplete="new-password"]').fill(password);
  await page.locator("#sanad-policy-acceptance").check();
  console.log("BROWSER STEP: signup form completed");

  const registrationResponse = page.waitForResponse(response =>
    response.url().startsWith(apiBase) &&
    new URL(response.url()).pathname.endsWith("/api/v1/auth/register") &&
    response.request().method() === "POST"
  , { timeout: 15000 }).catch(async error => {
    const body = await page.locator("body").innerText().catch(() => "");
    throw new Error("No Cloudflare registration response. Visible page text: " + body.slice(-1200) + " | " + error.message);
  });
  await page.getByRole("button", { name: "إنشاء حسابي في سند" }).click();
  console.log("BROWSER STEP: signup submit clicked");
  const registrationHttp = await registrationResponse;
  const registered = await registrationHttp.json();
  assert.equal(registrationHttp.status(), 201, "Cloudflare Auth registration failed: " + JSON.stringify(registered));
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
  const loginModeTab = page.locator('form button[aria-pressed]').filter({ hasText: "تسجيل الدخول" });
  await loginModeTab.click();
  await page.locator('form button[aria-pressed="true"]').filter({ hasText: "تسجيل الدخول" }).waitFor();
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.locator('input[autocomplete="current-password"]').waitFor();
  await page.locator('input[autocomplete="current-password"]').fill(password);
  const loginResponsePromise = page.waitForResponse(response =>
    response.url().startsWith(apiBase) &&
    new URL(response.url()).pathname.endsWith("/api/v1/auth/login") &&
    response.request().method() === "POST",
    { timeout: 20000 }
  );
  const loginSessionResponse = page.waitForResponse(response =>
    response.url().startsWith(apiBase) &&
    new URL(response.url()).pathname.endsWith("/api/v1/session") &&
    response.status() === 200
  , { timeout: 20000 });
  await page.locator("form button").last().click();
  const loginHttp = await loginResponsePromise;
  const loginBody = await loginHttp.json();
  assert.equal(loginHttp.status(), 200, "Cloudflare login failed: " + JSON.stringify(loginBody));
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
