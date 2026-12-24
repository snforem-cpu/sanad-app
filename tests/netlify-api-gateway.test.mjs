import test from "node:test";
import assert from "node:assert/strict";
import handler from "../netlify/functions/api.mjs";

test("forwards health requests to the existing Worker and preserves JSON responses", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async request => {
    captured = request;
    return Response.json({ ok: true, service: "sanad-api" }, {
      status: 200,
      headers: { "Access-Control-Allow-Origin": "https://snforem-cpu.github.io" },
    });
  };
  try {
    const response = await handler(new Request("https://sanad-relay.example/.netlify/functions/api/health", {
      headers: { Origin: "https://snforem-cpu.github.io" },
    }));
    assert.equal(captured.url, "https://sanad-api.snforem.workers.dev/health");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-sANAD-api-gateway") || response.headers.get("X-SANAD-API-GATEWAY"), "netlify");
    assert.deepEqual(await response.json(), { ok: true, service: "sanad-api" });
    assert.equal(response.headers.get("access-control-allow-origin"), "https://snforem-cpu.github.io");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("preserves API path, query, bearer token, method, and JSON body", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async request => {
    captured = request;
    return Response.json({ ok: true }, { status: 201 });
  };
  try {
    const response = await handler(new Request(
      "https://sanad-relay.example/.netlify/functions/api/api/v1/auth/register?source=mobile",
      {
        method: "POST",
        headers: {
          Origin: "https://snforem-cpu.github.io",
          Authorization: "Bearer test-session-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email: "member@example.com", displayName: "Member" }),
      },
    ));
    assert.equal(captured.url, "https://sanad-api.snforem.workers.dev/api/v1/auth/register?source=mobile");
    assert.equal(captured.method, "POST");
    assert.equal(captured.headers.get("authorization"), "Bearer test-session-token");
    assert.deepEqual(await captured.json(), { email: "member@example.com", displayName: "Member" });
    assert.equal(response.status, 201);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects paths outside SANAD health and API routes", async () => {
  const response = await handler(new Request("https://sanad-relay.example/.netlify/functions/api/private"));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, "not_found");
});
