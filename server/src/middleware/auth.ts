import type { NextFunction, Request, Response } from 'express';
import type { Knex } from 'knex';

import { ApiError } from '../lib/errors.js';
import { verifyAccessToken } from '../lib/tokens.js';

export type AuthInfo = { userId: string; sessionId: string };

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthInfo;
  }
}

/** Requires a valid access token for a session that is still open. */
export function requireAuth(db: Knex) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const claims = token ? verifyAccessToken(token) : null;
    if (!claims) throw new ApiError(401, 'unauthorized', 'Please log in.');

    // Checked every request so "log out other devices" works at once.
    const s = await db('sessions as s')
      .join('users as u', 'u.id', 's.user_id')
      .where('s.id', claims.sid)
      .first('s.user_id', 's.revoked_at', 's.expires_at', 'u.locked_at');
    if (!s || s.user_id !== claims.sub || s.revoked_at || s.locked_at || new Date(s.expires_at) < new Date()) {
      throw new ApiError(401, 'unauthorized', 'Please log in again.');
    }
    req.auth = { userId: claims.sub, sessionId: claims.sid };
    next();
  };
}

export function authOf(req: Request): AuthInfo {
  if (!req.auth) throw new ApiError(401, 'unauthorized', 'Please log in.');
  return req.auth;
}
