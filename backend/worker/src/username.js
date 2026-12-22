export function normalizeUsername(value) {
  return String(value || "").trim().replace(/^@+/, "").toLowerCase();
}

export function validateUsername(value) {
  return /^[a-z][a-z0-9_]{2,23}$/.test(value);
}
