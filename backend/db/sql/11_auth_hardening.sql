-- 11 Auth hardening (Phase 1 of the auth plan, 18 Dec 2026)
-- Fukweni uses its own auth module, not Better Auth. Changes:
--   * session tokens are stored only as SHA-256 hashes, rotate on refresh, and reuse of an old token is detected
--   * phone sign-up no longer needs a made-up email, and the name is asked after the code check
--   * account stages for the profile step and for teens waiting for a parent
--   * granular consent records, guardian links for teens (13 to 17)
--   * platform staff (separate from church roles), passkeys, recovery codes, login events

-- People ------------------------------------------------------------------------------------------
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ALTER COLUMN name  DROP NOT NULL;   -- asked on the profile step, after the code check
ALTER TABLE users
  ADD COLUMN account_stage text NOT NULL DEFAULT 'needs_profile'
      CHECK (account_stage IN ('needs_profile','waiting_parent','active')),
  ADD COLUMN locked_reason text
      CHECK (locked_reason IN ('recycled_number_check','recovery_hold','guardian_paused'));
-- Staff are in staff_members now. One source of truth.
ALTER TABLE users DROP COLUMN is_staff;

-- Sessions ----------------------------------------------------------------------------------------
-- Sessions are disposable and no auth code used this table before, so old rows are cleared.
DELETE FROM sessions;
ALTER TABLE sessions DROP COLUMN token;
ALTER TABLE sessions
  ADD COLUMN token_hash          bytea NOT NULL UNIQUE,                       -- SHA-256 of the current session token
  ADD COLUMN client              text  NOT NULL CHECK (client IN ('mobile','web','admin')),
  ADD COLUMN device_id           text,                                        -- random id the app keeps in secure storage
  ADD COLUMN device_public_key   text,                                        -- phase 2: proof of possession
  ADD COLUMN absolute_expires_at timestamptz NOT NULL,
  ADD COLUMN last_used_at        timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN rotated_at          timestamptz,
  ADD COLUMN revoked_at          timestamptz,
  ADD COLUMN revoke_reason       text;
CREATE INDEX sessions_user_active_idx ON sessions(user_id) WHERE revoked_at IS NULL;

-- Old token hashes, kept so that reuse of a rotated token can be detected.
CREATE TABLE session_token_history (
  token_hash  bytea PRIMARY KEY,
  session_id  uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  rotated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX session_token_history_session_idx ON session_token_history(session_id);

-- Consent (PDPA: prior written consent for sensitive data; one row per change, never edited) ------
CREATE TABLE user_consents (
  id                bigserial PRIMARY KEY,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_key       text NOT NULL CHECK (consent_key IN
                      ('terms','privacy','religious_data','gps_attendance','marketing','share_attendance_with_leaders')),
  granted           boolean NOT NULL,
  policy_version    text NOT NULL,
  given_by_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,   -- the parent, for a teen; else the person
  session_id        uuid,
  ip_address        text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_consents_latest_idx ON user_consents(user_id, consent_key, created_at DESC);
CREATE OR REPLACE FUNCTION user_consents_no_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'user_consents rows are never edited; add a new row';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER user_consents_no_update BEFORE UPDATE ON user_consents
  FOR EACH ROW EXECUTE FUNCTION user_consents_no_update();

-- Teens (13 to 17) and their parent or guardian -------------------------------------------------
CREATE TABLE guardian_links (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teen_user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guardian_user_id        uuid REFERENCES users(id) ON DELETE CASCADE,   -- set when the guardian approves
  guardian_phone_hash     bytea NOT NULL,                                 -- HMAC of the phone the teen typed
  status                  text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','approved','revoked','expired')),
  confirmed_by_leader_id  uuid REFERENCES users(id) ON DELETE SET NULL,  -- optional youth leader confirmation
  invited_at              timestamptz NOT NULL DEFAULT now(),
  expires_at              timestamptz NOT NULL DEFAULT now() + interval '7 days',
  approved_at             timestamptz,
  revoked_at              timestamptz,
  CHECK (guardian_user_id IS NULL OR guardian_user_id <> teen_user_id)
);
CREATE UNIQUE INDEX guardian_links_one_open ON guardian_links(teen_user_id) WHERE status IN ('invited','approved');
CREATE INDEX guardian_links_guardian_idx ON guardian_links(guardian_user_id) WHERE status = 'approved';

-- Platform staff (Fukweni's own team). Separate from church roles in roles/offices. -------------
CREATE TABLE staff_members (
  user_id              uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role                 text NOT NULL CHECK (role IN ('owner','admin','verifier','moderator','support','finance_viewer','auditor')),
  status               text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','suspended')),
  invited_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  activated_at         timestamptz,
  last_admin_login_at  timestamptz
);

CREATE TABLE staff_invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL,
  token_hash  bytea NOT NULL UNIQUE,
  invited_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Passkeys and security keys (staff now, users in phase 2).
CREATE TABLE webauthn_credentials (
  id              text PRIMARY KEY,                 -- credential id, base64url
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key      bytea NOT NULL,
  counter         bigint NOT NULL DEFAULT 0,
  transports      text[] NOT NULL DEFAULT '{}',
  device_type     text,
  backed_up       boolean NOT NULL DEFAULT false,
  name            text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_used_at    timestamptz
);
CREATE INDEX webauthn_credentials_user_idx ON webauthn_credentials(user_id);

-- One-time recovery codes (hashed). Authenticator app secrets are kept encrypted.
CREATE TABLE recovery_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   bytea NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recovery_codes_user_idx ON recovery_codes(user_id) WHERE used_at IS NULL;

CREATE TABLE totp_secrets (
  user_id           uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_encrypted  bytea NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- Security events for alerts and the devices page. Kept 12 months.
CREATE TABLE login_events (
  id          bigserial PRIMARY KEY,
  user_id     uuid REFERENCES users(id) ON DELETE CASCADE,
  session_id  uuid,
  kind        text NOT NULL,      -- 'sign_in','sign_up','refresh','token_reuse','logout','logout_all','step_up','locked'
  ip_address  text,
  user_agent  text,
  device_id   text,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_events_user_idx ON login_events(user_id, created_at DESC);
