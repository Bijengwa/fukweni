// Hashtags and @mentions are now saved from the composer (tables from 04_social_and_sermons.sql).
// Indexes for "posts with this tag" and "posts that mention me", and one mention per person per post.
exports.up = async (knex) => {
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS post_hashtags_hashtag_idx ON post_hashtags(hashtag_id);
    CREATE INDEX IF NOT EXISTS post_mentions_user_idx ON post_mentions(user_id) WHERE user_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS post_mentions_user_uniq ON post_mentions(post_id, user_id) WHERE user_id IS NOT NULL;
  `);
};
exports.down = async (knex) => {
  await knex.raw('DROP INDEX IF EXISTS post_mentions_user_uniq; DROP INDEX IF EXISTS post_mentions_user_idx; DROP INDEX IF EXISTS post_hashtags_hashtag_idx;');
};
