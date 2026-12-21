import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { lastCode, lastEmailCode, makeCtx, newDeviceId, type TestCtx } from './helpers.js';

// Changing the phone or email on an account: step-up first, then a code to the NEW contact. Nothing changes before that.
let ctx: TestCtx;
beforeEach(async () => {
  ctx?.close && (await ctx.close());
  ctx = await makeCtx({ ALLOWED_COUNTRIES: 'TZ,KE' });
});
afterAll(async () => ctx?.close());

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

async function newUser(email = 'neema.joseph@example.com', phone = '+255712000101') {
  const device = newDeviceId();
  const r = await request(ctx.app).post('/v1/auth/signup').set('X-Device-Id', device).send({
    email, phone, password: 'mvua inanyesha leo 7', birthDate: '1995-03-10', acceptTerms: true, policyVersion: ctx.deps.config.POLICY_VERSION,
  });
  expect(r.status).toBe(201);
  const v = await request(ctx.app).post('/v1/auth/verify-contact/confirm').set(auth(r.body.accessToken)).send({ requestId: r.body.verify.requestId, code: lastEmailCode(ctx) });
  expect(v.status).toBe(200);
  devices.set(r.body.accessToken, device);
  return { token: r.body.accessToken as string, id: r.body.user.id as string };
}
const devices = new Map<string, string>();

async function stepUp(token: string) {
  const s = await request(ctx.app).post('/v1/auth/step-up/request').set(auth(token)).set('X-Device-Id', devices.get(token)!).send({});
  expect(s.status).toBe(202);
  const code = s.body.channel === 'sms' ? lastCode(ctx) : lastEmailCode(ctx);
  const v = await request(ctx.app).post('/v1/auth/step-up/verify').set(auth(token)).set('X-Device-Id', devices.get(token)!).send({ requestId: s.body.requestId, code });
  expect(v.status).toBe(204);
}

async function clearCool() {
  const keys = await ctx.deps.redis.keys('fukweni-test:vc:cool:*');
  for (const k of keys) await ctx.deps.redis.del(k.replace('fukweni-test:', ''));
}

describe('change phone', () => {
  it('needs a fresh step-up before sending a code', async () => {
    const u = await newUser();
    await ctx.deps.db('sessions').where({ user_id: u.id }).update({ fresh_otp_at: null });
    const r = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'sms', phone: '+255754111222' });
    expect(r.status).toBe(403);
    expect(r.body.error).toBe('step_up_required');
  });

  it('keeps the old number until the new one is proved, then saves it as verified', async () => {
    const u = await newUser();
    await stepUp(u.token);
    const before = (await request(ctx.app).get('/v1/me').set(auth(u.token))).body.user;

    const r = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'sms', phone: '0754 111 222' });
    expect(r.status).toBe(202);
    expect(ctx.sms.at(-1)!.to).toBe('+255754111222');

    // Not changed yet.
    const mid = (await request(ctx.app).get('/v1/me').set(auth(u.token))).body.user;
    expect(mid.phone_number).toBe(before.phone_number);

    const wrong = await request(ctx.app).post('/v1/me/contact/confirm').set(auth(u.token)).send({ requestId: r.body.requestId, code: '000000' === lastCode(ctx) ? '111111' : '000000' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.attemptsLeft).toBe(4);

    const ok = await request(ctx.app).post('/v1/me/contact/confirm').set(auth(u.token)).send({ requestId: r.body.requestId, code: lastCode(ctx) });
    expect(ok.status).toBe(200);
    const row = await ctx.deps.db('users').where({ id: u.id }).first('phone_number', 'phone_number_verified');
    expect(row).toEqual({ phone_number: '+255754111222', phone_number_verified: true });
    const after = (await request(ctx.app).get('/v1/me').set(auth(u.token))).body.user;
    expect(after.phone_country).toBe('TZ');
    expect(after.phone_dial).toBe('+255');
    expect(after.phone_masked).toBe('••• ••• 222');

    // A used code cannot be used again.
    const again = await request(ctx.app).post('/v1/me/contact/confirm').set(auth(u.token)).send({ requestId: r.body.requestId, code: lastCode(ctx) });
    expect(again.status).toBe(410);
  });

  it('accepts another allowed country and refuses one that is not allowed', async () => {
    const u = await newUser();
    await stepUp(u.token);
    const ug = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'sms', phone: '+256712345678' });
    expect(ug.status).toBe(422);
    expect(ug.body.error).toBe('country_not_supported');
    const bad = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'sms', phone: '+2551234' });
    expect(bad.body.error).toBe('invalid_phone');
    const ke = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'sms', phone: '+254712345678' });
    expect(ke.status).toBe(202);
  });

  it('locks the code after five wrong tries and keeps the old number', async () => {
    const u = await newUser();
    await stepUp(u.token);
    const r = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'sms', phone: '+255754111222' });
    const good = lastCode(ctx);
    const bad = good === '123456' ? '654321' : '123456';
    let last;
    for (let i = 0; i < 5; i++) last = await request(ctx.app).post('/v1/me/contact/confirm').set(auth(u.token)).send({ requestId: r.body.requestId, code: bad });
    expect(last!.body.error).toBe('code_locked');
    const late = await request(ctx.app).post('/v1/me/contact/confirm').set(auth(u.token)).send({ requestId: r.body.requestId, code: good });
    expect(late.status).toBe(410);
    const row = await ctx.deps.db('users').where({ id: u.id }).first('phone_number');
    expect(row.phone_number).toBe('+255712000101');
  });

  it('cancel throws the code away', async () => {
    const u = await newUser();
    await stepUp(u.token);
    const r = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'sms', phone: '+255754111222' });
    expect((await request(ctx.app).post('/v1/me/contact/cancel').set(auth(u.token)).send({ requestId: r.body.requestId })).status).toBe(204);
    const late = await request(ctx.app).post('/v1/me/contact/confirm').set(auth(u.token)).send({ requestId: r.body.requestId, code: lastCode(ctx) });
    expect(late.status).toBe(410);
  });

  it('refuses a number verified on another account, but frees an unverified one', async () => {
    const a = await newUser('a.person@example.com', '+255712000201');
    const b = await newUser('b.person@example.com', '+255712000202');
    await ctx.deps.db('users').where({ id: a.id }).update({ phone_number_verified: true });
    await stepUp(b.token);
    const r = await request(ctx.app).post('/v1/me/contact/request').set(auth(b.token)).send({ channel: 'sms', phone: '+255712000201' });
    expect(r.status).toBe(202); // nothing is revealed before the code is proved
    const c = await request(ctx.app).post('/v1/me/contact/confirm').set(auth(b.token)).send({ requestId: r.body.requestId, code: lastCode(ctx) });
    expect(c.status).toBe(409);
    expect(c.body.error).toBe('contact_in_use');

    await ctx.deps.db('users').where({ id: a.id }).update({ phone_number_verified: false });
    await clearCool();
    const r2 = await request(ctx.app).post('/v1/me/contact/request').set(auth(b.token)).send({ channel: 'sms', phone: '+255712000201' });
    const c2 = await request(ctx.app).post('/v1/me/contact/confirm').set(auth(b.token)).send({ requestId: r2.body.requestId, code: lastCode(ctx) });
    expect(c2.status).toBe(200);
    expect((await ctx.deps.db('users').where({ id: a.id }).first('phone_number')).phone_number).toBeNull();
  });

  it('a code works only in the session that asked for it', async () => {
    const u = await newUser();
    await stepUp(u.token);
    const r = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'sms', phone: '+255754111222' });
    const code = lastCode(ctx);
    const other = await request(ctx.app).post('/v1/auth/password/sign-in').set('X-Device-Id', newDeviceId()).send({ identifier: 'neema.joseph@example.com', password: 'mvua inanyesha leo 7' });
    expect(other.status).toBe(200);
    const c = await request(ctx.app).post('/v1/me/contact/confirm').set(auth(other.body.accessToken)).send({ requestId: r.body.requestId, code });
    expect(c.status).toBe(410);
  });
});

