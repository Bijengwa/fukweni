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

const PW = 'mvua inanyesha leo 7';
async function newUser(email: string, phone: string) {
  const r = await request(ctx.app).post('/v1/auth/signup').set('X-Device-Id', newDeviceId()).send({
    email, phone, password: PW, birthDate: '1990-03-10', acceptTerms: true, policyVersion: ctx.deps.config.POLICY_VERSION,
  });
  await request(ctx.app).post('/v1/auth/verify-contact/confirm').set('Authorization', `Bearer ${r.body.accessToken}`).send({ requestId: r.body.verify.requestId, code: lastEmailCode(ctx) });
  const s = await request(ctx.app).post('/v1/auth/password/sign-in').set('X-Device-Id', newDeviceId()).send({ identifier: email, password: PW });
  return { token: s.body.accessToken as string, id: r.body.user.id as string };
}
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('policy version', () => {
  it('is a version number with a separate date', async () => {
    const r = await request(ctx.app).get('/v1/auth/policy');
    expect(r.body.policyVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(r.body.effectiveDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('password reset code', () => {
  it('allows only 5 tries per code, even when many guesses arrive at once', async () => {
    await newUser('reset@example.com', '+255712000901');
    const f = await request(ctx.app).post('/v1/auth/password/forgot').send({ email: 'reset@example.com' });
    const right = lastEmailCode(ctx);
    const wrong = right === '000000' ? '111111' : '000000';
    const tries = await Promise.all(Array.from({ length: 12 }, () => request(ctx.app).post('/v1/auth/password/reset-code').send({ requestId: f.body.requestId, code: wrong })));
    expect(tries.every((t) => t.status === 400)).toBe(true);
    // The code is dead now, even the right one.
    expect((await request(ctx.app).post('/v1/auth/password/reset-code').send({ requestId: f.body.requestId, code: right })).status).toBe(400);
  });
});

describe('teens in comments', () => {
  it('hides an under-18 commenter from other people, and hides posts of suspended accounts', async () => {
    const a = await newUser('mwandishi@example.com', '+255712000911');
    const teen = await newUser('kijana2@example.com', '+255712000912');
    await ctx.deps.db('users').where({ id: teen.id }).update({ birth_date: '2012-01-01' });
    const post = await request(ctx.app).post('/v1/posts').set(auth(a.token)).send({ body: 'Habari za leo' });
    expect((await request(ctx.app).post(`/v1/posts/${post.body.id}/comments`).set(auth(teen.token)).send({ body: 'Amina!' })).status).toBe(201);
    const seen = await request(ctx.app).get(`/v1/posts/${post.body.id}/comments`);
    expect(seen.body.comments[0].author).toEqual({ name: 'Fukweni member', username: null });
    const own = await request(ctx.app).get(`/v1/posts/${post.body.id}/comments`).set(auth(teen.token));
    expect(own.body.comments[0].mine).toBe(true);

    await ctx.deps.db('users').where({ id: a.id }).update({ status: 'suspended' });
    expect((await request(ctx.app).get(`/v1/posts/${post.body.id}`)).status).toBe(404);
  });
});

describe('parent approval', () => {
  it('only reaches a parent whose phone is verified', async () => {
    const parent = await newUser('mzazi@example.com', '+255712000921');
    const teen = await newUser('mtoto@example.com', '+255712000922');
    await ctx.deps.db('users').where({ id: teen.id }).update({ birth_date: '2012-01-01', account_stage: 'waiting_parent' });
    expect((await request(ctx.app).post('/v1/me/guardian').set(auth(teen.token)).send({ phone: '+255712000921' })).status).toBe(202);
    // Signed up with this phone but never proved it: no request shows.
    expect((await request(ctx.app).get('/v1/guardian/requests').set(auth(parent.token))).body.requests).toEqual([]);
    await ctx.deps.db('users').where({ id: parent.id }).update({ phone_number_verified: true });
    expect((await request(ctx.app).get('/v1/guardian/requests').set(auth(parent.token))).body.requests).toHaveLength(1);
  });
});
