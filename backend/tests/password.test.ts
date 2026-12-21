import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { makeCtx, newDeviceId, lastEmailCode, WEB_ORIGIN, type TestCtx } from './helpers.js';

let ctx: TestCtx;
beforeEach(async () => {
  ctx?.close && (await ctx.close());
  ctx = await makeCtx();
  const keys = await ctx.deps.redis.keys('fukweni-test:*');
  for (const k of keys) await ctx.deps.redis.del(k.replace('fukweni-test:', ''));
});
afterAll(async () => ctx?.close());

const PASSWORD = 'mvua inanyesha leo 7';
const EMAIL = 'neema.joseph@example.com';

function signup(over: Record<string, unknown> = {}, deviceId = newDeviceId()) {
  return request(ctx.app)
    .post('/v1/auth/signup')
    .set('X-Device-Id', deviceId)
    .send({
      email: EMAIL,
      phone: '+255712000101',
      password: PASSWORD,
      birthDate: '1995-03-10',
      acceptTerms: true,
      policyVersion: ctx.deps.config.POLICY_VERSION,
      ...over,
    });
}

function verifyEmail(accessToken: string, requestId: string) {
  return request(ctx.app)
    .post('/v1/auth/verify-contact/confirm')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ requestId, code: lastEmailCode(ctx) });
}

function signIn(identifier: string, password = PASSWORD, extra: Record<string, unknown> = {}) {
  return request(ctx.app).post('/v1/auth/password/sign-in').set('X-Device-Id', newDeviceId()).send({ identifier, password, ...extra });
}

async function activeUser() {
  const r = await signup();
  const v = await verifyEmail(r.body.accessToken, r.body.verify.requestId);
  expect(v.status).toBe(200);
  return r;
}

describe('password sign-up', () => {
  it('needs only email, phone, password and birth date, and verifies the email by code', async () => {
    const r = await signup();
    expect(r.status).toBe(201);
    expect(r.body.user.stage).toBe('needs_verification');
    expect(r.body.verify.channel).toBe('email');
    expect(r.body.verify.sentTo).not.toContain('neema.joseph');
    expect(ctx.sms).toHaveLength(0);
    const row = await ctx.deps.db('user_passwords').where({ user_id: r.body.user.id }).first();
    expect(row.hash).toMatch(/^\$argon2id\$/);
    const consents = await ctx.deps.db('user_consents').where({ user_id: r.body.user.id });
    expect(consents.map((c) => c.consent_key).sort()).toEqual(['privacy', 'terms']);
    expect(await ctx.deps.db('handles').where({ user_id: r.body.user.id }).first()).toBeUndefined();
    const v = await verifyEmail(r.body.accessToken, r.body.verify.requestId);
    expect(v.status).toBe(200);
    expect(v.body.stage).toBe('active');
    expect(v.body.username).toBe('neema.joseph');
    const u = await ctx.deps.db('users').where({ id: r.body.user.id }).first();
    expect(u.email_verified).toBe(true);
    expect(u.phone_number_verified).toBe(false);
  });

  it('adds 4 digits when the username from the email is taken, and avoids reserved names', async () => {
    await activeUser();
    const b = await signup({ email: 'neema.joseph@other.com', phone: '+255712000122' });
    const vb = await verifyEmail(b.body.accessToken, b.body.verify.requestId);
    expect(vb.body.username).toMatch(/^neema\.joseph\d{4}$/);
    const c = await signup({ email: 'admin@example.com', phone: '+255712000123' });
    expect((await verifyEmail(c.body.accessToken, c.body.verify.requestId)).body.username).toBe('u.admin');
  });

  it('blocks under 13 and sends 13 to 17 to the guardian step', async () => {
    const young = new Date();
    young.setUTCFullYear(young.getUTCFullYear() - 12);
    expect((await signup({ birthDate: young.toISOString().slice(0, 10) })).body.error).toBe('too_young');
    const teen = new Date();
    teen.setUTCFullYear(teen.getUTCFullYear() - 15);
    const r = await signup({ birthDate: teen.toISOString().slice(0, 10), email: 'teen@example.com', phone: '+255712000102' });
    const v = await verifyEmail(r.body.accessToken, r.body.verify.requestId);
    expect(v.body.stage).toBe('waiting_parent');
  });

  it('refuses short or personal passwords, missing contacts and terms not accepted; allows 8 characters', async () => {
    expect((await signup({ password: 'short' })).body.reason).toBe('too_short');
    expect((await signup({ password: 'neema.joseph-2026' })).body.reason).toBe('has_personal_info');
    expect((await signup({ password: '12345678' })).body.reason).toBe('too_common');
    expect((await signup({ phone: undefined })).status).toBe(400);
    expect((await signup({ email: undefined })).status).toBe(400);
    expect((await signup({ phone: '12' })).body.error).toBe('invalid_phone');
    expect((await signup({ acceptTerms: false })).status).toBe(400);
    expect((await signup({ name: 'Extra' })).status).toBe(400);
    expect((await signup({ password: 'kiboko77' })).status).toBe(201);
  });

  it('says a contact is used when it already is', async () => {
    await signup();
    expect((await signup({ phone: '+255712000109' })).body.error).toBe('contact_taken');
    expect((await signup({ email: 'other@example.com' })).body.error).toBe('contact_taken');
  });

  it('frees an unverified email and phone after 24 hours', async () => {
    const r = await signup();
    await ctx.deps.db('users').where({ id: r.body.user.id }).update({ created_at: new Date(Date.now() - 25 * 3600_000) });
    expect((await signup()).status).toBe(201);
  });
});

