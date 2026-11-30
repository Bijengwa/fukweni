import jwt from 'jsonwebtoken';
import type { Knex } from 'knex';

import { config } from '../config.js';
import { newToken, safeEqualHex, sha256 } from './crypto.js';

export type AccessClaims = { sub: string; sid: string };

export function signAccessToken(userId: string, sessionId: string): string {
  return jwt.sign({ sid: sessionId } satisfies Omit<AccessClaims, 'sub'>, config.jwtSecret, {
    subject: userId,
    expiresIn: config.accessTokenMinutes * 60,
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token: string): AccessClaims | null {
  try {
    const p = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (typeof p.sub !== 'string' || typeof p.sid !== 'string') return null;
    return { sub: p.sub, sid: p.sid };
  } catch {
    return null;
  }
}

export type TokenPair = { accessToken: string; refreshToken: string; accessTokenExpiresIn: number };

/** Refresh tokens look like "<sessionId>.<secret>". Only a hash of the secret is stored. */
function packRefresh(sessionId: string, secret: string) {
  return `${sessionId}.${secret}`;
}

export function unpackRefresh(token: string): { sessionId: string; secret: string } | null {
  const i = token.indexOf('.');
  if (i < 1) return null;
  const sessionId = token.slice(0, i);
  const secret = token.slice(i + 1);
  if (!/^[0-9a-f-]{36}$/.test(sessionId) || secret.length < 20) return null;
  return { sessionId, secret };
}

/** Start a session for one device. Any older session on the same device is closed. */
export async function createSession(
  trx: Knex | Knex.Transaction,
  userId: string,
  deviceId: string,
  deviceName: string | undefined,
): Promise<TokenPair & { sessionId: string }> {
  await trx('sessions')
    .where({ user_id: userId, device_id: deviceId })
    .whereNull('revoked_at')
    .update({ revoked_at: trx.fn.now(), revoked_reason: 'replaced' });

  const secret = newToken();
  const [row] = await trx('sessions')
    .insert({
      user_id: userId,
      device_id: deviceId,
      device_name: deviceName ?? null,
      refresh_token_hash: sha256(secret),
      expires_at: new Date(Date.now() + config.refreshTokenDays * 86400_000),
    })
    .returning(['id']);
  await trx('users').where({ id: userId }).update({ last_login_at: trx.fn.now(), updated_at: trx.fn.now() });

  return {
    sessionId: row.id,
    accessToken: signAccessToken(userId, row.id),
    refreshToken: packRefresh(row.id, secret),
    accessTokenExpiresIn: config.accessTokenMinutes * 60,
  };
}

export type RotateResult =
  | { ok: true; tokens: TokenPair; userId: string }
  | { ok: false; reason: 'invalid' | 'expired' | 'reused' };

/**
 * Swap a refresh token for a new pair. Each refresh token works once.
 * If an old token is used again, someone may have copied it, so the session is closed.
 */
export async function rotateRefreshToken(db: Knex, token: string): Promise<RotateResult> {
  const parts = unpackRefresh(token);
  if (!parts) return { ok: false, reason: 'invalid' };

  return db.transaction(async (trx) => {
    const s = await trx('sessions').where({ id: parts.sessionId }).forUpdate().first();
    if (!s || s.revoked_at) return { ok: false, reason: 'invalid' } as const;
    if (new Date(s.expires_at) < new Date()) return { ok: false, reason: 'expired' } as const;

    if (!safeEqualHex(sha256(parts.secret), s.refresh_token_hash)) {
      await trx('sessions').where({ id: s.id }).update({ revoked_at: trx.fn.now(), revoked_reason: 'token_reuse' });
      return { ok: false, reason: 'reused' } as const;
    }

    const user = await trx('users').where({ id: s.user_id }).first();
    if (!user || user.locked_at) {
      await trx('sessions').where({ id: s.id }).update({ revoked_at: trx.fn.now(), revoked_reason: 'locked' });
      return { ok: false, reason: 'invalid' } as const;
    }

    const secret = newToken();
    await trx('sessions')
      .where({ id: s.id })
      .update({ refresh_token_hash: sha256(secret), last_seen_at: trx.fn.now() });
    // Using the app counts as activity, so a person who stays logged in is not treated as dormant.
    await trx('users').where({ id: s.user_id }).update({ last_login_at: trx.fn.now() });
    return {
      ok: true,
      userId: s.user_id,
      tokens: {
        accessToken: signAccessToken(s.user_id, s.id),
        refreshToken: packRefresh(s.id, secret),
        accessTokenExpiresIn: config.accessTokenMinutes * 60,
      },
    } as const;
  });
}
