import test from "node:test";
import assert from "node:assert/strict";
import {
  safeEqual,
  signAdminToken,
  verifyAdminToken,
} from "../functions/_shared/message-push/admin-session-rules.js";

const SECRET = "test-only-session-secret";
const NOW = 1_800_000_000_000;

test("admin session token verifies with the correct HMAC secret and future expiry", () => {
  const token = signAdminToken({ role: "admin", exp: NOW + 60_000 }, SECRET);
  assert.equal(verifyAdminToken(token, SECRET, NOW), true);
});

test("admin session token rejects expired sessions", () => {
  const token = signAdminToken({ role: "admin", exp: NOW }, SECRET);
  assert.equal(verifyAdminToken(token, SECRET, NOW), false);
});

test("admin session token rejects a wrong secret and altered signature", () => {
  const token = signAdminToken({ role: "admin", exp: NOW + 60_000 }, SECRET);
  assert.equal(verifyAdminToken(token, "wrong-secret", NOW), false);
  const [payload, signature] = token.split(".");
  const changed = payload + "." + (signature[0] === "a" ? "b" : "a") + signature.slice(1);
  assert.equal(verifyAdminToken(changed, SECRET, NOW), false);
});

test("admin session token rejects non-admin payloads", () => {
  const token = signAdminToken({ role: "member", exp: NOW + 60_000 }, SECRET);
  assert.equal(verifyAdminToken(token, SECRET, NOW), false);
});

test("admin session token rejects malformed tokens and missing secrets", () => {
  for (const token of ["", "abc", "a.b.c", "a.", ".b"]) {
    assert.equal(verifyAdminToken(token, SECRET, NOW), false);
  }
  assert.equal(verifyAdminToken("a.b", "", NOW), false);
  assert.throws(() => signAdminToken({ role: "admin", exp: NOW }, ""), /admin-session-secret-required/);
});

test("safeEqual compares equal strings and rejects different values or lengths", () => {
  assert.equal(safeEqual("secret","secret"), true);
  assert.equal(safeEqual("secret","secreT"), false);
  assert.equal(safeEqual("secret","secret-long"), false);
  assert.equal(safeEqual("",""), true);
});

test("admin tokens use a two-part base64url HMAC format", () => {
  const token = signAdminToken({ role: "admin", exp: NOW + 60_000 }, SECRET);
  assert.equal(token.split(".").length, 2);
  assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
});
