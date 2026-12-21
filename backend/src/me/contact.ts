import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { logLoginEvent } from '../lib/events.js';
import { checkPhone } from '../lib/phone.js';
import { hit } from '../auth/rateLimit.js';
import { requireFreshOtp } from '../auth/middleware.js';
import { cancelChangeCode, checkCode, sendChangeCode } from '../auth/contactVerify.js';
import { maskEmail, maskPhone } from '../auth/email.js';

/**
 * Change the phone or email on an account. Two proofs are needed:
 * 1. the person confirmed it is them with a fresh code to a contact already verified (step-up), and
 * 2. the person typed the code sent to the NEW contact.
 * Only then does the account change. Until then the old verified contact stays exactly as it was.
 */
export function contactRoutes(deps: Deps): Router {
  const r = Router();

  const requestBody = z.discriminatedUnion('channel', [
    z.strictObject({ channel: z.literal('sms'), phone: z.string().trim().min(4).max(24) }),
    z.strictObject({ channel: z.literal('email'), email: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address.')) }),
  ]);

  r.post('/request', requireFreshOtp(deps), async (req, res) => {
    const body = requestBody.parse(req.body);
    const userId = req.auth!.userId;
    const user = await deps.db('users').where({ id: userId }).first('phone_number', 'phone_number_verified', 'email', 'email_verified');
    let target: string;
    if (body.channel === 'sms') {
      const checked = checkPhone(body.phone, deps.config.ALLOWED_COUNTRIES);
      if (!checked.ok) {
        const message = checked.reason === 'country' ? 'Numbers from this country cannot be used on Fukweni yet.'
          : checked.reason === 'not_mobile' ? 'Use a mobile number that can receive SMS.'
          : 'This phone number is not valid. Check it and try again.';
        throw new HttpError(422, checked.reason === 'country' ? 'country_not_supported' : 'invalid_phone', message, { fields: ['phone'] });
      }
      target = checked.e164;
      if (user?.phone_number === target && user.phone_number_verified) throw new HttpError(409, 'same_contact', 'This is already your verified number.');
    } else {
      target = body.email;
      if (user?.email?.toLowerCase() === target && user.email_verified) throw new HttpError(409, 'same_contact', 'This is already your verified email.');
    }
    // Whether another account uses this contact is NOT checked here, so this endpoint cannot be used to find out
    // who is on Fukweni. It is checked after the code proves the person owns the contact.
    const sent = await sendChangeCode(deps, { userId, sessionId: req.auth!.sessionId, channel: body.channel, target });
    res.status(202).json(sent);
  });

  r.post('/confirm', async (req, res) => {
    const body = z.strictObject({ requestId: z.string().min(10).max(64), code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.') }).parse(req.body);
    const userId = req.auth!.userId;
    const tries = await hit(deps.redis, `vc:try:${userId}`, 20, 3600);
    if (!tries.allowed) throw new HttpError(429, 'too_many_requests', 'Too many tries. Try again later.', { retryAfter: tries.retryAfter });

    const result = await checkCode(deps, { userId, sessionId: req.auth!.sessionId, requestId: body.requestId, code: body.code, purpose: 'change' });
    if (!result.ok) {
      if (result.reason === 'wrong') throw new HttpError(400, 'wrong_code', `The code is wrong. ${result.attemptsLeft} ${result.attemptsLeft === 1 ? 'try' : 'tries'} left.`, { attemptsLeft: result.attemptsLeft });
      if (result.reason === 'locked') throw new HttpError(400, 'code_locked', 'Too many wrong codes. Ask for a new code.');
      throw new HttpError(410, 'code_expired', 'This code has expired. Ask for a new code.');
    }

    const { channel, target } = result;
    const column = channel === 'sms' ? 'phone_number' : 'email';
    const verifiedColumn = channel === 'sms' ? 'phone_number_verified' : 'email_verified';
    const before = await deps.db('users').where({ id: userId }).first('phone_number', 'phone_number_verified', 'email', 'email_verified');

    await deps.db.transaction(async (trx) => {
      const other = await trx('users').where(column, target).whereNot({ id: userId }).forUpdate().first('id', verifiedColumn);
      if (other?.[verifiedColumn]) {
        throw new HttpError(409, 'contact_in_use', channel === 'sms' ? 'This number is already used by another Fukweni account.' : 'This email is already used by another Fukweni account.');
      }
      // Someone else typed this contact but never proved it. The person who just proved it owns it, so it is freed.
      if (other) await trx('users').where({ id: other.id }).update({ [column]: null, [verifiedColumn]: false });
      try {
        await trx('users').where({ id: userId }).update({ [column]: target, [verifiedColumn]: true });
      } catch (err) {
        if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'contact_in_use', 'This contact is already used by another Fukweni account.');
        throw err;
      }
      await audit(trx, req, { actorUserId: userId, action: `account.${channel === 'sms' ? 'phone' : 'email'}_changed`, targetType: 'user', targetId: userId, details: { freedFromUnverified: !!other } });
    });
    await logLoginEvent(deps.db, req, { userId, sessionId: req.auth!.sessionId, kind: 'contact_changed', details: { channel } });

    // Tell the old verified contact, so a stolen session cannot quietly take the account.
    const old = channel === 'sms' ? before?.phone_number : before?.email;
    const oldVerified = channel === 'sms' ? before?.phone_number_verified : before?.email_verified;
    if (old && oldVerified && old !== target) {
      const notice = channel === 'sms'
        ? deps.sms.send(old, 'Fukweni: namba ya simu ya akaunti yako imebadilishwa. Kama si wewe, wasiliana nasi mara moja.')
        : deps.email.enabled
          ? deps.email.send(old, 'Your Fukweni email was changed', 'The email on your Fukweni account was just changed. If this was not you, contact Fukweni support right away.')
          : Promise.resolve();
      await notice.catch((err) => req.log.error({ err }, 'contact change notice failed'));
    }

    res.json({ channel, verified: true, sentTo: channel === 'sms' ? maskPhone(target) : maskEmail(target) });
  });

  r.post('/cancel', async (req, res) => {
    const body = z.strictObject({ requestId: z.string().min(10).max(64) }).parse(req.body);
    await cancelChangeCode(deps, req.auth!.userId, body.requestId);
    res.status(204).end();
  });

  return r;
}
