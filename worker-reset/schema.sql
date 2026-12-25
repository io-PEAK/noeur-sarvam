-- One row per address that asked for a code. email_hash is SHA-256(email), so the
-- table never holds an address; code_hash is an HMAC over email:code with a server
-- pepper. hour_start/hour_count are the 5-per-hour meter, sent_at the 60-second one.
CREATE TABLE IF NOT EXISTS resets (
  email_hash TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  code_hash TEXT,
  expires_at INTEGER NOT NULL,
  sent_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  hour_start INTEGER NOT NULL,
  hour_count INTEGER NOT NULL DEFAULT 0
);

-- A verification mints one 32-byte token, stored as SHA-256(token). used_at makes
-- it single-use; the password call burns it before touching Firebase.
CREATE TABLE IF NOT EXISTS tokens (
  token_hash TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  email_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

CREATE INDEX IF NOT EXISTS tokens_expiry ON tokens (expires_at);

-- The per-account meter for emailed change links. uid only; the address itself
-- rides inside the link's signed claim, so it is never stored here.
CREATE TABLE IF NOT EXISTS email_changes (
  uid TEXT PRIMARY KEY,
  hour_start INTEGER NOT NULL,
  hour_count INTEGER NOT NULL DEFAULT 0
);

-- The once-only lock for the first verification email. A row means the message
-- has already gone out for that account, whichever provider created it.
CREATE TABLE IF NOT EXISTS signup_verifications (
  uid TEXT PRIMARY KEY,
  sent_at INTEGER NOT NULL
);

-- One row per person per article; a repeat vote overwrites the earlier one.
CREATE TABLE IF NOT EXISTS faq_votes (
  article_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  vote TEXT NOT NULL CHECK (vote IN ('up', 'down')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (article_id, uid)
);
