import 'dotenv/config';

// The test database is wiped on every run. Two ways to point at it:
// - TEST_DATABASE_URL=postgres://...
// - TEST_DB_NAME=fukweni_test, with DB_HOST, DB_PORT, DB_USER and DB_PASSWORD from .env (or TEST_DB_* to override them)
export function testDbSettings(): Record<string, string> {
  const env = process.env;
  if (env.TEST_DATABASE_URL) return { DATABASE_URL: env.TEST_DATABASE_URL };
  const name = env.TEST_DB_NAME;
  if (!name) throw new Error('Set TEST_DB_NAME (or TEST_DATABASE_URL) to an empty test database. It is wiped.');
  // Guard: never wipe the real database by mistake.
  if (!/test/i.test(name) || name === env.DB_NAME) {
    throw new Error(`TEST_DB_NAME "${name}" must contain "test" and differ from DB_NAME. It is wiped on every run.`);
  }
  const out: Record<string, string> = {
    DB_HOST: env.TEST_DB_HOST ?? env.DB_HOST ?? 'localhost',
    DB_PORT: env.TEST_DB_PORT ?? env.DB_PORT ?? '5432',
    DB_NAME: name,
  };
  const user = env.TEST_DB_USER ?? env.DB_USER;
  const password = env.TEST_DB_PASSWORD ?? env.DB_PASSWORD;
  if (user) out.DB_USER = user;
  if (password) out.DB_PASSWORD = password;
  return out;
}

/** Knex connection for the test database. */
export function testDbConnection() {
  const s = testDbSettings();
  if (s.DATABASE_URL) return s.DATABASE_URL;
  return { host: s.DB_HOST, port: Number(s.DB_PORT), database: s.DB_NAME, user: s.DB_USER, password: s.DB_PASSWORD };
}
