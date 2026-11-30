import type { Knex } from 'knex';

import { config } from '../config.js';
import { hashOtp, newOtpCode, safeEqualHex } from '../lib/crypto.js';
import { ApiError } from '../lib/errors.js';
import type { SmsSender } from '../lib/sms.js';

export type OtpPurpose = 'login' | 'phone_change';

type RequestArgs = { phone: string; deviceId: string; ip: string | null; purpose: OtpPurpose };

async function countSince(trx: Knex.Transaction, col: 'phone' | 'device_id' | 'ip', value: string, seconds: number) {
  const row = await trx('otp_codes')
    .where(col, value)
    .where('created_at', '>', trx.raw(`now() - (? * interval '1 second')`, [seconds]))
    .count<{ count: string }>({ count: '*' })
    .first();
  return Number(row?.count ?? 0);
}

async function oldestSince(trx: Knex.Transaction, col: 'phone' | 'device_id' | 'ip', value: string, seconds: number) {
  const row = await trx('otp_codes')
    .where(col, value)
    .where('created_at', '>', trx.raw(`now() - (? * interval '1 second')`, [seconds]))
    .min<{ min: Date | null }>({ min: 'created_at' })
    .first();
  return row?.min ? new Date(row.min) : null;
}

function tooMany(message: string, retryAfterSeconds: number): ApiError {
  return new ApiError(429, 'too_many_requests', message, { retryAfterSeconds: Math.max(1, Math.ceil(retryAfterSeconds)) });
}

/**
 * Check every limit, then create and send a code. Limits protect the SMS budget:
 * a cooldown per phone, hourly and daily caps per phone, a daily cap per device and an hourly cap per IP.
 */
export async function requestOtp(db: Knex, sms: SmsSender, a: RequestArgs): Promise<{ cooldownSeconds: number; expiresInSeconds: number }> {
  const o = config.otp;
  const code = newOtpCode();

  await db.transaction(async (trx) => {
    // One request per phone at a time, so parallel requests cannot slip past the limits.
    await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`otp:${a.phone}`]);

    const last = await trx('otp_codes').where({ phone: a.phone }).orderBy('created_at', 'desc').first();
    if (last) {
      const waited = (Date.now() - new Date(last.created_at).getTime()) / 1000;
      if (waited < o.resendCooldownSeconds) throw tooMany('Please wait before asking for a new code.', o.resendCooldownSeconds - waited);
    }

    const limits: ['phone' | 'device_id' | 'ip', string | null, number, number, string][] = [
      ['phone', a.phone, 3600, o.perPhonePerHour, 'Too many codes for this number. Try again later.'],
      ['phone', a.phone, 86400, o.perPhonePerDay, 'Too many codes for this number today. Try again tomorrow.'],
      ['device_id', a.deviceId, 86400, o.perDevicePerDay, 'Too many codes from this phone today. Try again tomorrow.'],
      ['ip', a.ip, 3600, o.perIpPerHour, 'Too many requests from this network. Try again later.'],
    ];
    for (const [col, value, window, max, msg] of limits) {
      if (!value) continue;
      if ((await countSince(trx, col, value, window)) >= max) {
        const oldest = await oldestSince(trx, col, value, window);
        const retry = oldest ? window - (Date.now() - oldest.getTime()) / 1000 : window;
        throw tooMany(msg, retry);
      }
    }

    // Only the newest code works.
    await trx('otp_codes')
      .where({ phone: a.phone, purpose: a.purpose })
      .whereNull('consumed_at')
      .update({ consumed_at: trx.fn.now() });

    await trx('otp_codes').insert({
      phone: a.phone,
      purpose: a.purpose,
      code_hash: hashOtp(a.phone, code),
      expires_at: new Date(Date.now() + o.ttlSeconds * 1000),
      device_id: a.deviceId,
      ip: a.ip,
    });
  });

  // Swahili first, then English. Kept under 160 characters (one SMS).
  const minutes = Math.round(o.ttlSeconds / 60);
  try {
    await sms.send(a.phone, `Fukweni: ${code} ni namba yako ya siri. Usimpe mtu. / Your code, do not share it. Valid ${minutes} min.`);
  } catch (err) {
    console.error(err);
    throw new ApiError(502, 'sms_failed', 'We could not send the SMS. Please try again in a minute.', {
      retryAfterSeconds: o.resendCooldownSeconds,
    });
  }

  return { cooldownSeconds: o.resendCooldownSeconds, expiresInSeconds: o.ttlSeconds };
}

/**
 * Check a code. Wrong codes count against the code; after the limit it stops working
 * and the user must ask for a new one.
 *
 * Returns null when the code is right, or the error to show. With consume: false a right
 * code stays usable, so two codes can be checked before either is used up.
 * It does not throw, so the
 * caller's transaction commits and the wrong-try count is saved.
 */
export async function checkOtp(
  trx: Knex.Transaction,
  phone: string,
  purpose: OtpPurpose,
  code: string,
  opts: { consume?: boolean } = {},
): Promise<ApiError | null> {
  const row = await trx('otp_codes')
    .where({ phone, purpose })
    .whereNull('consumed_at')
    .where('expires_at', '>', trx.fn.now())
    .orderBy('created_at', 'desc')
    .forUpdate()
    .first();

  if (!row) return new ApiError(400, 'code_expired', 'This code has expired. Ask for a new code.');

  const max = config.otp.maxAttempts;
  if (row.attempts >= max) return new ApiError(400, 'too_many_attempts', 'Too many wrong tries. Ask for a new code.');

  if (!safeEqualHex(hashOtp(phone, code), row.code_hash)) {
    const attempts = row.attempts + 1;
    await trx('otp_codes')
      .where({ id: row.id })
      .update({ attempts, ...(attempts >= max ? { consumed_at: trx.fn.now() } : {}) });
    if (attempts >= max) return new ApiError(400, 'too_many_attempts', 'Too many wrong tries. Ask for a new code.');
    return new ApiError(400, 'wrong_code', 'That code is not right.', { attemptsLeft: max - attempts });
  }

  if (opts.consume !== false) await trx('otp_codes').where({ id: row.id }).update({ consumed_at: trx.fn.now() });
  return null;
}

/** Use up the current code for this phone (after checking it with consume: false). */
export async function consumeOtp(trx: Knex.Transaction, phone: string, purpose: OtpPurpose): Promise<void> {
  await trx('otp_codes').where({ phone, purpose }).whereNull('consumed_at').update({ consumed_at: trx.fn.now() });
}
