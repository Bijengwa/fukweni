// Fukweni schema part 12: account deletion undo window, staff invite waiting period, guardian pause.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '12_accounts_and_admin.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
CREATE OR REPLACE FUNCTION audit_log_no_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION user_consents_no_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'user_consents rows are never edited; add a new row';
END;
$$ LANGUAGE plpgsql;
ALTER TABLE guardian_links DROP COLUMN paused_at;
ALTER TABLE staff_invites DROP CONSTRAINT staff_invites_role_check, DROP COLUMN usable_after;
DROP INDEX IF EXISTS users_pending_deletion_idx;
ALTER TABLE users DROP COLUMN deletion_requested_at, DROP COLUMN deletion_requested_by;
  `);
};
