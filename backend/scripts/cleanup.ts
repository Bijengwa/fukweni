// Daily clean-up (run from cron or a scheduled job): npm run cleanup
import 'dotenv/config';
import knexFactory from 'knex';
import { dbConnection, loadConfig } from '../src/config.js';
import { runCleanup } from '../src/jobs/cleanup.js';

const config = loadConfig();
const db = knexFactory({ client: 'pg', connection: dbConnection(config), pool: { min: 0, max: 2 } });
try {
  const result = await runCleanup(db);
  console.log(JSON.stringify({ job: 'cleanup', at: new Date().toISOString(), ...result }));
  if (result.failedDeletes > 0) process.exitCode = 2;
} finally {
  await db.destroy();
}
