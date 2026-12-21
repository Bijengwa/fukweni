import { loadConfig } from './config.js';
import { createDeps } from './lib/deps.js';
import { createApp } from './app.js';
import { logger } from './lib/logger.js';

const config = loadConfig();
const deps = await createDeps(config);
const app = createApp(deps);

const server = app.listen(config.PORT, () => logger.info({ port: config.PORT }, 'Fukweni API listening'));
server.on('error', (err) => {
  logger.fatal({ err }, 'could not start (is port 3201 already in use?)');
  process.exit(1);
});

const shutdown = async () => {
  server.close();
  await Promise.allSettled([deps.db.destroy(), deps.redis.quit()]);
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
