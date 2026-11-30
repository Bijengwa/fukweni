import request from 'supertest';

import { createApp } from '../src/app.js';
import { db } from '../src/db.js';
import { ConsoleSms } from '../src/lib/sms.js';

export { db };
export const sms = new ConsoleSms();
export const app = createApp(db, sms);
export const api = () => request(app);

export async function resetDb() {
  await db.raw('ALTER TABLE audit_log DISABLE TRIGGER audit_log_append_only');
  await db.raw(
    'TRUNCATE audit_log, invites, roles, units, identity_challenges, sessions, otp_codes, users RESTART IDENTITY CASCADE',
  );
  await db.raw('ALTER TABLE audit_log ENABLE TRIGGER audit_log_append_only');
  sms.sent.length = 0;
}

/** The code inside the last SMS sent to this number. */
export function lastCode(phone: string): string {
  const m = [...sms.sent].reverse().find((s) => s.to === phone);
  if (!m) throw new Error(`no SMS to ${phone}`);
  return m.message.match(/\b(\d{6})\b/)![1];
}

/** Pretend the cooldown has passed, without waiting. */
export async function skipCooldown(phone: string, seconds = 61) {
  await db('otp_codes')
    .where({ phone })
    .update({ created_at: db.raw(`created_at - (? * interval '1 second')`, [seconds]) });
}

let deviceCounter = 0;
export function newDevice() {
  deviceCounter++;
  return `device-${deviceCounter}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Full login for a phone number. Returns tokens and user. */
export async function login(phone: string, deviceId = newDevice()) {
  await skipCooldown(phone);
  const r1 = await api().post('/auth/otp/request').send({ phone, deviceId });
  if (r1.status !== 202) throw new Error(`otp request failed: ${r1.status} ${JSON.stringify(r1.body)}`);
  const r2 = await api().post('/auth/otp/verify').send({ phone, code: lastCode(phone), deviceId, deviceName: 'Test phone' });
  if (r2.status !== 200 || r2.body.status !== 'signed_in') throw new Error(`verify failed: ${r2.status} ${JSON.stringify(r2.body)}`);
  return { ...r2.body, deviceId, auth: { Authorization: `Bearer ${r2.body.accessToken}` } };
}

export async function makePlatformAdmin(phone: string) {
  const s = await login(phone);
  await db('users').where({ id: s.user.id }).update({ is_platform_admin: true });
  return s;
}
