CREATE TABLE IF NOT EXISTS roster_cache (
  cache_key TEXT PRIMARY KEY,
  payload TEXT,
  fetched_at INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL DEFAULT 0,
  retry_after INTEGER NOT NULL DEFAULT 0,
  lock_until INTEGER NOT NULL DEFAULT 0,
  error_code TEXT
);
