// Fukweni schema part 08: bible
// The SQL lives in ../sql/08_bible.sql so it can be read and reviewed as plain SQL.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '08_bible.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
DROP TABLE IF EXISTS heart_entries, feeling_verses, feelings, reading_streaks, chapter_reads, quiz_questions, plan_enrollments, reading_plan_days, reading_plans, verse_views, verse_notes, bookmarks, highlights, bible_versions CASCADE;
  `);
};
