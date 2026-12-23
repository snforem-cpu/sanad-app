import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_POST_IMAGE_COUNT,
  MAX_COMPOSER_IMAGE_SIZE,
  MAX_COMPOSER_TOTAL_SIZE,
  validateSocialPostFiles,
} from "../src/lib/social-post-rules.ts";

const image = (size = 1024, type = "image/jpeg") => ({ size, type });

test("a text-only post may have no image files", () => {
  assert.doesNotThrow(() => validateSocialPostFiles([]));
});

test("composer accepts up to five images", () => {
  assert.doesNotThrow(() => validateSocialPostFiles(Array.from({ length: MAX_POST_IMAGE_COUNT }, () => image())));
});

test("composer rejects more than five images", () => {
  assert.throws(() => validateSocialPostFiles(Array.from({ length: 6 }, () => image())), /يمكنك إضافة 5 صور كحد أقصى/);
});

test("composer accepts the exact per-image 15 MiB boundary", () => {
  assert.doesNotThrow(() => validateSocialPostFiles([image(MAX_COMPOSER_IMAGE_SIZE)]));
});

test("composer rejects an image larger than 15 MiB", () => {
  assert.throws(() => validateSocialPostFiles([image(MAX_COMPOSER_IMAGE_SIZE + 1)]), /حجم الصورة الواحدة 15 ميغابايت/);
});

test("composer accepts the exact combined 35 MiB boundary", () => {
  assert.equal(MAX_COMPOSER_TOTAL_SIZE, 35 * 1024 * 1024);
  assert.doesNotThrow(() => validateSocialPostFiles([
    image(15 * 1024 * 1024),
    image(15 * 1024 * 1024),
    image(5 * 1024 * 1024),
  ]));
});

test("composer rejects combined image sizes above 35 MiB", () => {
  assert.throws(() => validateSocialPostFiles([
    image(15 * 1024 * 1024),
    image(15 * 1024 * 1024),
    image(5 * 1024 * 1024 + 1),
  ]), /إجمالي حجم الصور في المنشور/);
});

test("composer rejects video and non-image files", () => {
  assert.throws(() => validateSocialPostFiles([image(1024, "video/mp4")]), /يمكن رفع الصور فقط/);
  assert.throws(() => validateSocialPostFiles([image(1024, "application/pdf")]), /يمكن رفع الصور فقط/);
});

test("composer retains the current image MIME prefix rule", () => {
  assert.doesNotThrow(() => validateSocialPostFiles([image(1024, "image/svg+xml")]));
});
