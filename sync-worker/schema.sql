CREATE TABLE IF NOT EXISTS ledgers (
  id TEXT PRIMARY KEY NOT NULL,
  auth_hash TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  ciphertext TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
