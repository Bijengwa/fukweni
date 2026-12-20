// Fukweni schema part 04: social and sermons
// The SQL lives in ../sql/04_social_and_sermons.sql so it can be read and reviewed as plain SQL.
const fs = require('fs');
const path = require('path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', '04_social_and_sermons.sql'), 'utf8');

exports.up = async function up(knex) {
  await knex.raw(sql);
};

exports.down = async function down(knex) {
  await knex.raw(`
DROP TABLE IF EXISTS event_rsvps, events, sermons, sermon_series_follows, sermon_series, saved_posts, comment_reactions, post_reactions, comments, post_hashtags, hashtags, post_mentions, post_collaborators, post_media, posts, media_assets CASCADE;
  `);
};
