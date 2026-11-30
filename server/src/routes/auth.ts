import { Router } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';

import { config } from '../config.js';
import { audit } from '../lib/audit.js';
import { newToken, safeEqualHex, sha256 } from '../lib/crypto.js';
import { ApiError } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import type { SmsSender } from '../lib/sms.js';
import { createSession, rotateRefreshToken } from '../lib/tokens.js';
import { authOf, requireAuth } from '../middleware/auth.js';
import { nameMatches } from '../services/identity.js';
import { checkOtp, requestOtp } from '../services/otp.js';
import { publicUser } from './me.js';

export const phoneField = z.string().min(6).max(30).transform((v, ctx) => {
  const p = normalizePhone(v);
  if (!p) {
    ctx.addIssue({ code: 'custom', message: 'Enter a valid phone number, for example 0712 345 678.' });
    return z.NEVER;
  }
  return p;
});
export const deviceIdField = z.string().min(8).max(100);
const deviceNameField = z.string().max(120).optional();

export function authRouter(db: Knex, sms: SmsSender) {
  const r = Router();

  /** Step 1: send a code by SMS. The answer is the same whether or not the number has an account. */
  r.post('/otp/request', async (req, res) => {
    const body = z.object({ phone: phoneField, deviceId: deviceIdField }).parse(req.body);
    const out = await requestOtp(db, sms, { phone: body.phone, deviceId: body.deviceId, ip: req.ip ?? null, purpose: 'login' });
    res.status(202).json({ phone: body.phone, ...out });
  });

  /**
   * Step 2: check the code. Results:
   * - status "signed_in": tokens, user, isNewUser.
   * - status "verify_identity": the number was dormant; send the account's name to /auth/identity.
   */
  r.post('/otp/verify', async (req, res) => {
    const body = z
      .object({ phone: phoneField, code: z.string().regex(/^\d{4,8}$/), deviceId: deviceIdField, deviceName: deviceNameField })
      .parse(req.body);

    // Own transaction, so a wrong try is counted even though we then stop.
    const otpError = await db.transaction((trx) => checkOtp(trx, body.phone, 'login', body.code));
    if (otpError) throw otpError;

    const result = await db.transaction(async (trx) => {
      const user = await trx('users').where({ phone: body.phone }).forUpdate().first();

      if (!user) {
        const [created] = await trx('users').insert({ phone: body.phone }).returning('*');
        const tokens = await createSession(trx, created.id, body.deviceId, body.deviceName);
        await audit(trx, { actorUserId: created.id, action: 'user.signup', targetType: 'user', targetId: created.id, ip: req.ip });
        return { status: 'signed_in', isNewUser: true, ...tokens, user: publicUser(created) };
      }

      if (user.locked_at) throw new ApiError(423, 'account_locked', 'This account is locked. Contact Fukweni support.');

      const dormantMs = config.dormantDays * 86400_000;
      const lastSeen = user.last_login_at ? new Date(user.last_login_at).getTime() : new Date(user.created_at).getTime();
      const dormant = Date.now() - lastSeen > dormantMs;

      if (dormant) {
        const token = newToken();
        await trx('identity_challenges').insert({
          user_id: user.id,
          token_hash: sha256(token),
          device_id: body.deviceId,
          device_name: body.deviceName ?? null,
          expires_at: new Date(Date.now() + config.identityTtlSeconds * 1000),
        });
        await audit(trx, { actorUserId: null, action: 'auth.identity_check_started', targetType: 'user', targetId: user.id, ip: req.ip });
        return { status: 'verify_identity', challengeToken: token, hasName: !!user.name };
      }

      const tokens = await createSession(trx, user.id, body.deviceId, body.deviceName);
      await audit(trx, { actorUserId: user.id, action: 'auth.login', targetType: 'session', targetId: tokens.sessionId, ip: req.ip });
      return { status: 'signed_in', isNewUser: false, ...tokens, user: publicUser(user) };
    });

    res.json(result);
  });

  /**
   * Step 3 (only for dormant numbers). Either:
   * - { name }: the person proves it is their account by giving its name, or
   * - { newOwner: true }: the person says this number is new to them. The old account is
   *   detached from the number and locked, and a fresh account is made. Old roles stay with
   *   the old account; church admins must invite the real person again.
   */
  r.post('/identity', async (req, res) => {
    const body = z
      .object({ challengeToken: z.string().min(20), name: z.string().max(120).optional(), newOwner: z.literal(true).optional() })
      .refine((b) => !!b.name !== !!b.newOwner, 'Send either name or newOwner.')
      .parse(req.body);

    const result = await db.transaction(async (trx) => {
      const ch = await trx('identity_challenges')
        .where({ token_hash: sha256(body.challengeToken) })
        .whereNull('consumed_at')
        .where('expires_at', '>', trx.fn.now())
        .forUpdate()
        .first();
      if (!ch || !safeEqualHex(sha256(body.challengeToken), ch.token_hash)) {
        throw new ApiError(400, 'challenge_expired', 'This step has expired. Please start again.');
      }
      if (ch.attempts >= config.identityMaxAttempts) {
        throw new ApiError(400, 'too_many_attempts', 'Too many wrong tries. Please start again.');
      }
      const user = await trx('users').where({ id: ch.user_id }).forUpdate().first();
      if (!user || user.locked_at || !user.phone) throw new ApiError(400, 'challenge_expired', 'Please start again.');

      if (body.newOwner) {
        await trx('identity_challenges').where({ id: ch.id }).update({ consumed_at: trx.fn.now() });
        await trx('users')
          .where({ id: user.id })
          .update({ phone: null, previous_phone: user.phone, locked_at: trx.fn.now(), updated_at: trx.fn.now() });
        await trx('sessions')
          .where({ user_id: user.id })
          .whereNull('revoked_at')
          .update({ revoked_at: trx.fn.now(), revoked_reason: 'phone_recycled' });
        const [created] = await trx('users').insert({ phone: user.phone }).returning('*');
        await audit(trx, {
          actorUserId: created.id,
          action: 'user.phone_recycled',
          targetType: 'user',
          targetId: user.id,
          details: { newUserId: created.id },
          ip: req.ip,
        });
        const tokens = await createSession(trx, created.id, ch.device_id, ch.device_name ?? undefined);
        return { ok: true as const, data: { status: 'signed_in', isNewUser: true, ...tokens, user: publicUser(created) } };
      }

      // An account with no name cannot be checked by name.
      if (!user.name || !nameMatches(user.name, body.name!)) {
        const attempts = ch.attempts + 1;
        await trx('identity_challenges')
          .where({ id: ch.id })
          .update({ attempts, ...(attempts >= config.identityMaxAttempts ? { consumed_at: trx.fn.now() } : {}) });
        await audit(trx, { action: 'auth.identity_check_failed', targetType: 'user', targetId: user.id, ip: req.ip });
        return { ok: false as const, attemptsLeft: Math.max(0, config.identityMaxAttempts - attempts) };
      }

      await trx('identity_challenges').where({ id: ch.id }).update({ consumed_at: trx.fn.now() });
      const tokens = await createSession(trx, user.id, ch.device_id, ch.device_name ?? undefined);
      await audit(trx, { actorUserId: user.id, action: 'auth.login_after_identity_check', targetType: 'session', targetId: tokens.sessionId, ip: req.ip });
      return { ok: true as const, data: { status: 'signed_in', isNewUser: false, ...tokens, user: publicUser(user) } };
    });

    if (!result.ok) {
      throw new ApiError(400, result.attemptsLeft > 0 ? 'name_mismatch' : 'too_many_attempts', 'That name does not match this account.', {
        attemptsLeft: result.attemptsLeft,
      });
    }
    res.json(result.data);
  });

  r.post('/refresh', async (req, res) => {
    const { refreshToken } = z.object({ refreshToken: z.string().min(20).max(200) }).parse(req.body);
    const out = await rotateRefreshToken(db, refreshToken);
    if (!out.ok) {
      if (out.reason === 'reused') {
        await audit(db, { action: 'auth.refresh_token_reused', ip: req.ip, details: { session: refreshToken.split('.')[0] } });
      }
      throw new ApiError(401, 'session_ended', 'Please log in again.');
    }
    res.json(out.tokens);
  });

  r.post('/logout', requireAuth(db), async (req, res) => {
    const { userId, sessionId } = authOf(req);
    await db('sessions').where({ id: sessionId }).whereNull('revoked_at').update({ revoked_at: db.fn.now(), revoked_reason: 'logout' });
    await audit(db, { actorUserId: userId, action: 'auth.logout', targetType: 'session', targetId: sessionId, ip: req.ip });
    res.status(204).end();
  });

  return r;
}
