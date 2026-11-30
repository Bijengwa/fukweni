import knexFactory, { type Knex } from 'knex';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { config } from './config.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export const migrationsDir = path.join(here, 'migrations');

export function createDb(connection: string = config.databaseUrl): Knex {
  return knexFactory({
    client: 'pg',
    connection,
    pool: { min: 0, max: 10 },
    migrations: { directory: migrationsDir, loadExtensions: ['.ts', '.js'], tableName: 'knex_migrations' },
  });
}

export const db = createDb();
