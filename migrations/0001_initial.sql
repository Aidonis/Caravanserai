-- Project: Caravan — initial local D1 schema (auth & user lookup)
-- Mirrors Spec #22 §2. All timestamps are epoch milliseconds.

CREATE TABLE IF NOT EXISTS users (
  user_id      TEXT PRIMARY KEY,
  email        TEXT NOT NULL UNIQUE,
  display_name TEXT,
  avatar_style TEXT,
  caravan_id   TEXT,
  created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_codes (
  email      TEXT NOT NULL,
  code_hash  TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);

CREATE INDEX IF NOT EXISTS auth_codes_email_idx ON auth_codes (email);

CREATE TABLE IF NOT EXISTS sessions (
  session_token_hash TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL,
  expires_at         INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
