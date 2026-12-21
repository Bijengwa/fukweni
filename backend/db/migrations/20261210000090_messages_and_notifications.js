// Fukweni schema part 09: messages and notifications
// The SQL lives in ../sql/09_messages_and_notifications.sql so it can be read and reviewed as plain SQL.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '09_messages_and_notifications.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
DROP TABLE IF EXISTS sms_messages, notifications, messages, conversation_members, conversations CASCADE;
  `);
};
