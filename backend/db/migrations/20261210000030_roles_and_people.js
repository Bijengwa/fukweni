// Fukweni schema part 03: roles and people
// The SQL lives in ../sql/03_roles_and_people.sql so it can be read and reviewed as plain SQL.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '03_roles_and_people.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
DROP TABLE IF EXISTS blocks, follows, sacrament_records, memberships, invites, office_holders, offices, titles, role_permissions, roles, permissions CASCADE;
  `);
};
