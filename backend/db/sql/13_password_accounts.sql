-- 13 Password accounts (20 Dec 2026)
-- Sign in with username, email or phone plus a password (Argon2id). SMS and email are used to verify a contact,
-- for guardian notices and for recovery, not at every sign-in.
--   * new account stage 'needs_verification': signed up, no contact verified yet
--   * usernames live in the existing handles table (one @name space for people and pages)
--   * password hashes in their own table, never in users, so a plain "SELECT * FROM users" never carries them
--   * single-use, short-lived password reset tokens, stored only as SHA-256 hashes

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_stage_check;
ALTER TABLE users ADD CONSTRAINT users_account_stage_check
  CHECK (account_stage IN ('needs_profile','needs_verification','waiting_parent','active'));

CREATE TABLE user_passwords (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  hash        text NOT NULL,                       -- Argon2id PHC string, includes its own salt and settings
  changed_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE password_resets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  bytea NOT NULL UNIQUE,
  channel     text NOT NULL CHECK (channel IN ('sms','email')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
CREATE INDEX password_resets_user_idx ON password_resets(user_id) WHERE used_at IS NULL;

-- "Remember me" off on the web: the cookie is dropped when the browser closes, also after a refresh.
ALTER TABLE sessions ADD COLUMN remember boolean NOT NULL DEFAULT true;
