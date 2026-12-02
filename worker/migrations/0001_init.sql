CREATE TABLE IF NOT EXISTS drive_tokens (
  uid TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  refresh_iv TEXT NOT NULL,
  refresh_ciphertext TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_daily_usage (
  uid TEXT NOT NULL,
  day TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (uid, day)
);
