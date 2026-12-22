import { notificationRoutes } from './notifications/routes.js';
import { uploadRoutes } from './uploads/routes.js';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import type { IncomingMessage, ServerResponse } from 'node:http';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import type { Deps } from './lib/deps.js';
import { HttpError } from './lib/errors.js';
import { logger } from './lib/logger.js';
import { hit } from './auth/rateLimit.js';
import { authenticate, csrfGuard } from './auth/middleware.js';
import { authRoutes } from './auth/routes.js';
import { accountRoutes } from './auth/accountRoutes.js';
import { meRoutes } from './me/routes.js';
import { socialRoutes } from './social/routes.js';
import { qaRoutes } from './qa/routes.js';
import { churchRoutes } from './churches/routes.js';
import { churchToolsRoutes } from './churches/manage.js';
import { attendanceRoutes } from './attendance/routes.js';
import { guardianRoutes } from './me/guardian.js';
import { adminRoutes } from './admin/routes.js';

export function createApp(deps: Deps) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', deps.config.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger,
      genReqId: (_req: IncomingMessage, res: ServerResponse) => {
        const id = randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      customProps: (req) => ({ userId: (req as Request).auth?.userId }),
      // While developing, keep each request to one short line (no headers). Production keeps the full record.
      ...(process.env.NODE_ENV === 'production'
        ? {}
        : {
            serializers: {
              req: (r: { method: string; url: string }) => `${r.method} ${r.url}`,
              res: (r: { statusCode: number }) => r.statusCode,
            },
            customSuccessMessage: (req: { method?: string; url?: string; originalUrl?: string }, res: { statusCode: number }) => `${req.method} ${req.originalUrl ?? req.url} -> ${res.statusCode}`,
            customErrorMessage: (req: { method?: string; url?: string; originalUrl?: string }, res: { statusCode: number }) => `${req.method} ${req.originalUrl ?? req.url} -> ${res.statusCode}`,
            customLogLevel: (_req: unknown, res: { statusCode: number }) => (res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
          }),
    }),
  );
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || deps.config.CORS_ORIGINS.includes(origin)),
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Device-Id', 'X-Client', 'X-Bot-Token'],
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  // General flood guard per IP. Sign-in has its own, stricter limits.
  app.use(async (req, _res, next) => {
    try {
      const r = await hit(deps.redis, `ip:${req.ip}`, 300, 60);
      if (!r.allowed) throw new HttpError(429, 'too_many_requests', 'Too many requests.', { retryAfter: r.retryAfter });
      next();
    } catch (err) {
      next(err);
    }
  });

  app.use(csrfGuard(deps.config.CORS_ORIGINS));
  app.use(authenticate(deps));

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/v1/auth', authRoutes(deps));
  app.use('/v1/auth', accountRoutes(deps));
  app.use('/v1/admin', adminRoutes(deps));
  app.use('/v1', guardianRoutes(deps));
  app.use('/v1/me', meRoutes(deps));
  app.use('/v1', socialRoutes(deps));
  app.use('/v1', qaRoutes(deps));
  app.use('/v1', churchRoutes(deps));
  app.use('/v1', churchToolsRoutes(deps));
  app.use('/v1', attendanceRoutes(deps));
  app.use('/v1', notificationRoutes(deps));
  app.use('/v1', uploadRoutes(deps));

  app.use((_req, _res, next) => next(new HttpError(404, 'not_found', 'Not found.')));

  // Clients see a short code and message only. Details go to the log.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      return res.status(400).json({
        error: 'invalid_input',
        message: 'Check the form and try again.',
        fields: err.issues.map((i) => i.path.join('.')).filter(Boolean),
      });
    }
    if (err instanceof HttpError) {
      if (err.status === 429 && typeof err.extra?.retryAfter === 'number') res.setHeader('Retry-After', String(err.extra.retryAfter));
      return res.status(err.status).json({ error: err.code, message: err.message, ...err.extra });
    }
    if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.too.large') {
      return res.status(413).json({ error: 'file_too_big', message: 'This file is too big.' });
    }
    if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'invalid_json', message: 'Invalid request.' });
    }
    req.log.error({ err }, 'unhandled error');
    res.status(500).json({ error: 'server_error', message: 'Something went wrong. Please try again.' });
  });

  return app;
}
