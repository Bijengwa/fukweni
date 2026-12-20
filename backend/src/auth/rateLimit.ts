import type { Redis } from 'ioredis';

/**
 * Counts one hit for `key` in a fixed window. Returns whether it is allowed and seconds until the window resets.
 * INCR and EXPIRE run together so the key can never be left without an expiry.
 */
export async function hit(
  redis: Redis,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; count: number; retryAfter: number }> {
  const results = await redis.multi().incr(`rl:${key}`).expire(`rl:${key}`, windowSeconds, 'NX').ttl(`rl:${key}`).exec();
  const count = Number(results?.[0]?.[1] ?? 0);
  const ttl = Number(results?.[2]?.[1] ?? windowSeconds);
  return { allowed: count <= limit, count, retryAfter: ttl > 0 ? ttl : windowSeconds };
}