describe('password sign-in', () => {
  it('signs in with a verified email only, and gives one message for every failure', async () => {
    await activeUser();
    const ok = await signIn('Neema.Joseph@Example.com');
    expect(ok.status).toBe(200);
    expect(ok.body.user.stage).toBe('active');
    // Username and a phone that is not verified yet cannot sign in.
    expect((await signIn('neema.joseph')).status).toBe(401);
    expect((await signIn('0712 000 101')).status).toBe(401);
    const wrong = await signIn(EMAIL, 'nope nope nope');
    const nobody = await signIn('nobody@example.com', 'nope nope nope');
    expect(wrong.status).toBe(401);
    expect(nobody.body).toEqual(wrong.body);
  });

  it('signs in with the phone once it is verified', async () => {
    const r = await activeUser();
    await ctx.deps.db('users').where({ id: r.body.user.id }).update({ phone_number_verified: true });
    expect((await signIn('0712 000 101')).status).toBe(200);
  });

  it('does not let an unverified email sign in', async () => {
    expect((await signup()).status).toBe(201);
    expect((await signIn(EMAIL)).status).toBe(401);
  });

  it('locks a name after 10 wrong tries', async () => {
    await activeUser();
    for (let i = 0; i < 11; i += 1) await signIn(EMAIL, `wrong-${i}-xxxxxx`);
    expect((await signIn(EMAIL)).status).toBe(429);
  });

  it('web "remember me" off sets a browser-session cookie', async () => {
    await activeUser();
    const web = (extra: Record<string, unknown> = {}) =>
      request(ctx.app).post('/v1/auth/password/sign-in').set('X-Device-Id', newDeviceId()).set('X-Client', 'web').set('Origin', WEB_ORIGIN).send({ identifier: EMAIL, password: PASSWORD, ...extra });
    expect(String((await web()).headers['set-cookie'])).toMatch(/Max-Age/i);
    expect(String((await web({ remember: false })).headers['set-cookie'])).not.toMatch(/Max-Age|Expires/i);
  });
});

describe('forgot password by email code', () => {
  const forgot = (email: string) => request(ctx.app).post('/v1/auth/password/forgot').send({ email });
  const codeStep = (requestId: string, code: string) => request(ctx.app).post('/v1/auth/password/reset-code').send({ requestId, code });

  it('answers the same for unknown emails; a right code gives a single-use token that signs out other devices', async () => {
    const r = await activeUser();
    const before = ctx.emails.length;
    const unknown = await forgot('nobody@example.com');
    expect(ctx.emails).toHaveLength(before);
    const known = await forgot(EMAIL);
    expect(known.status).toBe(202);
    expect(Object.keys(known.body)).toEqual(Object.keys(unknown.body));
    expect(known.body.sentTo).not.toContain('neema.joseph');
    expect(ctx.emails).toHaveLength(before + 1);

    expect((await codeStep(known.body.requestId, '000000')).body.error).toBe('wrong_code');
    const good = await codeStep(known.body.requestId, lastEmailCode(ctx));
    expect(good.status).toBe(200);
    const token = good.body.resetToken as string;
    expect((await codeStep(known.body.requestId, lastEmailCode(ctx))).body.error).toBe('wrong_code');

    const weak = await request(ctx.app).post('/v1/auth/password/reset').send({ token, password: 'short' });
    expect(weak.body.reason).toBe('too_short');
    const reset = await request(ctx.app).post('/v1/auth/password/reset').send({ token, password: 'jua linawaka sana 9' });
    expect(reset.status).toBe(200);
    expect((await request(ctx.app).post('/v1/auth/password/reset').send({ token, password: 'jua linawaka sana 10' })).body.error).toBe('reset_invalid');
    const old = await request(ctx.app).post('/v1/auth/refresh').set('X-Device-Id', newDeviceId()).send({ sessionToken: r.body.sessionToken });
    expect(old.status).toBe(401);
    expect((await signIn(EMAIL, 'jua linawaka sana 9')).status).toBe(200);
  });

  it('kills the code after 5 wrong tries', async () => {
    await activeUser();
    const known = await forgot(EMAIL);
    for (let i = 0; i < 5; i += 1) await codeStep(known.body.requestId, '111111');
    expect((await codeStep(known.body.requestId, lastEmailCode(ctx))).body.error).toBe('wrong_code');
  });

  it('refuses an expired token', async () => {
    await activeUser();
    const known = await forgot(EMAIL);
    const good = await codeStep(known.body.requestId, lastEmailCode(ctx));
    await ctx.deps.db('password_resets').update({ expires_at: new Date(Date.now() - 1000) });
    expect((await request(ctx.app).post('/v1/auth/password/reset').send({ token: good.body.resetToken, password: 'jua linawaka sana 9' })).body.error).toBe('reset_invalid');
  });
});
