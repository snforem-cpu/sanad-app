import test from "node:test";
import assert from "node:assert/strict";
import { createSanadApiClient, SanadApiError } from "../src/lib/sanad-api.ts";

test("API client attaches the Nhost bearer token without exposing it in the URL", async () => {
  let captured;
  const client = createSanadApiClient({
    baseUrl: "https://api.example",
    getAccessToken: async () => "nhost-access-token",
    fetcher: async (url, init) => {
      captured = { url: String(url), init };
      return Response.json({ ok: true });
    },
  });
  const result = await client.session();
  assert.equal(result.ok, true);
  assert.equal(new URL(captured.url).pathname, "/api");
  assert.equal(new URL(captured.url).searchParams.get("path"), "/api/v1/session");
  assert.equal(captured.init.headers.get("Authorization"), "Bearer nhost-access-token");
  assert.equal(captured.url.includes("nhost-access-token"), false);
});

test("API client uses no-store and omits cookie credentials", async () => {
  let captured;
  const client = createSanadApiClient({
    baseUrl: "https://api.example",
    fetcher: async (_url, init) => { captured = init; return Response.json({ ok: true }); },
  });
  await client.session();
  assert.equal(captured.cache, "no-store");
  assert.equal(captured.credentials, "omit");
});

test("public profile routes encode user ids and usernames safely", async () => {
  const urls = [];
  const client = createSanadApiClient({
    baseUrl: "https://api.example/",
    fetcher: async url => { urls.push(String(url)); return Response.json({ ok: true }); },
  });
  await client.getProfile("user/one");
  await client.getProfileByUsername("@member one");
  await client.checkUsername("member&other");
  assert.deepEqual(urls.map(value => new URL(value).searchParams.get("path")), [
    "/api/v1/profiles/user%2Fone",
    "/api/v1/profiles/by-username/%40member%20one",
    "/api/v1/profiles/username-availability?username=member%26other",
  ]);
});

test("profile update sends JSON and the idempotency key header", async () => {
  let captured;
  const client = createSanadApiClient({
    baseUrl: "https://api.example",
    fetcher: async (url, init) => { captured = { url: String(url), init }; return Response.json({ ok: true }); },
  });
  await client.updateProfile({ username: "member_one" }, "request-123");
  assert.equal(new URL(captured.url).pathname, "/api");
  assert.equal(new URL(captured.url).searchParams.get("path"), "/api/v1/me/profile");
  assert.equal(captured.init.method, "PUT");
  assert.equal(captured.init.headers.get("Content-Type"), "application/json");
  assert.equal(captured.init.headers.get("Idempotency-Key"), "request-123");
  assert.deepEqual(JSON.parse(captured.init.body), { username: "member_one" });
});

test("API errors preserve server status and stable error codes", async () => {
  const client = createSanadApiClient({
    baseUrl: "https://api.example",
    fetcher: async () => Response.json({ ok: false, error: { code: "username_taken", message: "الاسم مستخدم" } }, { status: 409 }),
  });
  await assert.rejects(() => client.updateProfile({ username: "taken" }), error => {
    assert.ok(error instanceof SanadApiError);
    assert.equal(error.status, 409);
    assert.equal(error.code, "username_taken");
    assert.equal(error.message, "الاسم مستخدم");
    return true;
  });
});

test("API client maps network failures to a stable retryable error", async () => {
  const client = createSanadApiClient({
    baseUrl: "https://api.example",
    fetcher: async () => { throw new Error("offline"); },
  });
  await assert.rejects(() => client.session(), error => error.code === "network_error" && error.status === 0);
});

test("API client rejects missing or insecure configuration before sending a token", async () => {
  let called = false;
  const getAccessToken = async () => { called = true; return "secret"; };
  const missing = createSanadApiClient({ baseUrl: "", getAccessToken, fetcher: async () => Response.json({}) });
  await assert.rejects(() => missing.session(), error => error.code === "api_not_configured");
  const insecure = createSanadApiClient({ baseUrl: "http://api.example", getAccessToken, fetcher: async () => Response.json({}) });
  await assert.rejects(() => insecure.session(), error => error.code === "invalid_api_url");
  assert.equal(called, false);
});

