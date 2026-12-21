// Remember who deleted a post, so the author can undo within a short time (and nobody else can).
exports.up = async (knex) => {
  await knex.raw('ALTER TABLE posts ADD COLUMN IF NOT EXISTS deleted_by_user_id uuid');
};
exports.down = async (knex) => {
  await knex.raw('ALTER TABLE posts DROP COLUMN IF EXISTS deleted_by_user_id');
};
