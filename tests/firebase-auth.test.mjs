import test from "node:test";
import assert from "node:assert/strict";
import {
  verifyFirebaseIdToken,
  resetFirebaseJwksCacheForTests,
} from "../backend/worker/src/auth.js";
import { createFirebaseJwksFetcher } from "../backend/worker/src/firebase-jwks-cache.js";

const PROJECT = "sanad-test-project";
const NOW = 1_800_000_000_000;
const keyPair = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: "SHA-256" },
  true,
  ["sign","verify"],
);
const publicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
publicJwk.kid = "sanad-test-key";
publicJwk.alg = "RS256";
publicJwk.use = "sig";

const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
async function token(payloadOverrides = {}, signingKey = keyPair.privateKey) {
  const header = encode({ alg: "RS256", typ: "JWT", kid: "sanad-test-key" });
  const payload = encode({
    aud: PROJECT,
    iss: "https://securetoken.google.com/" + PROJECT,
    sub: "firebase-user-1",
    user_id: "firebase-user-1",
    email: "member@example.test",
    name: "SANAD Member",
    email_verified: true,
    exp: Math.floor(NOW / 1000) + 3600,
    iat: Math.floor(NOW / 1000) - 60,
    auth_time: Math.floor(NOW / 1000) - 120,
    ...payloadOverrides,
  });
  const content = header + "." + payload;
  const signature = await crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    signingKey,
    new TextEncoder().encode(content),
  );
  return content + "." + Buffer.from(signature).toString("base64url");
}
const fetchJwks = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
  status: 200,
  headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" },
});
const verify = (jwt, options = {}) => verifyFirebaseIdToken(jwt, PROJECT, {
  now: NOW,
  fetcher: fetchJwks,
  ...options,
});

test("Firebase ID token verifies and returns the trusted identity claims", async () => {
  resetFirebaseJwksCacheForTests();
  const result = await verify(await token());
  assert.equal(result.ok, true);
  assert.deepEqual(result.identity, {
    uid: "firebase-user-1",
    email: "member@example.test",
    name: "SANAD Member",
    emailVerified: true,
    authTime: Math.floor(NOW / 1000) - 120,
  });
});

test("Firebase token requires the configured audience and issuer", async () => {
  resetFirebaseJwksCacheForTests();
  assert.equal((await verify(await token({ aud: "other-project" }))).reason, "invalid_token");
  assert.equal((await verify(await token({ iss: "https://securetoken.google.com/other" }))).reason, "invalid_token");
});

test("Firebase token rejects expired and future-issued claims", async () => {
  resetFirebaseJwksCacheForTests();
  assert.equal((await verify(await token({ exp: Math.floor(NOW / 1000) - 1 }))).reason, "invalid_token");
  assert.equal((await verify(await token({ iat: Math.floor(NOW / 1000) + 301 }))).reason, "invalid_token");
  assert.equal((await verify(await token({ auth_time: Math.floor(NOW / 1000) + 301 }))).reason, "invalid_token");
});

test("Firebase token requires numeric exp, iat and auth_time claims", async () => {
  resetFirebaseJwksCacheForTests();
  assert.equal((await verify(await token({ exp: undefined }))).reason, "invalid_token");
  assert.equal((await verify(await token({ iat: undefined }))).reason, "invalid_token");
  assert.equal((await verify(await token({ auth_time: undefined }))).reason, "invalid_token");
});

test("Firebase token rejects invalid UID and mismatched user_id", async () => {
  resetFirebaseJwksCacheForTests();
  assert.equal((await verify(await token({ sub: "" }))).reason, "invalid_token");
  assert.equal((await verify(await token({ user_id: "another-user" }))).reason, "invalid_token");
});

test("Firebase token rejects an altered signature", async () => {
  resetFirebaseJwksCacheForTests();
  const jwt = await token();
  const parts = jwt.split(".");
  parts[2] = (parts[2][0] === "a" ? "b" : "a") + parts[2].slice(1);
  assert.equal((await verify(parts.join("."))).reason, "invalid_token");
});

test("Firebase token rejects malformed and oversized bearer values", async () => {
  resetFirebaseJwksCacheForTests();
  assert.equal((await verify("bad")).reason, "invalid_token");
  assert.equal((await verify("x".repeat(8193))).reason, "invalid_token");
});

test("missing Firebase project configuration is distinguished from invalid credentials", async () => {
  assert.equal((await verifyFirebaseIdToken("a.b.c", "", { now: NOW, fetcher: fetchJwks })).reason, "not_configured");
});

test("Firebase JWKS network failure is reported as provider unavailable", async () => {
  resetFirebaseJwksCacheForTests();
  const result = await verify(await token(), { fetcher: async () => { throw new Error("offline"); } });
  assert.equal(result.reason, "provider_unavailable");
});


test("Firebase ID token verifies from shared D1 JWKS cache when Google is unreachable", async () => {
  resetFirebaseJwksCacheForTests();
  const dbRow = {
    cache_key: "firebase-securetoken",
    keys_json: JSON.stringify([publicJwk]),
    fetched_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
  const db = {
    prepare() {
      return {
        bind() {
          return { first: async () => dbRow };
        },
      };
    },
  };
  let upstreamCalls = 0;
  const fetcher = createFirebaseJwksFetcher(db, async () => {
    upstreamCalls += 1;
    throw new Error("Google JWKS endpoint unavailable");
  });
  const result = await verifyFirebaseIdToken(await token(), PROJECT, { now: NOW, fetcher });
  assert.equal(result.ok, true);
  assert.equal(result.identity.uid, "firebase-user-1");
  assert.equal(upstreamCalls, 0);
});

test("Firebase JWKS is cached until its advertised max-age expires", async () => {
  resetFirebaseJwksCacheForTests();
  let calls = 0;
  const fetcher = async () => { calls += 1; return fetchJwks(); };
  const jwt = await token();
  await verifyFirebaseIdToken(jwt, PROJECT, { now: NOW, fetcher });
  await verifyFirebaseIdToken(jwt, PROJECT, { now: NOW + 1000, fetcher });
  assert.equal(calls, 1);
  await verifyFirebaseIdToken(jwt, PROJECT, { now: NOW + 3_700_000, fetcher });
  assert.equal(calls, 2);
});
