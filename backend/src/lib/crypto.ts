import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function hmac(key: string, value: string): Buffer {
  return createHmac('sha256', key).update(value, 'utf8').digest();
}

export function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Six-digit code from a secure random source, with leading zeros kept. */
export function generateOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

/**
 * Counts one try at a code, atomically, so many guesses sent at the same moment still count one by one.
 * Returns false once more than `max` tries were made (the code key is then deleted).
 */
export async function countTry(redis: import('ioredis').Redis, key: string, max: number, ttlSeconds: number): Promise<boolean> {
  const r = await redis.multi().incr(`${key}:tries`).expire(`${key}:tries`, ttlSeconds, 'NX').exec();
  const n = Number(r?.[0]?.[1] ?? max + 1);
  if (n > max) {
    await redis.del(key);
    return false;
  }
  return true;
}
