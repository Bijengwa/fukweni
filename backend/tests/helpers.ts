import knexFactory from 'knex';
import { Redis } from 'ioredis';
import request from 'supertest';
import { dbConnection, loadConfig } from '../src/config.js';
import { testDbSettings } from './testDb.js';
import { createDeps, type Deps } from '../src/lib/deps.js';
import { createApp } from '../src/app.js';
import type { SmsSender } from '../src/auth/sms.js';

export const WEB_ORIGIN = 'https://app.fukweni.com';
export const ADMIN_ORIGIN = 'https://admin.fukweni.com';

export interface TestCtx {
  deps: Deps;
  app: ReturnType<typeof createApp>;
  sms: { to: string; message: string }[];
  emails: { to: string; subject: string; text: string }[];
  close(): Promise<void>;
}

export async function makeCtx(overrides: Record<string, string> = {}): Promise<TestCtx> {
  const config = loadConfig({
    NODE_ENV: 'test',
    ...testDbSettings(),
    REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/15',
    REDIS_KEY_PREFIX: 'fukweni-test:',
    OTP_PEPPER: 'test-pepper-test-pepper-test-pepper-1234',
    PHONE_HASH_KEY: 'test-phone-key-test-phone-key-test-12345',
    CORS_ORIGINS: `${WEB_ORIGIN},${ADMIN_ORIGIN}`,
    WEB_ORIGIN,
    ADMIN_ORIGIN,
    WEBAUTHN_RP_ID: 'admin.fukweni.com',
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    STAFF_INVITE_DELAY_HOURS: '0',
    SMS_DAILY_CAP: '1000',
    PASSWORD_BREACH_CHECK: 'off',
    ...overrides,
  });
  const sms: { to: string; message: string }[] = [];
  const sender: SmsSender = { send: async (to, message) => void sms.push({ to, message }) };
  const emails: { to: string; subject: string; text: string }[] = [];
  const email = { enabled: true, send: async (to: string, subject: string, text: string) => void emails.push({ to, subject, text }) };
  const db = knexFactory({ client: 'pg', connection: dbConnection(config), pool: { min: 0, max: 5 } });
  const redis = new Redis(config.REDIS_URL, { keyPrefix: config.REDIS_KEY_PREFIX });
  await redis.flushdb();
  // DELETE, not TRUNCATE ... CASCADE: a cascading truncate would also wipe the seeded built-in roles.
  await db.raw('DELETE FROM login_events');
  const maxDepth = (await db('units').max('depth as d').first())?.d ?? -1;
  for (let d = maxDepth; d >= 0; d -= 1) await db('units').where({ depth: d }).del();
  await db('users').del();
  const deps = await createDeps(config, { db, redis, sms: sender, email });
  return {
    deps,
    app: createApp(deps),
    sms,
    emails,
    async close() {
      await db.destroy();
      redis.disconnect();
    },
  };
}

let counter = 0;
export function newDeviceId(): string {
  counter += 1;
  return `test-device-${String(counter).padStart(6, '0')}-abcdef`;
}

export function lastCode(ctx: TestCtx): string {
  const msg = ctx.sms.at(-1)?.message ?? '';
  const m = msg.match(/(\d{6})/);
  if (!m?.[1]) throw new Error('no code sent');
  return m[1];
}

/** Removes the resend wait, for tests that sign the same number in twice. */
export async function clearCooldowns(ctx: TestCtx) {
  const keys = await ctx.deps.redis.keys('fukweni-test:otp:cool:*');
  for (const k of keys) await ctx.deps.redis.del(k.replace('fukweni-test:', ''));
}

/** Full sign-in on mobile. Returns tokens. */
export async function signInMobile(ctx: TestCtx, phone: string, deviceId = newDeviceId()) {
  await clearCooldowns(ctx);
  const r1 = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', deviceId).send({ phone });
  if (r1.status !== 202) throw new Error(`request failed ${r1.status} ${JSON.stringify(r1.body)}`);
  const r2 = await request(ctx.app)
    .post('/v1/auth/otp/verify')
    .set('X-Device-Id', deviceId)
    .send({ requestId: r1.body.requestId, code: lastCode(ctx) });
  if (r2.status !== 200) throw new Error(`verify failed ${r2.status} ${JSON.stringify(r2.body)}`);
  return { deviceId, ...r2.body } as {
    deviceId: string;
    accessToken: string;
    sessionToken: string;
    user: { id: string; stage: string; isNew: boolean };
  };
}

/** Finishes the profile and consents for an adult, so the account is active. Returns a fresh access token. */
export async function activateAdult(ctx: TestCtx, s: Awaited<ReturnType<typeof signInMobile>>) {
  const auth = { Authorization: `Bearer ${s.accessToken}` };
  await request(ctx.app).patch('/v1/me/profile').set(auth).send({ name: 'Test Person', birthDate: '1990-05-01' });
  await request(ctx.app)
    .post('/v1/me/consents')
    .set(auth)
    .send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents: { terms: true, privacy: true } });
  const r = await request(ctx.app)
    .post('/v1/auth/refresh')
    .set('X-Device-Id', s.deviceId)
    .send({ sessionToken: s.sessionToken });
  return { ...s, accessToken: r.body.accessToken as string, sessionToken: r.body.sessionToken as string };
}

/** The 6-digit code in the latest email sent. */
export function lastEmailCode(ctx: TestCtx): string {
  const m = (ctx.emails.at(-1)?.text ?? '').match(/(\d{6})/);
  if (!m?.[1]) throw new Error('no email code sent');
  return m[1];
}
