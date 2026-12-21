// Fukweni schema part 11: auth hardening (hashed rotating sessions, consent, teens, staff, passkeys)
// The SQL lives in ../sql/11_auth_hardening.sql so it can be read and reviewed as plain SQL.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '11_auth_hardening.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
DROP TABLE IF EXISTS login_events, totp_secrets, recovery_codes, webauthn_credentials,
  staff_invites, staff_members, guardian_links, user_consents, session_token_history CASCADE;
DROP FUNCTION IF EXISTS user_consents_no_update() CASCADE;
DROP INDEX IF EXISTS sessions_user_active_idx;
DELETE FROM sessions;
ALTER TABLE sessions
  DROP COLUMN token_hash, DROP COLUMN client, DROP COLUMN device_id, DROP COLUMN device_public_key,
  DROP COLUMN absolute_expires_at, DROP COLUMN last_used_at, DROP COLUMN rotated_at,
  DROP COLUMN revoked_at, DROP COLUMN revoke_reason;
ALTER TABLE sessions ADD COLUMN token text NOT NULL UNIQUE;
ALTER TABLE users ADD COLUMN is_staff boolean NOT NULL DEFAULT false;
ALTER TABLE users DROP COLUMN locked_reason, DROP COLUMN account_stage;
-- name and email stay nullable: rows made without them would break a NOT NULL rollback.
  `);
};
