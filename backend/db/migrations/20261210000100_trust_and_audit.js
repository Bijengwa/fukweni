// Fukweni schema part 10: trust and audit
// The SQL lives in ../sql/10_trust_and_audit.sql so it can be read and reviewed as plain SQL.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '10_trust_and_audit.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
DROP TABLE IF EXISTS data_requests, audit_log, moderation_actions, content_reports, verification_documents, verification_requests CASCADE;
DROP FUNCTION IF EXISTS audit_log_no_change() CASCADE;
DROP FUNCTION IF EXISTS has_permission(uuid, uuid, text) CASCADE;
  `);
};
