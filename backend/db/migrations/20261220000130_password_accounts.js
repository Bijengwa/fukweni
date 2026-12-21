// Fukweni schema part 13: password accounts, verify-contact stage, password reset tokens.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '13_password_accounts.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
ALTER TABLE sessions DROP COLUMN IF EXISTS remember;
DROP TABLE IF EXISTS password_resets;
DROP TABLE IF EXISTS user_passwords;
UPDATE users SET account_stage = 'needs_profile' WHERE account_stage = 'needs_verification';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_stage_check;
ALTER TABLE users ADD CONSTRAINT users_account_stage_check
  CHECK (account_stage IN ('needs_profile','waiting_parent','active'));
  `);
};
