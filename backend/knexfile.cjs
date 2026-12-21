// Knex config. Migrations are plain CommonJS files in db/migrations that run the SQL in db/sql.
require('dotenv/config');
const { dbConnection } = require('./db/connection.cjs');

module.exports = {
  client: 'pg',
  // A function, so a missing setting only fails when the database is actually used.
  connection: () => dbConnection(process.env),
  pool: { min: 0, max: 10 },
  migrations: { directory: './db/migrations', tableName: 'knex_migrations' },
};
