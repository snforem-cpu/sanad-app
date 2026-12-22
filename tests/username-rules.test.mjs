import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeUsername,
  validateUsername,
  isUsernameAvailableForUser,
} from "../src/lib/username-rules.ts";

test("username normalization trims spaces, removes leading at-signs and lowercases", () => {
  assert.equal(normalizeUsername("  @@Mohamed_7  "), "mohamed_7");
  assert.equal(normalizeUsername("@@A_B"), "a_b");
});

test("username validation accepts a leading letter and 3 to 24 lowercase characters", () => {
  assert.equal(validateUsername("abc"), true);
  assert.equal(validateUsername("a12"), true);
  assert.equal(validateUsername("a_b"), true);
  assert.equal(validateUsername("a".repeat(24)), true);
});

test("username validation rejects invalid starts, lengths and characters", () => {
  for (const value of ["", "ab", "a".repeat(25), "1abc", "_abc", "Abc", "abc-def", "abc.def", "عربي", "a b"]) {
    assert.equal(validateUsername(value), false, value);
  }
});

test("username is unavailable when another account owns the current handle", () => {
  assert.equal(isUsernameAvailableForUser([{ userId: "other" }], [], "me"), false);
});

test("username is unavailable when another account reserved it as a historical alias", () => {
  assert.equal(isUsernameAvailableForUser([], [{ userId: "other" }], "me"), false);
});

test("a member may retain or reclaim their own current username and alias", () => {
  assert.equal(isUsernameAvailableForUser([{ userId: "me" }], [{ userId: "me" }], "me"), true);
});

test("username is available when no current row or alias conflicts", () => {
  assert.equal(isUsernameAvailableForUser([], [], "me"), true);
});
