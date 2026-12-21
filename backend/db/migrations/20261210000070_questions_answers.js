// Fukweni schema part 07: questions answers
// The SQL lives in ../sql/07_questions_answers.sql so it can be read and reviewed as plain SQL.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '07_questions_answers.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
DROP TABLE IF EXISTS answer_votes, answers, question_topics, questions, topics CASCADE;
  `);
};
