import { hash, verify, Algorithm } from '@node-rs/argon2';
import { createHash } from 'node:crypto';
import type { Config } from '../config.js';
import { logger } from '../lib/logger.js';

// Argon2id with OWASP's recommended settings (19 MiB memory, 2 passes, 1 lane).
const ARGON = { algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export function hashPassword(password: string): Promise<string> {
  return hash(password.normalize('NFKC'), ARGON);
}

// Checked against when no account matches, so a wrong username takes as long as a wrong password.
let dummyHash: Promise<string> | null = null;

export async function verifyPassword(stored: string | null | undefined, password: string): Promise<boolean> {
  if (!stored) {
    dummyHash ??= hashPassword('fukweni-dummy-password-for-timing');
    await verify(await dummyHash, password.normalize('NFKC')).catch(() => false);
    return false;
  }
  return verify(stored, password.normalize('NFKC')).catch(() => false);
}

// The most common passwords and words people use here. The breach check below catches the rest.
const COMMON = new Set([
  'password', 'password1', '12345678', '123456789', 'qwerty123', 'iloveyou', '11111111', '00000000', 'abc12345', 'fukweni1', 'yesu1234', 'mungu123',
  '1234567890', '0123456789', '12345678910', 'qwertyuiop', 'password12', 'password123', 'iloveyou12',
  'fukweni123', 'fukweni2026', 'yesu123456', 'jesus12345', 'yesuyesu12', 'mungu12345', 'tanzania12',
  'tanzania123', 'asanteyesu', 'bwanayesu1', '1111111111', '0000000000', 'aaaaaaaaaa', 'abcdefghij',
]);

export type PasswordProblem = 'too_short' | 'too_long' | 'too_common' | 'has_personal_info' | 'breached';

export async function checkPassword(
  config: Config,
  password: string,
  personal: (string | null | undefined)[],
): Promise<PasswordProblem | null> {
  if (password.length < PASSWORD_MIN) return 'too_short';
  if (password.length > PASSWORD_MAX) return 'too_long';
  const lower = password.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(password)) return 'too_common';
  for (const p of personal) {
    const v = p?.toLowerCase().replace(/^\+/, '');
    if (v && v.length >= 4 && lower.includes(v)) return 'has_personal_info';
  }
  if (config.PASSWORD_BREACH_CHECK === 'on' && (await isBreached(password))) return 'breached';
  return null;
}

/**
 * Have I Been Pwned "range" check: only the first 5 characters of the SHA-1 hash leave the server,
 * never the password. If the service cannot be reached, sign-up still works (length and common checks remain).
 */
async function isBreached(password: string): Promise<boolean> {
  const sha1 = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${sha1.slice(0, 5)}`, {
      headers: { 'Add-Padding': 'true' },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return false;
    const suffix = sha1.slice(5);
    return (await res.text()).split('\n').some((line) => {
      const [s, count] = line.trim().split(':');
      return s === suffix && Number(count) > 0;
    });
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'password breach check unavailable');
    return false;
  }
}

export const PASSWORD_MESSAGES: Record<PasswordProblem, string> = {
  too_short: `Use at least ${PASSWORD_MIN} characters.`,
  too_long: `Use at most ${PASSWORD_MAX} characters.`,
  too_common: 'This password is too easy to guess. Try a short sentence.',
  has_personal_info: 'Do not use your name, username, email or phone in your password.',
  breached: 'This password has appeared in a data leak elsewhere. Choose another one.',
};
