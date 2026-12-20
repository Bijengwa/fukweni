// Database connection for Knex migrations, from .env.
// DATABASE_URL wins if set; otherwise the separate DB_* lines are used (same rule as src/config.ts).
function dbConnection(env) {
  const url = (env.DATABASE_URL || '').trim();
  if (url) return url;
  if (!env.DB_NAME || !env.DB_USER) {
    throw new Error('Database not set: put DB_NAME, DB_USER and DB_PASSWORD in .env (or one DATABASE_URL). Run from the backend folder.');
  }
  return {
    host: env.DB_HOST || 'localhost',
    port: Number(env.DB_PORT || 5432),
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD || undefined,
  };
}

module.exports = { dbConnection };
