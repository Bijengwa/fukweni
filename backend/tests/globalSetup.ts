import knexFactory from 'knex';
import { createRequire } from 'node:module';
import { testDbConnection } from './testDb.js';

// Builds the test database from zero with every migration, so tests always run on the real schema.
export default async function setup() {
  const require = createRequire(import.meta.url);
  const knexfile = require('../knexfile.cjs');
  const db = knexFactory({ ...knexfile, connection: testDbConnection() });
  await db.migrate.rollback(undefined, true);
  await db.migrate.latest();
  await db.destroy();
}
