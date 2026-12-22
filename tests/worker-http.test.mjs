import test from "node:test";
import assert from "node:assert/strict";
import {
  parseAllowedOrigins,
  buildCorsHeaders,
  jsonResponse,
  errorResponse,
  bearerToken,
} from "../backend/worker/src/http.js";

test("allowed origins are parsed exactly and empty entries are ignored", () => {
  assert.deepEqual(parseAllowedOrigins("https://a.example, https://b.example,, "), ["https://a.example","https://b.example"]);
});

test("CORS reflects only an explicitly allowed origin", () => {
  const headers = buildCorsHeaders("https://snforem-cpu.github.io", ["https://snforem-cpu.github.io"]);
  assert.equal(headers.get("Access-Control-Allow-Origin"), "https://snforem-cpu.github.io");
  assert.equal(headers.get("Vary"), "Origin");
  assert.equal(headers.get("Access-Control-Allow-Credentials"), null);
});

test("CORS does not allow wildcard or unlisted origins", () => {
  const headers = buildCorsHeaders("https://evil.example", ["https://snforem-cpu.github.io"]);
  assert.equal(headers.get("Access-Control-Allow-Origin"), null);
  assert.notEqual(headers.get("Access-Control-Allow-Origin"), "*");
});

test("JSON responses are no-store and preserve structured status", async () => {
  const response = jsonResponse({ ok: true }, 201);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Content-Type"), "application/json; charset=utf-8");
  assert.deepEqual(await response.json(), { ok: true });
});

test("errors use a stable code and Arabic-safe message field", async () => {
  const response = errorResponse("invalid_input","بيانات غير صالحة",400);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { ok: false, error: { code: "invalid_input", message: "بيانات غير صالحة" } });
});

test("bearer token parsing rejects missing or malformed authorization headers", () => {
  assert.equal(bearerToken(new Request("https://api.example/")), "");
  assert.equal(bearerToken(new Request("https://api.example/", { headers: { Authorization: "Basic abc" } })), "");
  assert.equal(bearerToken(new Request("https://api.example/", { headers: { Authorization: "Bearer abc.def" } })), "abc.def");
});
