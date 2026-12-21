import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { findActiveSession, isRevoked, type Client } from './sessions.js';

export const SESSION_COOKIE = '__Host-fukweni_sid';
export const ADMIN_COOKIE = '__Host-fukweni_admin';
export const APP_AUDIENCE = 'fukweni-app';
export const FRESH_OTP_MINUTES = 10;

export interface AuthContext {
  userId: string;
  sessionId: string;
  stage: string;
  client: Client;
  via: 'bearer' | 'cookie';
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

/** maxAgeMs null = a browser-session cookie, gone when the browser closes ("Remember me" off). */
export function setSessionCookie(res: Response, token: string, maxAgeMs: number | null): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    ...(maxAgeMs === null ? {} : { maxAge: maxAgeMs }),
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
}

/** Reads a bearer access token (mobile) or the session cookie (web). Never fails the request by itself. */
export function authenticate(deps: Deps): RequestHandler {
  return async (req, _res, next) => {
    try {
      const header = req.get('authorization');
      if (header?.startsWith('Bearer ')) {
        const claims = await deps.tokens.verify(header.slice(7), APP_AUDIENCE).catch(() => null);
        if (!claims) throw new HttpError(401, 'invalid_token', 'Sign in again.');
        if (await isRevoked(deps.redis, claims.sid)) throw new HttpError(401, 'invalid_token', 'Sign in again.');
        req.auth = { userId: claims.sub, sessionId: claims.sid, stage: claims.stg, client: 'mobile', via: 'bearer' };
        return next();
      }
      const cookie = readCookie(req, SESSION_COOKIE);
      if (cookie) {
        const session = await findActiveSession(deps.db, cookie, 'web');
        if (session) {
          const user = await deps.db('users').where({ id: session.user_id }).first('account_stage', 'status');
          if (user && user.status === 'active') {
            req.auth = {
              userId: session.user_id,
              sessionId: session.id,
              stage: user.account_stage,
              client: 'web',
              via: 'cookie',
            };
          }
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(new HttpError(401, 'sign_in_required', 'Sign in to continue.'));
  next();
};

/** Posting, joining, giving and the like need a finished profile, consents and (for teens) a parent's approval. */
export const requireActive: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(new HttpError(401, 'sign_in_required', 'Sign in to continue.'));
  if (req.auth.stage !== 'active') return next(new HttpError(403, 'account_not_active', 'Finish setting up your account.'));
  next();
};

/** Sensitive actions need a code checked in the last few minutes. */
export function requireFreshOtp(deps: Deps): RequestHandler {
  return async (req, _res, next) => {
    try {
      if (!req.auth) throw new HttpError(401, 'sign_in_required', 'Sign in to continue.');
      if (!(await isFresh(deps, req.auth.sessionId))) {
        throw new HttpError(403, 'step_up_required', 'Confirm with a new code to continue.');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export async function isFresh(deps: Deps, sessionId: string): Promise<boolean> {
  const s = await deps.db('sessions').where({ id: sessionId }).first('fresh_otp_at');
  return !!s?.fresh_otp_at && Date.now() - new Date(s.fresh_otp_at).getTime() < FRESH_OTP_MINUTES * 60 * 1000;
}

/**
 * CSRF guard for cookie sign-in: any request that changes data and carries the session cookie
 * must come from one of our own web origins. Bearer-token requests are not exposed to CSRF.
 */
export function csrfGuard(allowedOrigins: string[]): RequestHandler {
  const safe = new Set(['GET', 'HEAD', 'OPTIONS']);
  return (req: Request, _res: Response, next: NextFunction) => {
    if (safe.has(req.method)) return next();
    if (req.get('authorization')?.startsWith('Bearer ')) return next();
    if (!readCookie(req, SESSION_COOKIE) && !readCookie(req, ADMIN_COOKIE)) return next();
    const origin = req.get('origin');
    if (!origin || !allowedOrigins.includes(origin)) {
      return next(new HttpError(403, 'bad_origin', 'Request blocked.'));
    }
    next();
  };
}
