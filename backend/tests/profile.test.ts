import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { makeCtx, newDeviceId, lastEmailCode, type TestCtx } from './helpers.js';

let ctx: TestCtx;
beforeEach(async () => {
  ctx?.close && (await ctx.close());
  ctx = await makeCtx();
  const keys = await ctx.deps.redis.keys('fukweni-test:*');
  for (const k of keys) await ctx.deps.redis.del(k.replace('fukweni-test:', ''));
});
afterAll(async () => ctx?.close());

async function newUser(email = 'neema.joseph@example.com', phone = '+255712000101') {
  const r = await request(ctx.app).post('/v1/auth/signup').set('X-Device-Id', newDeviceId()).send({
    email, phone, password: 'mvua inanyesha leo 7', birthDate: '1995-03-10', acceptTerms: true, policyVersion: ctx.deps.config.POLICY_VERSION,
  });
  const v = await request(ctx.app).post('/v1/auth/verify-contact/confirm').set('Authorization', `Bearer ${r.body.accessToken}`).send({ requestId: r.body.verify.requestId, code: lastEmailCode(ctx) });
  expect(v.status).toBe(200);
  return { token: r.body.accessToken as string, id: r.body.user.id as string };
}
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('me', () => {
  it('shows the username, a masked phone, and asks for the phone only after a day', async () => {
    const u = await newUser();
    const me = await request(ctx.app).get('/v1/me').set(auth(u.token));
    expect(me.body.user.username).toBe('neema.joseph');
    expect(me.body.user.email_verified).toBe(true);
    expect(me.body.user.phone_number).not.toContain('712000');
    expect(me.body.user.phone_check_due).toBe(false);
    await ctx.deps.db('users').where({ id: u.id }).update({ created_at: new Date(Date.now() - 26 * 3600_000) });
    expect((await request(ctx.app).get('/v1/me').set(auth(u.token))).body.user.phone_check_due).toBe(true);
  });

  it('verifies the phone later with an SMS code', async () => {
    const u = await newUser();
    const req1 = await request(ctx.app).post('/v1/auth/verify-contact/request').set(auth(u.token)).send({ channel: 'sms' });
    expect(req1.status).toBe(202);
    const code = ctx.sms.at(-1)!.message.match(/(\d{6})/)![1]!;
    const ok = await request(ctx.app).post('/v1/auth/verify-contact/confirm').set(auth(u.token)).send({ requestId: req1.body.requestId, code });
    expect(ok.status).toBe(200);
    const me = await request(ctx.app).get('/v1/me').set(auth(u.token));
    expect(me.body.user.phone_number_verified).toBe(true);
    expect(me.body.user.phone_check_due).toBe(false);
  });

  it('changes the username once a day, and refuses taken and reserved names', async () => {
    const u = await newUser();
    const b = await newUser('other@example.com', '+255712000102');
    const patch = (t: string, username: string) => request(ctx.app).patch('/v1/me/username').set(auth(t)).send({ username });
    expect((await patch(u.token, 'Neema_J')).body.username).toBe('neema_j');
    expect((await patch(u.token, 'neema_k')).status).toBe(429);
    expect((await patch(b.token, 'neema_j')).body.error).toBe('username_taken');
    expect((await patch(b.token, 'admin')).body.error).toBe('username_taken');
    expect((await patch(b.token, 'no')).status).toBe(400);
    expect((await patch(b.token, 'other.person')).status).toBe(200);
  });

  it('saves name and bio', async () => {
    const u = await newUser();
    const r = await request(ctx.app).patch('/v1/me/profile').set(auth(u.token)).send({ name: 'Neema Joseph', bio: 'Naipenda Yesu' });
    expect(r.status).toBe(200);
    const me = await request(ctx.app).get('/v1/me').set(auth(u.token));
    expect(me.body.user.name).toBe('Neema Joseph');
    expect(me.body.user.bio).toBe('Naipenda Yesu');
  });

  it('asks for an email code before deleting when the phone is not verified, then deletes', async () => {
    const u = await newUser();
    await ctx.deps.db('sessions').where({ user_id: u.id }).update({ fresh_otp_at: new Date(Date.now() - 3600_000) });
    const early = await request(ctx.app).post('/v1/me/delete').set(auth(u.token)).send({});
    expect(early.body.error).toBe('step_up_required');
    const su = await request(ctx.app).post('/v1/auth/step-up/request').set(auth(u.token)).set('X-Device-Id', newDeviceId()).send({});
    expect(su.body.channel).toBe('email');
    expect(ctx.sms).toHaveLength(0);
    const bad = await request(ctx.app).post('/v1/auth/step-up/verify').set(auth(u.token)).send({ requestId: su.body.requestId, code: '000000' });
    expect(bad.body.error).toBe('wrong_code');
    const ok = await request(ctx.app).post('/v1/auth/step-up/verify').set(auth(u.token)).send({ requestId: su.body.requestId, code: lastEmailCode(ctx) });
    expect(ok.status).toBe(204);
    expect((await request(ctx.app).post('/v1/me/delete').set(auth(u.token)).send({})).status).toBe(202);
  });
});