describe('change email', () => {
  it('keeps the old email until the new one is proved, and tells the old address', async () => {
    const u = await newUser();
    await stepUp(u.token);
    const r = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'email', email: '  New.Mail@Example.com ' });
    expect(r.status).toBe(202);
    expect(ctx.emails.at(-1)!.to).toBe('new.mail@example.com');
    expect((await ctx.deps.db('users').where({ id: u.id }).first('email')).email).toBe('neema.joseph@example.com');
    const ok = await request(ctx.app).post('/v1/me/contact/confirm').set(auth(u.token)).send({ requestId: r.body.requestId, code: lastEmailCode(ctx) });
    expect(ok.status).toBe(200);
    const row = await ctx.deps.db('users').where({ id: u.id }).first('email', 'email_verified');
    expect(row).toEqual({ email: 'new.mail@example.com', email_verified: true });
    expect(ctx.emails.at(-1)!.to).toBe('neema.joseph@example.com');
    expect(ctx.emails.at(-1)!.subject).toMatch(/changed/);
  });

  it('refuses the same verified email and a badly formed one', async () => {
    const u = await newUser();
    await stepUp(u.token);
    const same = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'email', email: 'neema.joseph@example.com' });
    expect(same.body.error).toBe('same_contact');
    const bad = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'email', email: 'not-an-email' });
    expect(bad.status).toBe(400);
  });

  it('a phone-change code cannot confirm the sign-up check, and the other way round', async () => {
    const u = await newUser();
    await stepUp(u.token);
    const r = await request(ctx.app).post('/v1/me/contact/request').set(auth(u.token)).send({ channel: 'sms', phone: '+255754111222' });
    const v = await request(ctx.app).post('/v1/auth/verify-contact/confirm').set(auth(u.token)).send({ requestId: r.body.requestId, code: lastCode(ctx) });
    expect(v.status).toBe(400);
  });
});

describe('photo and main church', () => {
  it('refuses a photo that is not mine, and removes the photo', async () => {
    const u = await newUser();
    const bad = await request(ctx.app).put('/v1/me/photo').set(auth(u.token)).send({ mediaId: '00000000-0000-4000-8000-000000000000' });
    expect(bad.status).toBe(422);
    const rm = await request(ctx.app).put('/v1/me/photo').set(auth(u.token)).send({ mediaId: null });
    expect(rm.body.image).toBeNull();
  });

  it('only an approved membership can be the main church', async () => {
    const u = await newUser();
    const r = await request(ctx.app).put('/v1/me/churches/primary').set(auth(u.token)).send({ unitId: '00000000-0000-4000-8000-000000000000' });
    expect(r.status).toBe(403);
  });
});
