import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { activateAdult, clearCooldowns, lastCode, makeCtx, newDeviceId, signInMobile, WEB_ORIGIN, type TestCtx } from './helpers.js';
import { loadConfig } from '../src/config.js';

let ctx: TestCtx;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await makeCtx();
});
afterAll(async () => ctx?.close());

describe('phone code sign-in', () => {
  it('creates the account only after the code is checked, and returns tokens', async () => {
    const device = newDeviceId();
    const r1 = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', device).send({ phone: '0712 345 678' });
    expect(r1.status).toBe(202);
    expect(await ctx.deps.db('users').count('* as n').first()).toEqual({ n: '0' });
    expect(ctx.sms[0]?.to).toBe('+255712345678');
    expect(ctx.sms[0]?.message).toContain('Usimpe mtu yeyote');

    const r2 = await request(ctx.app)
      .post('/v1/auth/otp/verify')
      .set('X-Device-Id', device)
      .send({ requestId: r1.body.requestId, code: lastCode(ctx) });
    expect(r2.status).toBe(200);
    expect(r2.body.user).toMatchObject({ stage: 'needs_profile', isNew: true });
    expect(r2.body.accessToken).toBeTruthy();
    expect(r2.body.sessionToken).toBeTruthy();

    // The session token is stored only as a hash.
    const row = await ctx.deps.db('sessions').first();
    expect(row.token_hash.toString('base64url')).not.toBe(r2.body.sessionToken);
    expect(JSON.stringify(row)).not.toContain(r2.body.sessionToken);
  });

  it('gives the same reply for new and existing numbers', async () => {
    await signInMobile(ctx, '+255712000001');
    await clearCooldowns(ctx);
    const a = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', newDeviceId()).send({ phone: '+255712000001' });
    const b = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', newDeviceId()).send({ phone: '+255712000002' });
    expect(a.status).toBe(b.status);
    expect(Object.keys(a.body).sort()).toEqual(Object.keys(b.body).sort());
    expect(a.body.message).toBe(b.body.message);
  });

  it('refuses numbers outside the allowed countries and bad input', async () => {
    const d = newDeviceId();
    expect((await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', d).send({ phone: '+12025550123' })).status).toBe(400);
    expect((await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', d).send({ phone: '123' })).status).toBe(400);
    expect((await request(ctx.app).post('/v1/auth/otp/request').send({ phone: '+255712345678' })).status).toBe(400);
    const extra = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', d).send({ phone: '+255712345678', admin: true });
    expect(extra.status).toBe(400);
    expect(ctx.sms).toHaveLength(0);
  });

  it('kills a code after 3 wrong tries', async () => {
    const d = newDeviceId();
    const r1 = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', d).send({ phone: '+255712000010' });
    const good = lastCode(ctx);
    const bad = good === '000000' ? '111111' : '000000';
    const statuses = [];
    for (let i = 0; i < 3; i += 1) {
      statuses.push((await request(ctx.app).post('/v1/auth/otp/verify').set('X-Device-Id', d).send({ requestId: r1.body.requestId, code: bad })).status);
    }
    expect(statuses).toEqual([400, 400, 429]);
    const after = await request(ctx.app).post('/v1/auth/otp/verify').set('X-Device-Id', d).send({ requestId: r1.body.requestId, code: good });
    expect(after.status).toBe(400);
  });

  it('cannot be raced past the try limit with parallel guesses', async () => {
    const d = newDeviceId();
    const r1 = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', d).send({ phone: '+255712000011' });
    const good = lastCode(ctx);
    const guesses = Array.from({ length: 20 }, (_, i) => String((Number(good) + i + 1) % 1_000_000).padStart(6, '0'));
    await Promise.all(
      guesses.map((code) => request(ctx.app).post('/v1/auth/otp/verify').set('X-Device-Id', d).send({ requestId: r1.body.requestId, code })),
    );
    const after = await request(ctx.app).post('/v1/auth/otp/verify').set('X-Device-Id', d).send({ requestId: r1.body.requestId, code: good });
    expect(after.status).toBe(400);
    expect(await ctx.deps.db('users').count('* as n').first()).toEqual({ n: '0' });
  });

  it('only works on the device that asked for the code, and only once', async () => {
    const d = newDeviceId();
    const r1 = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', d).send({ phone: '+255712000012' });
    const code = lastCode(ctx);
    const other = await request(ctx.app).post('/v1/auth/otp/verify').set('X-Device-Id', newDeviceId()).send({ requestId: r1.body.requestId, code });
    expect(other.status).toBe(400);
    const both = await Promise.all([
      request(ctx.app).post('/v1/auth/otp/verify').set('X-Device-Id', d).send({ requestId: r1.body.requestId, code }),
      request(ctx.app).post('/v1/auth/otp/verify').set('X-Device-Id', d).send({ requestId: r1.body.requestId, code }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  it('makes people wait before a resend and caps codes per phone per day', async () => {
    const phone = '+255712000013';
    const first = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', newDeviceId()).send({ phone });
    expect(first.body.resendAfter).toBe(60);
    const again = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', newDeviceId()).send({ phone });
    expect(again.status).toBe(429);
    expect(Number(again.headers['retry-after'])).toBeGreaterThan(0);

    const statuses = [];
    for (let i = 0; i < 5; i += 1) {
      await clearCooldowns(ctx);
      statuses.push((await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', newDeviceId()).send({ phone })).status);
    }
    expect(statuses).toEqual([202, 202, 202, 202, 429]);
  });

  it('locks an account whose number has not signed in for over a year (recycled numbers)', async () => {
    const s = await signInMobile(ctx, '+255712000014');
    await ctx.deps.db('users').where({ id: s.user.id }).update({ last_login_at: new Date(Date.now() - 400 * 86400_000) });
    await ctx.deps.redis.flushdb();
    const d = newDeviceId();
    const r1 = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', d).send({ phone: '+255712000014' });
    const r2 = await request(ctx.app).post('/v1/auth/otp/verify').set('X-Device-Id', d).send({ requestId: r1.body.requestId, code: lastCode(ctx) });
    expect(r2.status).toBe(423);
    expect(r2.body.accessToken).toBeUndefined();
  });
});

describe('sessions', () => {
  it('rotates the session token on refresh; the old one stops working', async () => {
    const s = await signInMobile(ctx, '+255712000020');
    const r = await request(ctx.app).post('/v1/auth/refresh').set('X-Device-Id', s.deviceId).send({ sessionToken: s.sessionToken });
    expect(r.status).toBe(200);
    expect(r.body.sessionToken).not.toBe(s.sessionToken);
    // Right away the old token is treated as a race, not theft, and gives nothing.
    const race = await request(ctx.app).post('/v1/auth/refresh').set('X-Device-Id', s.deviceId).send({ sessionToken: s.sessionToken });
    expect(race.status).toBe(409);
    expect(race.body.accessToken).toBeUndefined();
  });

  it('ends the whole session when an old token is reused (stolen token)', async () => {
    const s = await signInMobile(ctx, '+255712000021');
    const r = await request(ctx.app).post('/v1/auth/refresh').set('X-Device-Id', s.deviceId).send({ sessionToken: s.sessionToken });
    await ctx.deps.db('session_token_history').update({ rotated_at: new Date(Date.now() - 60_000) });

    const thief = await request(ctx.app).post('/v1/auth/refresh').set('X-Device-Id', s.deviceId).send({ sessionToken: s.sessionToken });
    expect(thief.status).toBe(401);
    expect(thief.body.error).toBe('session_ended');

    // The real user's newer tokens are ended too, at once.
    const me = await request(ctx.app).get('/v1/me').set('Authorization', `Bearer ${r.body.accessToken}`);
    expect(me.status).toBe(401);
    const refresh = await request(ctx.app).post('/v1/auth/refresh').set('X-Device-Id', s.deviceId).send({ sessionToken: r.body.sessionToken });
    expect(refresh.status).toBe(401);
    expect(await ctx.deps.db('login_events').where({ kind: 'token_reuse' }).count('* as n').first()).toEqual({ n: '1' });
  });

  it('refuses a refresh from a different device', async () => {
    const s = await signInMobile(ctx, '+255712000022');
    const r = await request(ctx.app).post('/v1/auth/refresh').set('X-Device-Id', newDeviceId()).send({ sessionToken: s.sessionToken });
    expect(r.status).toBe(401);
  });

  it('sign-out stops the access token at once, and devices can be listed and signed out', async () => {
    const a = await signInMobile(ctx, '+255712000023');
    const b = await signInMobile(ctx, '+255712000023');
    const list = await request(ctx.app).get('/v1/auth/sessions').set('Authorization', `Bearer ${a.accessToken}`);
    expect(list.body.sessions).toHaveLength(2);
    const other = list.body.sessions.find((x: { current: boolean }) => !x.current);
    expect((await request(ctx.app).delete(`/v1/auth/sessions/${other.id}`).set('Authorization', `Bearer ${a.accessToken}`)).status).toBe(204);
    expect((await request(ctx.app).get('/v1/me').set('Authorization', `Bearer ${b.accessToken}`)).status).toBe(401);

    expect((await request(ctx.app).post('/v1/auth/logout').set('Authorization', `Bearer ${a.accessToken}`)).status).toBe(204);
    expect((await request(ctx.app).get('/v1/me').set('Authorization', `Bearer ${a.accessToken}`)).status).toBe(401);
  });

  it('cannot delete another person’s session', async () => {
    const a = await signInMobile(ctx, '+255712000024');
    const b = await signInMobile(ctx, '+255712000025');
    const bSession = await ctx.deps.db('sessions').where({ user_id: b.user.id }).first('id');
    const r = await request(ctx.app).delete(`/v1/auth/sessions/${bSession.id}`).set('Authorization', `Bearer ${a.accessToken}`);
    expect(r.status).toBe(404);
    expect((await request(ctx.app).get('/v1/me').set('Authorization', `Bearer ${b.accessToken}`)).status).toBe(200);
  });

  it('rejects forged or tampered access tokens', async () => {
    const s = await signInMobile(ctx, '+255712000026');
    const [h, p] = s.accessToken.split('.');
    const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'at+jwt' })).toString('base64url')}.${p}.`;
    expect((await request(ctx.app).get('/v1/me').set('Authorization', `Bearer ${none}`)).status).toBe(401);
    expect((await request(ctx.app).get('/v1/me').set('Authorization', `Bearer ${h}.${p}.AAAA`)).status).toBe(401);
  });
});

describe('web cookie sign-in', () => {
  it('sets an HttpOnly __Host- cookie and blocks cross-site changes', async () => {
    const d = newDeviceId();
    const r1 = await request(ctx.app).post('/v1/auth/otp/request').set('X-Device-Id', d).send({ phone: '+255712000030' });
    const r2 = await request(ctx.app)
      .post('/v1/auth/otp/verify')
      .set('X-Device-Id', d)
      .set('X-Client', 'web')
      .set('Origin', WEB_ORIGIN)
      .send({ requestId: r1.body.requestId, code: lastCode(ctx) });
    expect(r2.status).toBe(200);
    expect(r2.body.sessionToken).toBeUndefined();
    const cookie = String(r2.headers['set-cookie']);
    expect(cookie).toMatch(/__Host-fukweni_sid=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/);
    const jar = cookie.split(';')[0]!;

    expect((await request(ctx.app).get('/v1/me').set('Cookie', jar)).status).toBe(200);
    expect((await request(ctx.app).post('/v1/auth/logout').set('Cookie', jar)).status).toBe(403);
    expect((await request(ctx.app).post('/v1/auth/logout').set('Cookie', jar).set('Origin', 'https://evil.example')).status).toBe(403);
    expect((await request(ctx.app).post('/v1/auth/logout').set('Cookie', jar).set('Origin', WEB_ORIGIN)).status).toBe(204);
    expect((await request(ctx.app).get('/v1/me').set('Cookie', jar)).status).toBe(401);
  });
});

describe('profile, age and consent', () => {
  it('an adult becomes active only after profile and the two required consents', async () => {
    const s = await signInMobile(ctx, '+255712000040');
    const auth = { Authorization: `Bearer ${s.accessToken}` };
    const p = await request(ctx.app).patch('/v1/me/profile').set(auth).send({ name: 'Neema', birthDate: '1995-03-10' });
    expect(p.body.stage).toBe('needs_profile');
    const c = await request(ctx.app)
      .post('/v1/me/consents')
      .set(auth)
      .send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents: { terms: true, privacy: true, marketing: false } });
    expect(c.body.stage).toBe('active');
    expect(c.body.consents).toEqual({ terms: true, privacy: true, marketing: false });
  });

  it('a 13 to 17 year old waits for a parent and cannot grant sensitive consents alone', async () => {
    const s = await signInMobile(ctx, '+255712000041');
    const auth = { Authorization: `Bearer ${s.accessToken}` };
    const year = new Date().getUTCFullYear() - 15;
    await request(ctx.app).patch('/v1/me/profile').set(auth).send({ name: 'Baraka', birthDate: `${year}-01-01` });
    const gps = await request(ctx.app)
      .post('/v1/me/consents')
      .set(auth)
      .send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents: { terms: true, privacy: true, gps_attendance: true } });
    expect(gps.status).toBe(403);
    expect(gps.body.error).toBe('parent_required');
    const ok = await request(ctx.app)
      .post('/v1/me/consents')
      .set(auth)
      .send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents: { terms: true, privacy: true } });
    expect(ok.body.stage).toBe('waiting_parent');
  });

  it('refuses under 13 and locks the date of birth once set', async () => {
    const s = await signInMobile(ctx, '+255712000042');
    const auth = { Authorization: `Bearer ${s.accessToken}` };
    const year = new Date().getUTCFullYear() - 10;
    expect((await request(ctx.app).patch('/v1/me/profile').set(auth).send({ birthDate: `${year}-01-01` })).status).toBe(422);
    expect((await request(ctx.app).patch('/v1/me/profile').set(auth).send({ birthDate: '1990-01-01' })).status).toBe(200);
    expect((await request(ctx.app).patch('/v1/me/profile').set(auth).send({ birthDate: '2000-01-01' })).status).toBe(409);
  });

  it('keeps every consent change as a new row', async () => {
    const s = await activateAdult(ctx, await signInMobile(ctx, '+255712000043'));
    const auth = { Authorization: `Bearer ${s.accessToken}` };
    await request(ctx.app).post('/v1/me/consents').set(auth).send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents: { marketing: true } });
    await request(ctx.app).post('/v1/me/consents').set(auth).send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents: { marketing: false } });
    const rows = await ctx.deps.db('user_consents').where({ user_id: s.user.id, consent_key: 'marketing' });
    expect(rows).toHaveLength(2);
    await expect(ctx.deps.db('user_consents').where({ user_id: s.user.id }).update({ granted: true })).rejects.toThrow(/never edited/);
  });
});

describe('production config', () => {
  it('refuses unsafe settings', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://x',
        OTP_PEPPER: 'x'.repeat(40),
        PHONE_HASH_KEY: 'y'.repeat(40),
        CORS_ORIGINS: '*',
        DATA_ENCRYPTION_KEY: 'z'.repeat(44),
      }),
    ).toThrow(/ACCESS_TOKEN_JWKS[\s\S]*SMS_PROVIDER[\s\S]*BOT_CHECK_MODE[\s\S]*https[\s\S]*WEBAUTHN_RP_ID[\s\S]*CORS_ORIGINS must be exact/);
  });

  it('refuses a short staff invite delay in production', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://x',
        OTP_PEPPER: 'x'.repeat(40),
        PHONE_HASH_KEY: 'y'.repeat(40),
        DATA_ENCRYPTION_KEY: 'z'.repeat(44),
        STAFF_INVITE_DELAY_HOURS: '1',
      }),
    ).toThrow(/STAFF_INVITE_DELAY_HOURS/);
  });
});
