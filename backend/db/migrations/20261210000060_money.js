// Fukweni schema part 06: money
// The SQL lives in ../sql/06_money.sql so it can be read and reviewed as plain SQL.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '06_money.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
DROP TABLE IF EXISTS remittances, contributions, payments, payout_accounts, pledges, projects, offering_types CASCADE;
DROP FUNCTION IF EXISTS contributions_no_change() CASCADE;
  `);
};
