-- 01 Core and login
-- Extensions, a shared updated_at trigger, people (users) and the login tables used by Better Auth.
-- Only people log in. Churches and organizations never have a password.

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid, digest
CREATE EXTENSION IF NOT EXISTS citext;     -- case-insensitive handles and emails
CREATE EXTENSION IF NOT EXISTS ltree;      -- the church tree path
CREATE EXTENSION IF NOT EXISTS postgis;    -- church location, near me, GPS attendance

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- People. Better Auth "user" model, mapped to this table (modelName: 'users', snake_case fields).
CREATE TABLE users (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  text NOT NULL,
  email                 citext NOT NULL UNIQUE,          -- Better Auth needs one; phone sign-up gets a temp email
  email_verified        boolean NOT NULL DEFAULT false,
  image                 text,                            -- profile photo URL
  phone_number          text UNIQUE,                     -- E.164, e.g. +255712345678
  phone_number_verified boolean NOT NULL DEFAULT false,
  bio                   text,
  cover_image           text,
  gender                text CHECK (gender IN ('male','female')),
  birth_date            date,
  language              text NOT NULL DEFAULT 'sw' CHECK (language IN ('sw','en')),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  is_staff              boolean NOT NULL DEFAULT false,  -- Fukweni staff (verification queue, moderation)
  last_login_at         timestamptz,                     -- recycled phone number check
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER users_updated BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Better Auth "session": one row per phone or browser.
CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  ip_address  text,
  user_agent  text,
  device_name text,
  fresh_otp_at timestamptz,          -- last OTP check, for "sudo mode" on dangerous actions
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE TRIGGER sessions_updated BEFORE UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Better Auth "account": login methods (phone now, Google or Apple later).
CREATE TABLE accounts (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id               text NOT NULL,
  provider_id              text NOT NULL,
  access_token             text,
  refresh_token            text,
  id_token                 text,
  access_token_expires_at  timestamptz,
  refresh_token_expires_at timestamptz,
  scope                    text,
  password                 text,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id)
);
CREATE INDEX accounts_user_idx ON accounts(user_id);
CREATE TRIGGER accounts_updated BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Better Auth "verification": OTP codes (stored hashed), QR web login codes.
CREATE TABLE verifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier  text NOT NULL,         -- phone number or QR id
  value       text NOT NULL,         -- hashed code
  expires_at  timestamptz NOT NULL,
  attempts    int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verifications_identifier_idx ON verifications(identifier);
CREATE TRIGGER verifications_updated BEFORE UPDATE ON verifications FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Better Auth rate limits (per phone, device and IP), so bots cannot burn the SMS budget.
CREATE TABLE rate_limits (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key          text NOT NULL UNIQUE,
  count        int NOT NULL DEFAULT 0,
  last_request bigint NOT NULL
);

-- Personal settings.
CREATE TABLE user_settings (
  user_id               uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme                 text NOT NULL DEFAULT 'system' CHECK (theme IN ('system','light','dark')),
  bible_version_code    text,                            -- e.g. 'KJV', 'ONMM'
  gps_attendance        boolean NOT NULL DEFAULT false,  -- off until the person turns it on
  hide_in_attendance    boolean NOT NULL DEFAULT false,
  notification_prefs    jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER user_settings_updated BEFORE UPDATE ON user_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Push notification tokens, one per device.
CREATE TABLE push_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  uuid REFERENCES sessions(id) ON DELETE SET NULL,
  token       text NOT NULL UNIQUE,
  platform    text NOT NULL CHECK (platform IN ('android','ios','web')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_tokens_user_idx ON push_tokens(user_id);
