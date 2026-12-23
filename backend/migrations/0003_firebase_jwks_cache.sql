-- Durable Firebase signing-key cache shared by all Worker isolates and regions.
CREATE TABLE IF NOT EXISTS firebase_jwks_cache (
  cache_key TEXT PRIMARY KEY,
  keys_json TEXT NOT NULL CHECK (json_valid(keys_json)),
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
