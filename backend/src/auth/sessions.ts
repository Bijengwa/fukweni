import type { Knex } from 'knex';
import type { Redis } from 'ioredis';
import { randomToken, sha256 } from '../lib/crypto.js';
import { ACCESS_TOKEN_SECONDS } from './tokens.js';

export type Client = 'mobile' | 'web' | 'admin';

const DAY = 24 * 60 * 60 * 1000;
export const LIFETIMES: Record<Client, { idleMs: number; absoluteMs: number }> = {
  mobile: { idleMs: 60 * DAY, absoluteMs: 365 * DAY },
  web: { idleMs: 30 * DAY, absoluteMs: 90 * DAY },
  admin: { idleMs: 30 * 60 * 1000, absoluteMs: 8 * 60 * 60 * 1000 },
};

/** A rotated token used again within this many seconds is treated as a race between two requests, not theft. */
export const REUSE_GRACE_SECONDS = 10;

export interface SessionRow {
  id: string;
  user_id: string;
  client: Client;
  device_id: string | null;
  device_name: string | null;
  ip_address: string | null;
  user_agent: string | null;
  expires_at: Date;
  absolute_expires_at: Date;
  fresh_otp_at: Date | null;
  last_used_at: Date;
  created_at: Date;
  revoked_at: Date | null;
  remember: boolean;
}

export interface NewSessionInput {
  userId: string;
  client: Client;
  deviceId: string | null;
  ip: string | null;
  userAgent: string | null;
  fresh: boolean;
  remember?: boolean;
}

export async function createSession(db: Knex, input: NewSessionInput): Promise<{ session: SessionRow; token: string }> {
  const token = randomToken(32);
  const now = Date.now();
  const life = LIFETIMES[input.client];
  const [session] = await db('sessions')
    .insert({
      user_id: input.userId,
      token_hash: sha256(token),
      client: input.client,
      device_id: input.deviceId,
      ip_address: input.ip,
      user_agent: input.userAgent?.slice(0, 300) ?? null,
      expires_at: new Date(now + life.idleMs),
      absolute_expires_at: new Date(now + life.absoluteMs),
      fresh_otp_at: input.fresh ? new Date(now) : null,
      remember: input.remember ?? true,
    })
    .returning('*');
  return { session: session as SessionRow, token };
}

function isUsable(s: SessionRow, now = new Date()): boolean {
  return !s.revoked_at && s.expires_at > now && s.absolute_expires_at > now;
}

/**
 * Looks up a live session by its token (web and admin cookies). Extends the idle limit as it is used:
 * admin every minute (30-minute idle limit), web at most once an hour.
 */
export async function findActiveSession(db: Knex, token: string, client: Client): Promise<SessionRow | null> {
  const s = (await db('sessions').where({ token_hash: sha256(token) }).first()) as SessionRow | undefined;
  if (!s || s.client !== client || !isUsable(s)) return null;
  const slideAfterMs = client === 'admin' ? 60 * 1000 : 60 * 60 * 1000;
  if (Date.now() - new Date(s.last_used_at).getTime() > slideAfterMs) {
    const life = LIFETIMES[s.client];
    const expires = new Date(Math.min(Date.now() + life.idleMs, new Date(s.absolute_expires_at).getTime()));
    await db('sessions').where({ id: s.id }).update({ last_used_at: new Date(), expires_at: expires });
  }
  return s;
}

export type RotateResult =
  | { kind: 'ok'; session: SessionRow; token: string }
  | { kind: 'race' }
  | { kind: 'reuse'; sessionId: string; userId: string }
  | { kind: 'invalid' };

/**
 * Swaps a session token for a new one. The old token stops working at once.
 * If a token that was already swapped is used again later, someone copied it: the whole session is ended.
 */
export async function rotateSession(
  db: Knex,
  redis: Redis,
  token: string,
  deviceId: string | null,
): Promise<RotateResult> {
  const hash = sha256(token);
  const result = await db.transaction(async (trx): Promise<RotateResult> => {
    const s = (await trx('sessions').where({ token_hash: hash }).forUpdate().first()) as SessionRow | undefined;
    if (s) {
      if (!isUsable(s)) return { kind: 'invalid' };
      if (s.device_id && s.device_id !== deviceId) return { kind: 'invalid' };
      const newToken = randomToken(32);
      const now = new Date();
      const life = LIFETIMES[s.client];
      const expires = new Date(Math.min(now.getTime() + life.idleMs, new Date(s.absolute_expires_at).getTime()));
      await trx('session_token_history').insert({ token_hash: hash, session_id: s.id, rotated_at: now });
      const [updated] = await trx('sessions')
        .where({ id: s.id })
        .update({ token_hash: sha256(newToken), rotated_at: now, last_used_at: now, expires_at: expires })
        .returning('*');
      return { kind: 'ok', session: updated as SessionRow, token: newToken };
    }
    const old = await trx('session_token_history as h')
      .join('sessions as s', 's.id', 'h.session_id')
      .where('h.token_hash', hash)
      .select('h.rotated_at', 's.id', 's.user_id', 's.revoked_at')
      .first();
    if (!old) return { kind: 'invalid' };
    if (old.revoked_at) return { kind: 'invalid' };
    if (Date.now() - new Date(old.rotated_at).getTime() < REUSE_GRACE_SECONDS * 1000) return { kind: 'race' };
    await trx('sessions').where({ id: old.id }).update({ revoked_at: new Date(), revoke_reason: 'token_reuse' });
    return { kind: 'reuse', sessionId: old.id, userId: old.user_id };
  });
  if (result.kind === 'reuse') await markRevoked(redis, [result.sessionId]);
  return result;
}

/** Puts session ids on the block list long enough for every short access token to expire. */
export async function markRevoked(redis: Redis, sessionIds: string[]): Promise<void> {
  if (sessionIds.length === 0) return;
  const multi = redis.multi();
  for (const id of sessionIds) multi.set(`revoked:sid:${id}`, '1', 'EX', ACCESS_TOKEN_SECONDS + 60);
  await multi.exec();
}

export async function isRevoked(redis: Redis, sessionId: string): Promise<boolean> {
  return (await redis.exists(`revoked:sid:${sessionId}`)) === 1;
}

export async function revokeSessions(
  db: Knex,
  redis: Redis,
  where: { userId: string; sessionId?: string; exceptSessionId?: string },
  reason: string,
): Promise<string[]> {
  const q = db('sessions').where({ user_id: where.userId }).whereNull('revoked_at');
  if (where.sessionId) q.andWhere({ id: where.sessionId });
  if (where.exceptSessionId) q.andWhereNot({ id: where.exceptSessionId });
  const rows = (await q.update({ revoked_at: new Date(), revoke_reason: reason }).returning('id')) as { id: string }[];
  const ids = rows.map((r) => r.id);
  await markRevoked(redis, ids);
  return ids;
}
