import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import { logLoginEvent } from '../lib/events.js';
import { generateOtp, hmac, randomToken, safeEqual } from '../lib/crypto.js';
import { maskEmail, maskPhone } from './email.js';
import { requestOtp, verifyOtp } from './otp.js';
import { createSession, rotateSession, revokeSessions, LIFETIMES, type Client, type SessionRow } from './sessions.js';
import { ACCESS_TOKEN_SECONDS } from './tokens.js';
import {
  APP_AUDIENCE,
  SESSION_COOKIE,
  clearSessionCookie,
  readCookie,
  requireAuth,
  setSessionCookie,
} from './middleware.js';

const RECYCLED_NUMBER_DAYS = 365;
export const DELETE_UNDO_DAYS = 30;

const deviceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);
const clientSchema = z.enum(['mobile', 'web']).default('mobile');

export function deviceIdOf(req: Request): string {
  const parsed = deviceIdSchema.safeParse(req.get('x-device-id'));
  if (!parsed.success) throw new HttpError(400, 'device_id_required', 'Missing or invalid X-Device-Id header.');
  return parsed.data;
}

export function clientOf(req: Request): 'mobile' | 'web' {
  return clientSchema.parse(req.get('x-client') ?? undefined);
}

export async function issue(
  deps: Deps,
  res: Response,
  client: Client,
  session: SessionRow,
  token: string,
  stage: string,
  remember = true,
) {
  if (client === 'web') {
    setSessionCookie(res, token, remember ? LIFETIMES.web.idleMs : null);
    return {};
  }
  const accessToken = await deps.tokens.sign({ sub: session.user_id, sid: session.id, stg: stage, aud: APP_AUDIENCE });
  return { accessToken, accessTokenExpiresIn: ACCESS_TOKEN_SECONDS, sessionToken: token };
}

