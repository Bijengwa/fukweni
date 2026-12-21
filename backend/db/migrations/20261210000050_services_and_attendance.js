// Fukweni schema part 05: services and attendance
// The SQL lives in ../sql/05_services_and_attendance.sql so it can be read and reviewed as plain SQL.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '05_services_and_attendance.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
DROP TABLE IF EXISTS visitor_cards, service_head_counts, attendance, service_presence, services CASCADE;
  `);
};
