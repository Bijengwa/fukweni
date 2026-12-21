import type { Deps } from '../lib/deps.js';
import { generateOtp, hmac, randomToken, safeEqual } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { hit } from './rateLimit.js';
import { otpMessage } from './sms.js';
import { maskEmail, maskPhone } from './email.js';

// A short code that proves a person owns the phone or email they gave. Kept in Redis only, as an HMAC.
const TTL_SECONDS = 600;
const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 60;

export type Channel = 'sms' | 'email';

interface Pending {
  userId: string;
  channel: Channel;
  target: string;
  mac: string;
  attempts: number;
}

function mac(deps: Deps, requestId: string, code: string): Buffer {
  return hmac(deps.config.OTP_PEPPER, `verify:${requestId}:${code}`);
}

export async function sendContactCode(
  deps: Deps,
  user: { id: string; phone_number: string | null; email: string | null; phone_number_verified: boolean; email_verified: boolean },
  channel: Channel,
): Promise<{ requestId: string; channel: Channel; sentTo: string; expiresIn: number; resendAfter: number }> {
  const target = channel === 'sms' ? user.phone_number : user.email;
  if (!target) throw new HttpError(400, 'no_contact', channel === 'sms' ? 'Add a phone number first.' : 'Add an email first.');
  if (channel === 'email' && !deps.email.enabled) throw new HttpError(503, 'email_unavailable', 'Email codes are not available yet. Use your phone.');
  if ((channel === 'sms' && user.phone_number_verified) || (channel === 'email' && user.email_verified)) {
    throw new HttpError(409, 'already_verified', 'This is already verified.');
  }
  const cool = await deps.redis.ttl(`vc:cool:${user.id}:${channel}`);
  if (cool > 0) throw new HttpError(429, 'too_many_requests', 'Wait a moment before asking for a new code.', { retryAfter: cool });
  const day = await hit(deps.redis, `vc:day:${user.id}`, 8, 86400);
  if (!day.allowed) throw new HttpError(429, 'too_many_requests', 'Too many codes today. Try again tomorrow.', { retryAfter: day.retryAfter });
  if (channel === 'sms') {
    const budget = await hit(deps.redis, 'otp:sms-budget', deps.config.SMS_DAILY_CAP, 86400);
    if (!budget.allowed) throw new HttpError(503, 'sms_unavailable', 'Codes are paused for a short time. Try again later.');
  }

  const requestId = randomToken(16);
  const code = generateOtp();
  const pending: Pending = { userId: user.id, channel, target, mac: mac(deps, requestId, code).toString('base64'), attempts: 0 };
  await deps.redis.set(`vc:${requestId}`, JSON.stringify(pending), 'EX', TTL_SECONDS);
  await deps.redis.set(`vc:cool:${user.id}:${channel}`, '1', 'EX', COOLDOWN_SECONDS);
  if (channel === 'sms') await deps.sms.send(target, otpMessage(code));
  else await deps.email.send(target, 'Your Fukweni code', `Your Fukweni code is ${code}. It expires in 10 minutes. Never share it with anyone.`);
  return {
    requestId,
    channel,
    sentTo: channel === 'sms' ? maskPhone(target) : maskEmail(target),
    expiresIn: TTL_SECONDS,
    resendAfter: COOLDOWN_SECONDS,
  };
}

/** Checks a code. Returns the channel and contact it proved, or null when wrong (the code dies after 5 wrong tries). */
export async function checkContactCode(
  deps: Deps,
  userId: string,
  requestId: string,
  code: string,
): Promise<{ channel: Channel; target: string } | null> {
  const key = `vc:${requestId}`;
  const raw = await deps.redis.get(key);
  if (!raw) return null;
  const pending = JSON.parse(raw) as Pending;
  if (pending.userId !== userId) return null;
  if (!safeEqual(mac(deps, requestId, code), Buffer.from(pending.mac, 'base64'))) {
    pending.attempts += 1;
    if (pending.attempts >= MAX_ATTEMPTS) await deps.redis.del(key);
    else await deps.redis.set(key, JSON.stringify(pending), 'KEEPTTL');
    return null;
  }
  await deps.redis.del(key);
  return { channel: pending.channel, target: pending.target };
}
