import test from "node:test";
import assert from "node:assert/strict";
import { createFirebaseJwksFetcher } from "../backend/worker/src/firebase-jwks-cache.js";

function mockDb(initial = null) {
  let row = initial;
  return {
    get row() { return row; },
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() { return row; },
            async run() {
              if (sql.startsWith("INSERT INTO firebase_jwks_cache")) {
                row = { cache_key: params[0], keys_json: params[1], fetched_at: params[2], expires_at: params[3] };
              }
              return { success: true };
            },
          };
        },
      };
    },
  };
}

const jwks = [{ kid: "test-key", kty: "RSA", alg: "RS256", use: "sig", n: "abc", e: "AQAB" }];
const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
const past = new Date(Date.now() - 60 * 1000).toISOString();

test("Firebase signing keys are served from the shared D1 cache without contacting Google", async () => {
  const db = mockDb({ cache_key: "firebase-securetoken", keys_json: JSON.stringify(jwks), fetched_at: new Date().toISOString(), expires_at: future });
  let calls = 0;
  const fetcher = createFirebaseJwksFetcher(db, async () => { calls += 1; throw new Error("should-not-fetch"); });
  const response = await fetcher();
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).keys, jwks);
  assert.equal(calls, 0);
});

test("expired Firebase signing keys remain available if Google's endpoint is unreachable", async () => {
  const db = mockDb({ cache_key: "firebase-securetoken", keys_json: JSON.stringify(jwks), fetched_at: past, expires_at: past });
  const fetcher = createFirebaseJwksFetcher(db, async () => { throw new Error("offline"); });
  const response = await fetcher();
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).keys, jwks);
  assert.match(response.headers.get("cache-control"), /max-age=60/);
});

test("fresh Firebase signing keys are persisted in D1 after a successful upstream refresh", async () => {
  const db = mockDb();
  const fetcher = createFirebaseJwksFetcher(db, async () => new Response(JSON.stringify({ keys: jwks }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" },
  }));
  const response = await fetcher();
  assert.deepEqual((await response.json()).keys, jwks);
  assert.equal(db.row.cache_key, "firebase-securetoken");
  assert.deepEqual(JSON.parse(db.row.keys_json), jwks);
  assert.ok(Date.parse(db.row.expires_at) > Date.now());
});
