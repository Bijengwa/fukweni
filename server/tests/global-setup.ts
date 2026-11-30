import { createDb } from '../src/db.js';

/** Fresh schema for every test run. */
export default async function setup() {
  const db = createDb(process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5433/fukweni_test');
  await db.raw('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await db.migrate.latest();
  await db.destroy();
}
