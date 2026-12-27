import assert from "node:assert/strict";
import { chromium } from "playwright";

const mode = process.argv[2] || "create";
const profile = process.env.SANAD_BROWSER_PROFILE || "/tmp/sanad-kernel-browser-profile";
const context = await chromium.launchPersistentContext(profile, {
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  const page = await context.newPage();
  const browserErrors = [];
  const httpErrors = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("response", response => {
    if (response.status() >= 400) httpErrors.push({ status: response.status(), method: response.request().method(), url: response.url() });
  });
  await page.goto("http://127.0.0.1:3000/kernel-bridge", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForFunction(() => document.querySelector("#run-create")?.getAttribute("data-ready") === "true", null, { timeout: 20000 });
  await page.fill("#kernel-username", "browserkerneltest");
  await page.fill("#kernel-password", "a-long-secure-passphrase");
  if (mode === "create") {
    await page.click("#run-create");
    await page.waitForFunction(() => document.querySelector("#kernel-status")?.textContent?.includes("جارٍ تنفيذ"), null, { timeout: 5000 });
    try {
      await page.waitForFunction(() => document.querySelector("#kernel-status")?.textContent?.includes("نجح اختبار الكتابة"), null, { timeout: 45000 });
    } catch (error) {
      console.error("BROWSER_CREATE_STATUS:", await page.locator("#kernel-status").textContent().catch(() => "missing status"));
      console.error("BROWSER_CREATE_RESULTS:", await page.locator("#kernel-results").textContent().catch(() => "missing results"));
      console.error("BROWSER_PAGE_ERRORS:", browserErrors.join(" | "));
      throw error;
    }
    const items = await page.locator("#kernel-results li").allTextContents();
    assert(items.length >= 5, "browser UI did not report all create/read stages: " + items.join(" | "));
    assert.equal(browserErrors.length, 0, browserErrors.join("\n"));
    const unexpectedHttpErrors = httpErrors.filter(error => !(error.status === 401 && ((error.method === "POST" && new URL(error.url).pathname === "/v1/auth/login") || (error.method === "GET" && new URL(error.url).pathname === "/v1/auth/me"))));
    assert.equal(unexpectedHttpErrors.length, 0, "unexpected HTTP errors: " + JSON.stringify(unexpectedHttpErrors));
    console.log("BROWSER_TO_KERNEL_CREATE_READ: PASS");
    console.log(items.join("\n"));
    await page.goto("http://127.0.0.1:3000/", { waitUntil: "domcontentloaded" });
    const createdPostText = "هذا المنشور أُرسل من المتصفح إلى خادم HTTP في نواة سند.";
    for (let attempt = 0; attempt < 6; attempt += 1) {
      if (await page.getByText(createdPostText, { exact: false }).count()) break;
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(700);
    }
    await page.getByText(createdPostText, { exact: false }).waitFor({ timeout: 30000 });
    console.log("SANAD_HOME_FEED_READS_KERNEL_POSTS: PASS");
    await page.goto("http://127.0.0.1:3000/services/", { waitUntil: "domcontentloaded" });
    try {
      await page.getByText("عرض خدمة محفوظ في نواة سند", { exact: false }).waitFor({ timeout: 30000 });
    } catch (error) {
      console.error("SANAD_SERVICES_PAGE_DIAGNOSTIC:", JSON.stringify({
        body: await page.locator("body").innerText().catch(() => "body unavailable"),
        pageErrors,
        httpErrors,
      }));
      throw error;
    }
    const listingDiagnostic = await page.evaluate(async () => {
      const token = localStorage.getItem("sanad.kernel.session") || "";
      const response = await fetch("http://127.0.0.1:18080/v1/listings", { headers: token ? { Authorization: "Bearer " + token } : {} });
      return { status: response.status, body: (await response.text()).slice(0, 3000) };
    });
    console.log("SANAD_LISTINGS_API_DIAGNOSTIC:", JSON.stringify(listingDiagnostic));
    console.log("SANAD_SERVICES_PAGE_TEXT:", (await page.locator("body").innerText()).slice(0, 3000));
    console.log("SANAD_SERVICES_PAGE_READS_KERNEL_LISTINGS: PASS");
    await page.waitForTimeout(2500); // Let home-feed impression/view writes finish before the QEMU cold reboot.
  } else if (mode === "verify") {
    await page.click("#run-verify");
    await page.waitForFunction(() => document.querySelector("#kernel-status")?.textContent?.includes("جارٍ التحقق"), null, { timeout: 5000 });
    try {
      await page.waitForFunction(() => document.querySelector("#kernel-status")?.textContent?.includes("نجح اختبار استعادة"), null, { timeout: 45000 });
    } catch (error) {
      console.error("BROWSER_VERIFY_STATUS:", await page.locator("#kernel-status").textContent().catch(() => "missing status"));
      console.error("BROWSER_VERIFY_RESULTS:", await page.locator("#kernel-results").textContent().catch(() => "missing results"));
      console.error("BROWSER_PAGE_ERRORS:", browserErrors.join(" | "));
      throw error;
    }
    const items = await page.locator("#kernel-results li").allTextContents();
    assert(items.length >= 5, "browser UI did not report all recovery stages: " + items.join(" | "));
    assert.equal(browserErrors.length, 0, browserErrors.join("\n"));
    console.log("BROWSER_COLD_REBOOT_RECOVERY: PASS");
    console.log(items.join("\n"));
  } else {
    throw new Error("mode must be create or verify");
  }
  const shutdown = await fetch("http://127.0.0.1:18080/__test/shutdown");
  assert.equal(shutdown.status, 200, "kernel test server did not shut down cleanly");
  console.log("QEMU_TEST_SERVER_SHUTDOWN: PASS");
} finally {
  await context.close();
}
