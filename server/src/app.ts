import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { Knex } from 'knex';

import { config } from './config.js';
import { ApiError, errorHandler } from './lib/errors.js';
import type { SmsSender } from './lib/sms.js';
import { authRouter } from './routes/auth.js';
import { meRouter } from './routes/me.js';
import { invitesRouter, unitsRouter } from './routes/units.js';

export function createApp(db: Knex, sms: SmsSender) {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', async (_req, res) => {
    await db.raw('select 1');
    res.json({ ok: true });
  });

  app.use('/auth', authRouter(db, sms));
  app.use('/me', meRouter(db, sms));
  app.use('/units', unitsRouter(db));
  app.use('/invites', invitesRouter(db));

  app.use(() => {
    throw new ApiError(404, 'not_found', 'Not found.');
  });
  app.use(errorHandler);
  return app;
}
