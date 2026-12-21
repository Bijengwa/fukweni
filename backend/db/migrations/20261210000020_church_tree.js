// Fukweni schema part 02: church tree
// The SQL lives in ../sql/02_church_tree.sql so it can be read and reviewed as plain SQL.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '02_church_tree.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
DROP TABLE IF EXISTS network_members, service_schedules, group_details, church_details, handles, level_definitions, units, level_template_items, level_templates, traditions CASCADE;
DROP FUNCTION IF EXISTS units_set_path() CASCADE;
DROP FUNCTION IF EXISTS units_move_subtree() CASCADE;
  `);
};
