import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { api, db, lastCode, login, newDevice, resetDb, skipCooldown, sms } from './helpers.js';

const PHONE = '+255712000001';

beforeEach(resetDb);
afterAll(() => db.destroy());

describe('OTP login', () => {
  it('signs up a new number and returns tokens', async () => {
    const deviceId = newDevice();
    const r1 = await api().post('/auth/otp/request').send({ phone: '0712 000 001', deviceId });
    expect(r1.status).toBe(202);
    expect(r1.body).toMatchObject({ phone: PHONE, cooldownSeconds: 60, expiresInSeconds: 300 });
    expect(sms.sent).toHaveLength(1);

    const r2 = await api().post('/auth/otp/verify').send({ phone: PHONE, code: lastCode(PHONE), deviceId });
    expect(r2.status).toBe(200);
    expect(r2.body).toMatchObject({ status: 'signed_in', isNewUser: true, user: { phone: PHONE, name: null } });
    expect(r2.body.accessToken).toBeTruthy();
    expect(r2.body.refreshToken).toBeTruthy();

    const me = await api().get('/me').set('Authorization', `Bearer ${r2.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.phone).toBe(PHONE);
  });

  it('second login is not a new user', async () => {
    await login(PHONE);
    const again = await login(PHONE);
    expect(again.isNewUser).toBe(false);
  });

  it('stores only a hash of the code', async () => {
    await api().post('/auth/otp/request').send({ phone: PHONE, deviceId: newDevice() });
    const row = await db('otp_codes').first();
    expect(row.code_hash).not.toContain(lastCode(PHONE));
    expect(row.code_hash).toHaveLength(64);
  });

  it('rejects bad phone numbers', async () => {
    const r = await api().post('/auth/otp/request').send({ phone: '0812345678', deviceId: newDevice() });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('invalid_input');
  });

  it('counts wrong tries and kills the code after 5', async () => {
    const deviceId = newDevice();
    await api().post('/auth/otp/request').send({ phone: PHONE, deviceId });
    const good = lastCode(PHONE);
    const bad = good === '000000' ? '111111' : '000000';

    for (let left = 4; left >= 1; left--) {
      const r = await api().post('/auth/otp/verify').send({ phone: PHONE, code: bad, deviceId });
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ error: 'wrong_code', attemptsLeft: left });
    }
    const fifth = await api().post('/auth/otp/verify').send({ phone: PHONE, code: bad, deviceId });
    expect(fifth.body.error).toBe('too_many_attempts');

    // Even the right code no longer works.
    const late = await api().post('/auth/otp/verify').send({ phone: PHONE, code: good, deviceId });
    expect(late.status).toBe(400);
    expect(late.body.error).toBe('code_expired');
  });

  it('rejects expired codes', async () => {
    const deviceId = newDevice();
    await api().post('/auth/otp/request').send({ phone: PHONE, deviceId });
    await db('otp_codes').update({ expires_at: db.raw("now() - interval '1 second'") });
    const r = await api().post('/auth/otp/verify').send({ phone: PHONE, code: lastCode(PHONE), deviceId });
    expect(r.body.error).toBe('code_expired');
  });

  it('only the newest code works', async () => {
    const deviceId = newDevice();
    await api().post('/auth/otp/request').send({ phone: PHONE, deviceId });
    const first = lastCode(PHONE);
    await skipCooldown(PHONE);
    await api().post('/auth/otp/request').send({ phone: PHONE, deviceId });
    const second = lastCode(PHONE);
    if (first !== second) {
      const r = await api().post('/auth/otp/verify').send({ phone: PHONE, code: first, deviceId });
      expect(r.status).toBe(400);
    }
    const ok = await api().post('/auth/otp/verify').send({ phone: PHONE, code: second, deviceId });
    expect(ok.status).toBe(200);
  });
});

describe('OTP limits (protect the SMS budget)', () => {
  it('enforces a resend cooldown', async () => {
    const deviceId = newDevice();
    await api().post('/auth/otp/request').send({ phone: PHONE, deviceId });
    const r = await api().post('/auth/otp/request').send({ phone: PHONE, deviceId });
    expect(r.status).toBe(429);
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    expect(sms.sent).toHaveLength(1);
  });

  it('caps codes per phone per hour', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await api().post('/auth/otp/request').send({ phone: PHONE, deviceId: newDevice() });
      expect(r.status).toBe(202);
      await skipCooldown(PHONE);
    }
    const r = await api().post('/auth/otp/request').send({ phone: PHONE, deviceId: newDevice() });
    expect(r.status).toBe(429);
    expect(r.body.message).toMatch(/this number/);
  });

  it('caps codes per device per day across many numbers', async () => {
    const deviceId = newDevice();
    for (let i = 0; i < 10; i++) {
      const r = await api().post('/auth/otp/request').send({ phone: `+2557120001${String(i).padStart(2, '0')}`, deviceId });
      expect(r.status).toBe(202);
    }
    const r = await api().post('/auth/otp/request').send({ phone: '+255712000199', deviceId });
    expect(r.status).toBe(429);
    expect(r.body.message).toMatch(/this phone/);
  });

  it('caps codes per IP per hour across devices and numbers', async () => {
    await api().post('/auth/otp/request').send({ phone: '+255713000099', deviceId: newDevice() });
    const ip = (await db('otp_codes').first('ip')).ip;
    expect(ip).toBeTruthy();
    for (let i = 0; i < 29; i++) {
      await db('otp_codes').insert({
        phone: `+2557130000${String(i).padStart(2, '0')}`,
        code_hash: 'x'.repeat(64),
        expires_at: new Date(Date.now() + 60_000),
        device_id: `d${i}`,
        ip,
      });
    }
    const r = await api().post('/auth/otp/request').send({ phone: PHONE, deviceId: newDevice() });
    expect(r.status).toBe(429);
    expect(r.body.message).toMatch(/network/);
  });
});

describe('sessions and refresh tokens', () => {
  it('rotates refresh tokens and ends the session if an old one is reused', async () => {
    const s = await login(PHONE);
    const r1 = await api().post('/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.refreshToken).not.toBe(s.refreshToken);

    // The old token again: treated as stolen.
    const reuse = await api().post('/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(reuse.status).toBe(401);
    // ...and the new one stops working too, because the session is closed.
    const after = await api().post('/auth/refresh').send({ refreshToken: r1.body.refreshToken });
    expect(after.status).toBe(401);
    const me = await api().get('/me').set('Authorization', `Bearer ${r1.body.accessToken}`);
    expect(me.status).toBe(401);
    expect(await db('audit_log').where({ action: 'auth.refresh_token_reused' }).first()).toBeTruthy();
  });

  it('logout ends the session at once', async () => {
    const s = await login(PHONE);
    expect((await api().post('/auth/logout').set(s.auth)).status).toBe(204);
    expect((await api().get('/me').set(s.auth)).status).toBe(401);
  });

  it('lists devices and can log out another device', async () => {
    const a = await login(PHONE);
    const b = await login(PHONE);
    const list = await api().get('/me/sessions').set(a.auth);
    expect(list.body.sessions).toHaveLength(2);
    expect(list.body.sessions.filter((x: { current: boolean }) => x.current)).toHaveLength(1);

    expect((await api().delete(`/me/sessions/${b.sessionId}`).set(a.auth)).status).toBe(204);
    expect((await api().get('/me').set(b.auth)).status).toBe(401);
    expect((await api().get('/me').set(a.auth)).status).toBe(200);
  });

  it('a new login on the same device replaces the old session', async () => {
    const deviceId = newDevice();
    const a = await login(PHONE, deviceId);
    await login(PHONE, deviceId);
    expect((await api().get('/me').set(a.auth)).status).toBe(401);
  });

  it('rejects requests without a token', async () => {
    expect((await api().get('/me')).status).toBe(401);
    expect((await api().get('/me').set('Authorization', 'Bearer nonsense')).status).toBe(401);
  });
});

describe('profile', () => {
  it('sets name and language', async () => {
    const s = await login(PHONE);
    const r = await api().patch('/me').set(s.auth).send({ name: 'Datius Daniel Damian', language: 'en' });
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ name: 'Datius Daniel Damian', language: 'en' });
    expect(await db('audit_log').where({ action: 'user.update' }).first()).toBeTruthy();
  });

  it('cannot make yourself a platform admin', async () => {
    const s = await login(PHONE);
    const r = await api().patch('/me').set(s.auth).send({ is_platform_admin: true });
    expect(r.status).toBe(400);
  });
});

describe('recycled numbers', () => {
  async function dormantUser(name: string | null) {
    const s = await login(PHONE);
    if (name) await api().patch('/me').set(s.auth).send({ name });
    await db('users').where({ id: s.user.id }).update({ last_login_at: db.raw("now() - interval '400 days'") });
    return s;
  }

  async function startDormantLogin() {
    const deviceId = newDevice();
    await skipCooldown(PHONE);
    await api().post('/auth/otp/request').send({ phone: PHONE, deviceId });
    const r = await api().post('/auth/otp/verify').send({ phone: PHONE, code: lastCode(PHONE), deviceId });
    expect(r.body.status).toBe('verify_identity');
    expect(r.body.accessToken).toBeUndefined();
    return r.body.challengeToken as string;
  }

  it('asks for the name when the number was dormant, and lets the owner in', async () => {
    const old = await dormantUser('Datius Daniel Damian');
    const token = await startDormantLogin();

    const wrong = await api().post('/auth/identity').send({ challengeToken: token, name: 'Juma Ali' });
    expect(wrong.status).toBe(400);
    expect(wrong.body).toMatchObject({ error: 'name_mismatch', attemptsLeft: 2 });

    const right = await api().post('/auth/identity').send({ challengeToken: token, name: 'damian datius' });
    expect(right.status).toBe(200);
    expect(right.body.user.id).toBe(old.user.id);

    // A challenge works only once.
    const again = await api().post('/auth/identity').send({ challengeToken: token, name: 'damian datius' });
    expect(again.status).toBe(400);
  });

  it('three wrong names end the attempt', async () => {
    await dormantUser('Datius Daniel Damian');
    const token = await startDormantLogin();
    for (let i = 0; i < 2; i++) await api().post('/auth/identity').send({ challengeToken: token, name: 'x y' });
    const third = await api().post('/auth/identity').send({ challengeToken: token, name: 'x y' });
    expect(third.body.error).toBe('too_many_attempts');
    const late = await api().post('/auth/identity').send({ challengeToken: token, name: 'Datius Damian' });
    expect(late.status).toBe(400);
  });

  it('a new owner gets a fresh account and none of the old roles', async () => {
    const old = await dormantUser('Datius Daniel Damian');
    const [unit] = await db('units').insert({ kind: 'church', name: 'Test Church', path: 'u1', status: 'verified' }).returning('id');
    await db('roles').insert({ user_id: old.user.id, unit_id: unit.id, role: 'church_admin' });

    const token = await startDormantLogin();
    const r = await api().post('/auth/identity').send({ challengeToken: token, newOwner: true });
    expect(r.status).toBe(200);
    expect(r.body.isNewUser).toBe(true);
    expect(r.body.user.id).not.toBe(old.user.id);

    const me = await api().get('/me').set('Authorization', `Bearer ${r.body.accessToken}`);
    expect(me.body.profiles).toEqual([]);

    const oldRow = await db('users').where({ id: old.user.id }).first();
    expect(oldRow.phone).toBeNull();
    expect(oldRow.previous_phone).toBe(PHONE);
    expect(oldRow.locked_at).not.toBeNull();
    expect((await api().get('/me').set(old.auth)).status).toBe(401);
  });

  it('staying logged in (token refresh) counts as activity', async () => {
    const s = await dormantUser('Datius Daniel Damian');
    const r = await api().post('/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(r.status).toBe(200);
    const again = await login(PHONE); // new phone: OTP is enough
    expect(again.status).toBe('signed_in');
  });

  it('active numbers log in with OTP only', async () => {
    await login(PHONE);
    const again = await login(PHONE);
    expect(again.status).toBe('signed_in');
  });
});

describe('phone change', () => {
  it('needs codes from both the old and new number', async () => {
    const s = await login(PHONE);
    const NEW = '+255712000002';
    await skipCooldown(PHONE);
    const r = await api().post('/me/phone/request').set(s.auth).send({ newPhone: NEW, deviceId: s.deviceId });
    expect(r.status).toBe(202);

    const oldCode = lastCode(PHONE);
    const newCode = lastCode(NEW);
    const wrong = await api()
      .post('/me/phone/confirm')
      .set(s.auth)
      .send({ newPhone: NEW, oldCode, newCode: newCode === '000000' ? '111111' : '000000' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.message).toMatch(/New number/);


    // The old code is still good after a typo in the new one, so just send it again.
    const ok = await api().post('/me/phone/confirm').set(s.auth).send({ newPhone: NEW, oldCode, newCode });
    expect(ok.status).toBe(200);
    expect(ok.body.user.phone).toBe(NEW);

    // Codes are used up now.
    const replay = await api().post('/me/phone/confirm').set(s.auth).send({ newPhone: '+255712000003', oldCode, newCode });
    expect(replay.status).toBe(400);
  });

  it('refuses a number that already has an account', async () => {
    const s = await login(PHONE);
    await login('+255712000002');
    const r = await api().post('/me/phone/request').set(s.auth).send({ newPhone: '+255712000002', deviceId: s.deviceId });
    expect(r.status).toBe(409);
  });
});

describe('audit log', () => {
  it('cannot be changed or deleted', async () => {
    await login(PHONE);
    await expect(db('audit_log').update({ action: 'x' })).rejects.toThrow(/append-only/);
    await expect(db('audit_log').del()).rejects.toThrow(/append-only/);
  });
});

describe('SMS failure', () => {
  it('gives a clear error when the SMS cannot be sent', async () => {
    const orig = sms.send.bind(sms);
    sms.send = async () => {
      throw new Error('provider down');
    };
    const errSpy = console.error;
    console.error = () => {};
    try {
      const r = await api().post('/auth/otp/request').send({ phone: PHONE, deviceId: newDevice() });
      expect(r.status).toBe(502);
      expect(r.body.error).toBe('sms_failed');
    } finally {
      sms.send = orig;
      console.error = errSpy;
    }
  });
});
