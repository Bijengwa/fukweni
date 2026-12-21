import type { Request } from 'express';
import type { Deps } from '../lib/deps.js';
import { generateOtp, hmac, randomToken, safeEqual } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { hit } from './rateLimit.js';
import { otpMessage } from './sms.js';

export const OTP_TTL_SECONDS = 300;
export const OTP_MAX_ATTEMPTS = 3;
export const LIMITS = {
  perPhonePerDay: 5,
  perDevicePerDay: 10,
  perIpPerHour: 20,
};
const COOLDOWNS = [60, 120, 300];

export type OtpPurpose = 'sign_in' | 'step_up' | 'staff_invite';

export function phoneKey(deps: Deps, phone: string): string {
  return hmac(deps.config.PHONE_HASH_KEY, phone).toString('base64url');
}

function codeMac(deps: Deps, requestId: string, code: string): Buffer {
  return hmac(deps.config.OTP_PEPPER, `${requestId}:${code}`);
}

function tooMany(retryAfter: number): HttpError {
  return new HttpError(429, 'too_many_requests', 'Too many requests. Try again later.', { retryAfter });
}

/**
 * Sends a code. The reply is the same whether or not the number has an account, so nobody can test numbers.
 * Limits: per IP, per device, per phone, a growing wait between resends, and a daily SMS budget.
 */
export async function requestOtp(
  deps: Deps,
  req: Request,
  input: { phone: string; deviceId: string; purpose: OtpPurpose; userId?: string },
): Promise<{ requestId: string; expiresIn: number; resendAfter: number }> {
  const { redis } = deps;
  const pk = phoneKey(deps, input.phone);

  const ip = await hit(redis, `otp:ip:${req.ip}`, LIMITS.perIpPerHour, 3600);
  if (!ip.allowed) throw tooMany(ip.retryAfter);
  const dev = await hit(redis, `otp:dev:${input.deviceId}`, LIMITS.perDevicePerDay, 86400);
  if (!dev.allowed) throw tooMany(dev.retryAfter);

  const coolTtl = await redis.ttl(`otp:cool:${pk}`);
  if (coolTtl > 0) throw tooMany(coolTtl);

  const day = await hit(redis, `otp:phone:${pk}`, LIMITS.perPhonePerDay, 86400);
  if (!day.allowed) throw tooMany(day.retryAfter);
  const budget = await hit(redis, 'otp:sms-budget', deps.config.SMS_DAILY_CAP, 86400);
  if (!budget.allowed) throw new HttpError(503, 'sms_unavailable', 'Codes are paused for a short time. Try again later.');

  const resendAfter = COOLDOWNS[Math.min(day.count - 1, COOLDOWNS.length - 1)] ?? 300;
  await redis.set(`otp:cool:${pk}`, '1', 'EX', resendAfter);

  const requestId = randomToken(16);
  const code = generateOtp();
  await redis
    .multi()
    .hset(`otp:req:${requestId}`, {
      mac: codeMac(deps, requestId, code).toString('base64'),
      phone: input.phone,
      deviceId: input.deviceId,
      purpose: input.purpose,
      userId: input.userId ?? '',
      attempts: '0',
    })
    .expire(`otp:req:${requestId}`, OTP_TTL_SECONDS)
    .exec();

  try {
    await deps.sms.send(input.phone, otpMessage(code));
  } catch (err) {
    req.log?.error({ err }, 'sms send failed');
  }
  return { requestId, expiresIn: OTP_TTL_SECONDS, resendAfter };
}

// Counts the try and reads the stored code in one atomic step, so parallel guesses cannot beat the try limit.
const CHECK_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 0 then return {'missing'} end
if redis.call('HGET', KEYS[1], 'deviceId') ~= ARGV[1] then return {'missing'} end
local n = redis.call('HINCRBY', KEYS[1], 'attempts', 1)
if n > tonumber(ARGV[2]) then redis.call('DEL', KEYS[1]) return {'too_many'} end
return {'ok', redis.call('HGET', KEYS[1], 'mac'), redis.call('HGET', KEYS[1], 'phone'),
        redis.call('HGET', KEYS[1], 'purpose'), redis.call('HGET', KEYS[1], 'userId'), tostring(n)}
`;

export type VerifyResult =
  | { ok: true; phone: string; purpose: OtpPurpose; userId: string | null }
  | { ok: false; reason: 'invalid' | 'too_many' };

export async function verifyOtp(
  deps: Deps,
  input: { requestId: string; code: string; deviceId: string },
): Promise<VerifyResult> {
  const key = `otp:req:${input.requestId}`;
  const res = (await deps.redis.eval(CHECK_SCRIPT, 1, key, input.deviceId, OTP_MAX_ATTEMPTS)) as string[];
  if (res[0] === 'too_many') return { ok: false, reason: 'too_many' };
  if (res[0] !== 'ok') return { ok: false, reason: 'invalid' };
  const [, mac, phone, purpose, userId, attempts] = res as [string, string, string, OtpPurpose, string, string];

  const matches = safeEqual(Buffer.from(mac, 'base64'), codeMac(deps, input.requestId, input.code));
  if (!matches) {
    if (Number(attempts) >= OTP_MAX_ATTEMPTS) {
      await deps.redis.del(key);
      return { ok: false, reason: 'too_many' };
    }
    return { ok: false, reason: 'invalid' };
  }
  // Only one request can win the code.
  if ((await deps.redis.del(key)) !== 1) return { ok: false, reason: 'invalid' };
  return { ok: true, phone, purpose, userId: userId || null };
}
