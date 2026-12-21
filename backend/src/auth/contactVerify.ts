import type { Deps } from '../lib/deps.js';
import { generateOtp, hmac, randomToken, safeEqual } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { hit } from './rateLimit.js';
import { otpMessage } from './sms.js';
import { maskEmail, maskPhone } from './email.js';

// A short code that proves a person owns a phone or email. Kept in Redis only, as an HMAC.
// purpose "verify": the contact already on the account. purpose "change": a NEW contact the person wants instead.
const TTL_SECONDS = 600;
const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 60;

export type Channel = 'sms' | 'email';
export type Purpose = 'verify' | 'change';

interface Pending {
  userId: string;
  channel: Channel;
  target: string;
  mac: string;
  attempts: number;
  purpose?: Purpose; // missing on codes made before "change" existed: those are "verify"
  sessionId?: string; // "change" codes only work in the session that asked for them
}

export interface SentCode {
  requestId: string;
  channel: Channel;
  sentTo: string;
  expiresIn: number;
  resendAfter: number;
}

function mac(deps: Deps, purpose: Purpose, requestId: string, code: string): Buffer {
  return hmac(deps.config.OTP_PEPPER, `${purpose}:${requestId}:${code}`);
}

async function issue(deps: Deps, p: { userId: string; channel: Channel; target: string; purpose: Purpose; sessionId?: string }): Promise<SentCode> {
  if (p.channel === 'email' && !deps.email.enabled) throw new HttpError(503, 'email_unavailable', 'Email codes are not available yet. Use your phone.');
  const coolKey = `vc:cool:${p.userId}:${p.purpose === 'verify' ? '' : 'change:'}${p.channel}`;
  const cool = await deps.redis.ttl(coolKey);
  if (cool > 0) throw new HttpError(429, 'too_many_requests', 'Wait a moment before asking for a new code.', { retryAfter: cool });
  const day = await hit(deps.redis, `vc:day:${p.userId}`, 8, 86400);
  if (!day.allowed) throw new HttpError(429, 'too_many_requests', 'Too many codes today. Try again tomorrow.', { retryAfter: day.retryAfter });
  if (p.purpose === 'change') {
    // Stops one account from flooding somebody else's phone or inbox with codes.
    const perTarget = await hit(deps.redis, `vc:target:${hmac(deps.config.OTP_PEPPER, p.target).toString('hex')}`, 3, 86400);
    if (!perTarget.allowed) throw new HttpError(429, 'too_many_requests', 'Too many codes sent to this contact today. Try again tomorrow.', { retryAfter: perTarget.retryAfter });
  }
  if (p.channel === 'sms') {
    const budget = await hit(deps.redis, 'otp:sms-budget', deps.config.SMS_DAILY_CAP, 86400);
    if (!budget.allowed) throw new HttpError(503, 'sms_unavailable', 'Codes are paused for a short time. Try again later.');
  }

  const requestId = randomToken(16);
  const code = generateOtp();
  const pending: Pending = {
    userId: p.userId,
    channel: p.channel,
    target: p.target,
    mac: mac(deps, p.purpose, requestId, code).toString('base64'),
    attempts: 0,
    purpose: p.purpose,
    sessionId: p.sessionId,
  };
  await deps.redis.set(`vc:${requestId}`, JSON.stringify(pending), 'EX', TTL_SECONDS);
  await deps.redis.set(coolKey, '1', 'EX', COOLDOWN_SECONDS);
  if (p.channel === 'sms') await deps.sms.send(p.target, otpMessage(code));
  else await deps.email.send(p.target, 'Your Fukweni code', `Your Fukweni code is ${code}. It expires in 10 minutes. Never share it with anyone.`);
  return {
    requestId,
    channel: p.channel,
    sentTo: p.channel === 'sms' ? maskPhone(p.target) : maskEmail(p.target),
    expiresIn: TTL_SECONDS,
    resendAfter: COOLDOWN_SECONDS,
  };
}

/** A code for the phone or email already on the account (the sign-up check). */
export async function sendContactCode(
  deps: Deps,
  user: { id: string; phone_number: string | null; email: string | null; phone_number_verified: boolean; email_verified: boolean },
  channel: Channel,
): Promise<SentCode> {
  const target = channel === 'sms' ? user.phone_number : user.email;
  if (!target) throw new HttpError(400, 'no_contact', channel === 'sms' ? 'Add a phone number first.' : 'Add an email first.');
  if ((channel === 'sms' && user.phone_number_verified) || (channel === 'email' && user.email_verified)) {
    throw new HttpError(409, 'already_verified', 'This is already verified.');
  }
  return issue(deps, { userId: user.id, channel, target, purpose: 'verify' });
}

/** A code for a NEW phone or email. Nothing on the account changes until this code is confirmed. */
export function sendChangeCode(deps: Deps, p: { userId: string; sessionId: string; channel: Channel; target: string }): Promise<SentCode> {
  return issue(deps, { ...p, purpose: 'change' });
}

export type CheckResult =
  | { ok: true; channel: Channel; target: string }
  | { ok: false; reason: 'expired' | 'wrong' | 'locked'; attemptsLeft: number };

/** Checks a code. The code dies after 5 wrong tries. */
export async function checkCode(deps: Deps, p: { userId: string; sessionId?: string; requestId: string; code: string; purpose: Purpose }): Promise<CheckResult> {
  const key = `vc:${p.requestId}`;
  const raw = await deps.redis.get(key);
  if (!raw) return { ok: false, reason: 'expired', attemptsLeft: 0 };
  const pending = JSON.parse(raw) as Pending;
  const purpose = pending.purpose ?? 'verify';
  if (pending.userId !== p.userId || purpose !== p.purpose) return { ok: false, reason: 'expired', attemptsLeft: 0 };
  if (purpose === 'change' && pending.sessionId !== p.sessionId) return { ok: false, reason: 'expired', attemptsLeft: 0 };
  if (!safeEqual(mac(deps, purpose, p.requestId, p.code), Buffer.from(pending.mac, 'base64'))) {
    pending.attempts += 1;
    if (pending.attempts >= MAX_ATTEMPTS) {
      await deps.redis.del(key);
      return { ok: false, reason: 'locked', attemptsLeft: 0 };
    }
    await deps.redis.set(key, JSON.stringify(pending), 'KEEPTTL');
    return { ok: false, reason: 'wrong', attemptsLeft: MAX_ATTEMPTS - pending.attempts };
  }
  await deps.redis.del(key);
  return { ok: true, channel: pending.channel, target: pending.target };
}

/** Old shape used by the sign-up check: the proved contact, or null. */
export async function checkContactCode(deps: Deps, userId: string, requestId: string, code: string): Promise<{ channel: Channel; target: string } | null> {
  const r = await checkCode(deps, { userId, requestId, code, purpose: 'verify' });
  return r.ok ? { channel: r.channel, target: r.target } : null;
}

/** Throws away a "change" code the person no longer wants. */
export async function cancelChangeCode(deps: Deps, userId: string, requestId: string): Promise<void> {
  const key = `vc:${requestId}`;
  const raw = await deps.redis.get(key);
  if (!raw) return;
  const pending = JSON.parse(raw) as Pending;
  if (pending.userId === userId && pending.purpose === 'change') await deps.redis.del(key);
}
