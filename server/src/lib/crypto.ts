import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

import { config } from '../config.js';

/** A numeric code like "048213". */
export function newOtpCode(length: number = config.otp.length): string {
  let s = '';
  for (let i = 0; i < length; i++) s += String(randomInt(0, 10));
  return s;
}

/** OTP codes are short, so they are hashed with a server secret (HMAC), bound to the phone. */
export function hashOtp(phone: string, code: string): string {
  return createHmac('sha256', config.otpSecret).update(`${phone}:${code}`).digest('hex');
}

/** Long random tokens (refresh tokens, challenge tokens). */
export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