export function authRoutes(deps: Deps): Router {
  const r = Router();

  // Step 1: ask for a code.
  r.post('/otp/request', async (req, res) => {
    const body = z.strictObject({ phone: z.string().min(6).max(20) }).parse(req.body);
    const deviceId = deviceIdOf(req);
    if (!(await deps.botCheck.verify(req))) throw new HttpError(400, 'bot_check_failed', 'Please try again.');
    const phone = normalizePhone(body.phone, deps.config.ALLOWED_COUNTRIES);
    if (!phone) throw new HttpError(400, 'invalid_phone', 'Enter a valid mobile number.');
    const out = await requestOtp(deps, req, { phone, deviceId, purpose: 'sign_in' });
    res.status(202).json({ ...out, message: 'If this number can receive SMS, a code is on the way.' });
  });

  // Step 2: check the code. Creates the account only after the number is proven.
  r.post('/otp/verify', async (req, res) => {
    const body = z.strictObject({ requestId: z.string().min(10).max(64), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const deviceId = deviceIdOf(req);
    const client = clientOf(req);
    const result = await verifyOtp(deps, { ...body, deviceId });
    if (!result.ok) {
      await logLoginEvent(deps.db, req, { kind: 'otp_failed', details: { reason: result.reason } });
      if (result.reason === 'too_many') throw new HttpError(429, 'code_dead', 'Too many wrong tries. Ask for a new code.');
      throw new HttpError(400, 'wrong_code', 'The code is wrong or has expired.');
    }
    if (result.purpose !== 'sign_in') throw new HttpError(400, 'wrong_code', 'The code is wrong or has expired.');

    let user = await deps.db('users').where({ phone_number: result.phone }).first();
    let kind = 'sign_in';
    if (!user) {
      [user] = await deps.db('users')
        .insert({ phone_number: result.phone, phone_number_verified: true, account_stage: 'needs_profile' })
        .returning('*');
      kind = 'sign_up';
    } else {
      // Deleted less than 30 days ago: signing in again cancels the deletion.
      if (user.status === 'deleted' && user.deletion_requested_at && user.deletion_requested_by === user.id &&
          Date.now() - new Date(user.deletion_requested_at).getTime() < DELETE_UNDO_DAYS * 86400_000) {
        [user] = await deps.db('users').where({ id: user.id })
          .update({ status: 'active', deletion_requested_at: null, deletion_requested_by: null }).returning('*');
        await deps.db('data_requests').where({ user_id: user.id, kind: 'delete', status: 'pending' })
          .update({ status: 'rejected', completed_at: new Date() });
        kind = 'deletion_cancelled';
      }
      if (user.status !== 'active') throw new HttpError(403, 'account_unavailable', 'This account cannot sign in.');
      if (user.locked_reason === 'guardian_paused') {
        throw new HttpError(423, 'paused_by_guardian', 'Your parent or guardian has paused this account.');
      }
      const lastLogin = user.last_login_at ? new Date(user.last_login_at).getTime() : 0;
      const stale = lastLogin > 0 && Date.now() - lastLogin > RECYCLED_NUMBER_DAYS * 24 * 60 * 60 * 1000;
      if (stale || user.locked_reason) {
        if (!user.locked_reason) {
          await deps.db('users').where({ id: user.id }).update({ locked_reason: 'recycled_number_check' });
        }
        await logLoginEvent(deps.db, req, { userId: user.id, kind: 'locked' });
        throw new HttpError(423, 'confirmation_required', 'This account needs a check before it can open.');
      }
    }

    const { session, token } = await createSession(deps.db, {
      userId: user.id,
      client,
      deviceId,
      ip: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      fresh: true,
    });
    await deps.db('users').where({ id: user.id }).update({ last_login_at: new Date(), phone_number_verified: true });
    await logLoginEvent(deps.db, req, { userId: user.id, sessionId: session.id, kind });
    const tokens = await issue(deps, res, client, session, token, user.account_stage);
    res.json({ ...tokens, user: { id: user.id, stage: user.account_stage, isNew: kind === 'sign_up' } });
  });

  // Swap the session token for a new one (and a new access token on mobile).
  r.post('/refresh', async (req, res) => {
    const client = clientOf(req);
    const token =
      client === 'web'
        ? readCookie(req, SESSION_COOKIE)
        : z.strictObject({ sessionToken: z.string().min(20).max(100) }).parse(req.body).sessionToken;
    if (!token) throw new HttpError(401, 'sign_in_required', 'Sign in to continue.');
    const deviceId = client === 'mobile' ? deviceIdOf(req) : (req.get('x-device-id') ?? null);
    const result = await rotateSession(deps.db, deps.redis, token, client === 'mobile' ? deviceId : null);
    if (result.kind === 'race') throw new HttpError(409, 'refresh_in_progress', 'Try again in a moment.');
    if (result.kind === 'reuse') {
      await logLoginEvent(deps.db, req, { userId: result.userId, sessionId: result.sessionId, kind: 'token_reuse' });
      if (client === 'web') clearSessionCookie(res);
      throw new HttpError(401, 'session_ended', 'For your safety, sign in again.');
    }
    if (result.kind === 'invalid' || result.session.client !== client) {
      if (client === 'web') clearSessionCookie(res);
      throw new HttpError(401, 'sign_in_required', 'Sign in to continue.');
    }
    const user = await deps.db('users').where({ id: result.session.user_id }).first('account_stage', 'status');
    if (!user || user.status !== 'active') throw new HttpError(401, 'sign_in_required', 'Sign in to continue.');
    const tokens = await issue(deps, res, client, result.session, result.token, user.account_stage, result.session.remember);
    res.json({ ...tokens, user: { id: result.session.user_id, stage: user.account_stage } });
  });

  r.post('/logout', requireAuth, async (req, res) => {
    await revokeSessions(deps.db, deps.redis, { userId: req.auth!.userId, sessionId: req.auth!.sessionId }, 'logout');
    await logLoginEvent(deps.db, req, { userId: req.auth!.userId, sessionId: req.auth!.sessionId, kind: 'logout' });
    clearSessionCookie(res);
    res.status(204).end();
  });

  r.post('/logout-all', requireAuth, async (req, res) => {
    await revokeSessions(deps.db, deps.redis, { userId: req.auth!.userId }, 'logout_all');
    await logLoginEvent(deps.db, req, { userId: req.auth!.userId, kind: 'logout_all' });
    clearSessionCookie(res);
    res.status(204).end();
  });

  // Devices page.
  r.get('/sessions', requireAuth, async (req, res) => {
    const rows = await deps.db('sessions')
      .where({ user_id: req.auth!.userId })
      .whereNull('revoked_at')
      .andWhere('expires_at', '>', new Date())
      .orderBy('last_used_at', 'desc')
      .select('id', 'client', 'device_name', 'user_agent', 'ip_address', 'created_at', 'last_used_at');
    res.json({ sessions: rows.map((s) => ({ ...s, current: s.id === req.auth!.sessionId })) });
  });

  r.delete('/sessions/:id', requireAuth, async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const ended = await revokeSessions(deps.db, deps.redis, { userId: req.auth!.userId, sessionId: id }, 'user_revoked');
    if (ended.length === 0) throw new HttpError(404, 'not_found', 'Session not found.');
    res.status(204).end();
  });

  // Fresh code for sensitive actions. It goes to the verified phone, or to the verified email when the phone is not verified.
  // The contact comes from the account, never from the request.
  r.post('/step-up/request', requireAuth, async (req, res) => {
    const deviceId = deviceIdOf(req);
    const user = await deps.db('users').where({ id: req.auth!.userId })
      .first('phone_number', 'phone_number_verified', 'email', 'email_verified');
    if (user?.phone_number && user.phone_number_verified) {
      const out = await requestOtp(deps, req, { phone: user.phone_number, deviceId, purpose: 'step_up', userId: req.auth!.userId });
      return res.status(202).json({ ...out, channel: 'sms', sentTo: maskPhone(user.phone_number) });
    }
    if (!user?.email || !user.email_verified || !deps.email.enabled) {
      throw new HttpError(400, 'no_verified_contact', 'Verify your email or phone first.');
    }
    const cool = await deps.redis.ttl(`su:cool:${req.auth!.userId}`);
    if (cool > 0) throw new HttpError(429, 'too_many_requests', 'Wait a moment before asking for a new code.', { retryAfter: cool });
    const requestId = randomToken(16);
    const code = generateOtp();
    const pending = { userId: req.auth!.userId, mac: hmac(deps.config.OTP_PEPPER, `stepup:${requestId}:${code}`).toString('base64'), attempts: 0 };
    await deps.redis.set(`su:${requestId}`, JSON.stringify(pending), 'EX', 600);
    await deps.redis.set(`su:cool:${req.auth!.userId}`, '1', 'EX', 60);
    await deps.email.send(user.email, 'Your Fukweni confirmation code', `Your Fukweni code is ${code}. It expires in 10 minutes. Never share it with anyone.`);
    res.status(202).json({ requestId, channel: 'email', sentTo: maskEmail(user.email), expiresIn: 600, resendAfter: 60 });
  });

  r.post('/step-up/verify', requireAuth, async (req, res) => {
    const body = z.strictObject({ requestId: z.string().min(10).max(64), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const wrong = new HttpError(400, 'wrong_code', 'The code is wrong or has expired.');
    const emailKey = `su:${body.requestId}`;
    const raw = await deps.redis.get(emailKey);
    if (raw) {
      const pending = JSON.parse(raw) as { userId: string; mac: string; attempts: number };
      if (pending.userId !== req.auth!.userId) throw wrong;
      if (!safeEqual(hmac(deps.config.OTP_PEPPER, `stepup:${body.requestId}:${body.code}`), Buffer.from(pending.mac, 'base64'))) {
        pending.attempts += 1;
        if (pending.attempts >= 5) await deps.redis.del(emailKey);
        else await deps.redis.set(emailKey, JSON.stringify(pending), 'KEEPTTL');
        throw wrong;
      }
      await deps.redis.del(emailKey);
    } else {
      const result = await verifyOtp(deps, { ...body, deviceId: deviceIdOf(req) });
      if (!result.ok || result.purpose !== 'step_up' || result.userId !== req.auth!.userId) throw wrong;
    }
    await deps.db('sessions').where({ id: req.auth!.sessionId }).update({ fresh_otp_at: new Date() });
    await logLoginEvent(deps.db, req, { userId: req.auth!.userId, sessionId: req.auth!.sessionId, kind: 'step_up' });
    res.status(204).end();
  });

  return r;
}
