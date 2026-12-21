import type { Request } from 'express';
import type { Knex } from 'knex';
import { logger } from './logger.js';

/** Security event for alerts and the devices page. Never contains codes, tokens or full phone numbers. */
export async function logLoginEvent(
  db: Knex,
  req: Request,
  event: { userId?: string | null; sessionId?: string | null; kind: string; details?: Record<string, unknown> },
): Promise<void> {
  try {
    await db('login_events').insert({
      user_id: event.userId ?? null,
      session_id: event.sessionId ?? null,
      kind: event.kind,
      ip_address: req.ip ?? null,
      user_agent: req.get('user-agent')?.slice(0, 300) ?? null,
      device_id: req.get('x-device-id')?.slice(0, 128) ?? null,
      details: event.details ?? {},
    });
  } catch (err) {
    logger.error({ err, kind: event.kind }, 'could not write login event');
  }
}
