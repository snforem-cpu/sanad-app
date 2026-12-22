import test from "node:test";
import assert from "node:assert/strict";
import { MAX_PROFILE_IMAGE_SIZE, validateProfileImage } from "../src/lib/profile-media-rules.ts";

test("profile avatar and cover images accept image files up to 8 MiB", () => {
  assert.doesNotThrow(() => validateProfileImage({ type: "image/jpeg", size: 1 }));
  assert.doesNotThrow(() => validateProfileImage({ type: "image/webp", size: MAX_PROFILE_IMAGE_SIZE }));
});

test("profile image validation rejects non-image files", () => {
  assert.throws(() => validateProfileImage({ type: "video/mp4", size: 1024 }), /يرجى اختيار صورة صالحة/);
  assert.throws(() => validateProfileImage({ type: "application/pdf", size: 1024 }), /يرجى اختيار صورة صالحة/);
});

test("profile image validation rejects images larger than 8 MiB", () => {
  assert.throws(() => validateProfileImage({ type: "image/png", size: MAX_PROFILE_IMAGE_SIZE + 1 }), /8 ميغابايت/);
});
