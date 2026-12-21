import { TOTP, Secret } from 'otpauth';
import type { Deps } from '../lib/deps.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { open, seal } from '../lib/secretBox.js';

/** Authenticator app (TOTP) secret, kept encrypted. Returns the otpauth:// link to show once as a QR code. */
export async function createTotp(deps: Deps, userId: string, label: string): Promise<string> {
  const secret = new Secret({ size: 20 });
  const totp = new TOTP({ issuer: 'Fukweni Admin', label, algorithm: 'SHA1', digits: 6, period: 30, secret });
  await deps.db('totp_secrets')
    .insert({ user_id: userId, secret_encrypted: seal(deps.config.DATA_ENCRYPTION_KEY, Buffer.from(secret.base32)) })
    .onConflict('user_id')
    .merge();
  return totp.toString();
}

/** Checks a 6-digit app code. Each code works once (replay blocked for its time window). */
export async function checkTotp(deps: Deps, userId: string, code: string): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false;
  const row = await deps.db('totp_secrets').where({ user_id: userId }).first('secret_encrypted');
  if (!row) return false;
  const base32 = open(deps.config.DATA_ENCRYPTION_KEY, row.secret_encrypted).toString();
  const totp = new TOTP({ algorithm: 'SHA1', digits: 6, period: 30, secret: Secret.fromBase32(base32) });
  const delta = totp.validate({ token: code, window: 1 });
  if (delta === null) return false;
  const step = Math.floor(Date.now() / 30_000) + delta;
  const fresh = await deps.redis.set(`totp-used:${userId}:${step}`, '1', 'EX', 120, 'NX');
  return fresh === 'OK';
}

/** Ten one-time recovery codes. Shown once; only hashes are stored. Old unused codes are replaced. */
export async function createRecoveryCodes(deps: Deps, userId: string): Promise<string[]> {
  const codes = Array.from({ length: 10 }, () => {
    const t = randomToken(10).replace(/[-_]/g, 'x').toUpperCase().slice(0, 12);
    return `${t.slice(0, 4)}-${t.slice(4, 8)}-${t.slice(8, 12)}`;
  });
  await deps.db.transaction(async (trx) => {
    await trx('recovery_codes').where({ user_id: userId }).whereNull('used_at').del();
    await trx('recovery_codes').insert(codes.map((c) => ({ user_id: userId, code_hash: sha256(c) })));
  });
  return codes;
}

export async function useRecoveryCode(deps: Deps, userId: string, code: string): Promise<boolean> {
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z0-9X]{4}-[A-Z0-9X]{4}-[A-Z0-9X]{4}$/.test(clean)) return false;
  const n = await deps.db('recovery_codes')
    .where({ user_id: userId, code_hash: sha256(clean) })
    .whereNull('used_at')
    .update({ used_at: new Date() });
  return n === 1;
}
