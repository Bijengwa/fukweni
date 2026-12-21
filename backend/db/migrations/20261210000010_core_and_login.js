// Fukweni schema part 01: core and login
// The SQL lives in ../sql/01_core_and_login.sql so it can be read and reviewed as plain SQL.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '01_core_and_login.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
DROP TABLE IF EXISTS push_tokens, user_settings, rate_limits, verifications, accounts, sessions, users CASCADE;
DROP FUNCTION IF EXISTS set_updated_at() CASCADE;
-- extensions (pgcrypto, citext, ltree, postgis) are left in place on purpose
  `);
};
