export const MAX_POST_IMAGE = 35 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export function validatePostUpload({ purpose, contentType, size }) {
  if (purpose !== "post") return "unsupported-media-purpose";
  if (!ALLOWED_IMAGE_TYPES.has(String(contentType || "").toLowerCase())) {
    return "unsupported-image-type";
  }
  if (!Number.isSafeInteger(size) || size < 1 || size > MAX_POST_IMAGE) {
    return "image-size-limit-exceeded";
  }
  return null;
}

export function validatePublicPostMediaReference(key, postId) {
  if (!key || key.length > 700 || key.startsWith("/") || key.includes("..") || !postId || postId.length > 128) {
    return "invalid-media-reference";
  }
  if (!key.includes("/post/")) return "invalid-post-media-key";
  return null;
}

export function canDeletePostMedia(userId, key) {
  return Boolean(userId && key && key.startsWith(userId + "/post/") && !key.includes(".."));
}
