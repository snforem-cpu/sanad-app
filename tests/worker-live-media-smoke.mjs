import assert from "node:assert/strict";

const base = process.env.SANAD_WORKER_API_BASE || "https://sanad-api.snforem.workers.dev";
const origin = "https://snforem-cpu.github.io";
const suffix = Date.now().toString(36).replace(/[^a-z0-9]/g, "");
const email = "sanad-live-browser-" + suffix + "@example.com";
const password = "Sanad-worker-smoke-" + suffix + "-pass";
let token = "";
let shadowPostId = "";
let failure = null;

async function call(path, { method = "GET", body, auth = true, headers = {} } = {}) {
  const requestHeaders = { Origin: origin, ...headers };
  if (auth && token) requestHeaders.Authorization = "Bearer " + token;
  if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
  const response = await fetch(base + path, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { throw new Error("Non-JSON response from " + path + ": " + text.slice(0, 300)); }
  if (!response.ok) throw new Error(path + " returned " + response.status + ": " + JSON.stringify(data).slice(0, 700));
  return data;
}

try {
  const health = await call("/health", { auth: false });
  assert.equal(health.service, "sanad-api");
  console.log("WORKER_HEALTH: PASS");

  const registered = await call("/api/v1/auth/register", {
    method: "POST", auth: false,
    body: { email, password, displayName: "SANAD media smoke test" },
  });
  assert.equal(registered.ok, true);
  token = registered.token;
  assert.ok(token && token.length >= 40);
  console.log("WORKER_TEST_ACCOUNT: PASS");

  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8l8AAAAASUVORK5CYII=", "base64");
  const intent = await call("/api/v1/media/upload-intents", {
    method: "POST",
    body: { purpose: "post", contentType: "image/png", sizeBytes: png.byteLength },
  });
  assert.ok(intent.intentId && intent.uploadUrl);
  const preflight = await fetch(intent.uploadUrl, { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization,content-type" } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  console.log("WORKER_PAGES_CORS_PREFLIGHT: PASS");
  const uploaded = await fetch(intent.uploadUrl, {
    method: "PUT",
    headers: { Origin: origin, Authorization: "Bearer " + token, "Content-Type": "image/png" },
    body: png,
  });
  const uploadText = await uploaded.text();
  assert.equal(uploaded.status, 200, "media upload failed: " + uploadText.slice(0, 500));
  assert.equal(JSON.parse(uploadText).uploaded, true);
  console.log("B2_BINARY_UPLOAD: PASS");

  const created = await call("/api/v1/social/posts", {
    method: "POST",
    body: { body: "", mediaIntentIds: [intent.intentId] },
  });
  const post = created.post;
  assert.ok(post?.$id);
  shadowPostId = post.$id;
  const keys = JSON.parse(post.mediaKeys || "[]");
  assert.equal(keys.length, 1);
  console.log("B2_MEDIA_ATTACHMENT: PASS");

  const view = await call("/api/v1/media/view?key=" + encodeURIComponent(keys[0]), { auth: false });
  assert.ok(view.url);
  const imageResponse = await fetch(view.url);
  assert.equal(imageResponse.status, 200);
  const downloaded = Buffer.from(await imageResponse.arrayBuffer());
  assert.deepEqual(downloaded.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  console.log("B2_SIGNED_MEDIA_READ: PASS");

  const deleted = await call("/api/v1/social/posts/" + encodeURIComponent(shadowPostId), { method: "DELETE" });
  assert.equal(deleted.deleted, true);
  shadowPostId = "";
  console.log("B2_MEDIA_DELETE: PASS");
} catch (error) {
  failure = error;
} finally {
  if (shadowPostId && token) {
    try { await call("/api/v1/social/posts/" + encodeURIComponent(shadowPostId), { method: "DELETE" }); }
    catch (error) { console.error("MEDIA_SMOKE_POST_CLEANUP_FAILED:", String(error)); }
  }
  if (token) {
    try { await call("/api/v1/auth/logout", { method: "POST", body: {} }); }
    catch (error) { console.error("MEDIA_SMOKE_LOGOUT_FAILED:", String(error)); }
  }
  try {
    await call("/api/v1/test/cleanup", { method: "POST", auth: false, body: { email } });
    console.log("WORKER_TEST_ACCOUNT_CLEANUP: PASS");
  } catch (error) {
    console.error("MEDIA_SMOKE_ACCOUNT_CLEANUP_FAILED:", String(error));
    failure ||= error;
  }
}
if (failure) throw failure;