test("localhost HTTP is allowed for local development only", async () => {
  let url;
  const client = createSanadApiClient({
    baseUrl: "http://localhost:8787",
    fetcher: async input => { url = String(input); return Response.json({ ok: true }); },
  });
  await client.session();
  assert.equal(new URL(url).pathname, "/api");
  assert.equal(new URL(url).searchParams.get("path"), "/api/v1/session");
});

test("API client preserves a caller-supplied content type and custom headers", async () => {
  let captured;
  const client = createSanadApiClient({
    baseUrl: "https://api.example",
    fetcher: async (_url, init) => { captured = init; return Response.json({ ok: true }); },
  });
  await client.request("/upload", {
    method: "POST",
    headers: { "Content-Type": "image/png", "X-Upload-Mode": "signed" },
    body: new Uint8Array([1,2,3]),
  });
  assert.equal(captured.headers.get("Content-Type"), "image/png");
  assert.equal(captured.headers.get("X-Upload-Mode"), "signed");
});


test("signed B2 uploads never receive the Firebase bearer token", async () => {
  let captured;
  let tokenCalls = 0;
  const file = new Blob(["image-bytes"], { type: "image/png" });
  const signedUrl = "https://s3.eu-central-003.backblazeb2.com/sanad-community-media/test.png?X-Amz-Signature=example";
  const client = createSanadApiClient({
    baseUrl: "https://api.example",
    getAccessToken: async () => { tokenCalls += 1; return "firebase-id-token"; },
    fetcher: async (url, init) => {
      captured = { url: String(url), init };
      return new Response(null, { status: 200 });
    },
  });
  await client.uploadMedia(signedUrl, file);
  assert.equal(captured.url, signedUrl);
  assert.equal(captured.init.method, "PUT");
  assert.equal(new Headers(captured.init.headers).get("Content-Type"), "image/png");
  assert.equal(new Headers(captured.init.headers).get("Authorization"), null);
  assert.equal(captured.init.credentials, "omit");
  assert.equal(captured.init.body, file);
  assert.equal(tokenCalls, 0);
});

test("signed B2 uploads reject insecure or malformed URLs", async () => {
  let called = false;
  const client = createSanadApiClient({
    baseUrl: "https://api.example",
    fetcher: async () => { called = true; return new Response(null, { status: 200 }); },
  });
  await assert.rejects(() => client.uploadMedia("http://example.com/upload", new Blob(["x"])), error => error.code === "invalid_upload_url");
  await assert.rejects(() => client.uploadMedia("/relative-upload", new Blob(["x"])), error => error.code === "invalid_upload_url");
  assert.equal(called, false);
});


test("read-only requests fail over to the direct Worker after a gateway network failure", async () => {
  const urls = [];
  const client = createSanadApiClient({
    baseUrl: "https://gateway.example",
    fallbackBaseUrls: ["https://worker.example"],
    fetcher: async url => {
      urls.push(String(url));
      if (String(url).startsWith("https://gateway.example")) throw new Error("gateway unreachable");
      return Response.json({ ok: true });
    },
  });
  const result = await client.health();
  assert.equal(result.ok, true);
  assert.deepEqual(urls, ["https://gateway.example/health", "https://worker.example/health"]);
  // Once a read succeeds, subsequent safe reads use the reachable origin first.
  await client.session();
  assert.equal(new URL(urls[2]).pathname, "/api");
  assert.equal(new URL(urls[2]).searchParams.get("path"), "/api/v1/session");
});

test("mutating requests are never replayed to a fallback origin", async () => {
  const urls = [];
  const client = createSanadApiClient({
    baseUrl: "https://gateway.example",
    fallbackBaseUrls: ["https://worker.example"],
    fetcher: async url => { urls.push(String(url)); throw new Error("gateway unreachable"); },
  });
  await assert.rejects(() => client.request("/api/v1/me/profile", { method: "PUT", body: "{}" }), error => error.code === "network_error");
  assert.equal(urls.length, 1);
  assert.equal(new URL(urls[0]).pathname, "/api");
  assert.equal(new URL(urls[0]).searchParams.get("path"), "/api/v1/me/profile");
});
