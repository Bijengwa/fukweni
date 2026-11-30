import { createApp } from './app.js';
import { config } from './config.js';
import { db } from './db.js';
import { createSms } from './lib/sms.js';

const app = createApp(db, createSms());
const server = app.listen(config.port, () => {
  console.log(`Fukweni API on http://localhost:${config.port} (${config.env}, SMS: ${config.sms.provider})`);
});
// Fail instead of moving to another port (AGENTS.md: always strictPort).
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') console.error(`Port ${config.port} is in use. Stop the other process; the API must run on ${config.port}.`);
  else console.error(err);
  process.exit(1);
});
