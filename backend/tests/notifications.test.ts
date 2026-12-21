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

async function newUser(email: string, phone: string) {
  const r = await request(ctx.app).post('/v1/auth/signup').set('X-Device-Id', newDeviceId()).send({
    email, phone, password: 'mvua inanyesha leo 7', birthDate: '1990-03-10', acceptTerms: true, policyVersion: ctx.deps.config.POLICY_VERSION,
  });
  await request(ctx.app).post('/v1/auth/verify-contact/confirm').set('Authorization', `Bearer ${r.body.accessToken}`).send({ requestId: r.body.verify.requestId, code: lastEmailCode(ctx) });
  const s = await request(ctx.app).post('/v1/auth/password/sign-in').set('X-Device-Id', newDeviceId()).send({ identifier: email, password: 'mvua inanyesha leo 7' });
  return { token: s.body.accessToken as string, id: r.body.user.id as string };
}
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
async function giveRole(userId: string, unitId: string, roleKey: string) {
  const role = await ctx.deps.db('roles').whereNull('organization_id').andWhere({ key: roleKey }).first('id');
  const [office] = await ctx.deps.db('offices').insert({ unit_id: unitId, role_id: role.id }).returning('id');
  await ctx.deps.db('office_holders').insert({ office_id: office.id, user_id: userId });
}

describe('notifications', () => {
  it('tells people about comments, answers and church decisions, only to them', async () => {
    const author = await newUser('mwandishi@example.com', '+255712000501');
    const other = await newUser('jirani@example.com', '+255712000502');
    const post = await request(ctx.app).post('/v1/posts').set(auth(author.token)).send({ kind: 'text', body: 'Mungu ni mwema siku zote.' });
    expect(post.status).toBe(201);
    await request(ctx.app).post(`/v1/posts/${post.body.id}/comments`).set(auth(author.token)).send({ body: 'Amina mwenyewe' });
    expect((await request(ctx.app).get('/v1/me/notifications/count').set(auth(author.token))).body.unread).toBe(0); // not told about own comment
    await request(ctx.app).post(`/v1/posts/${post.body.id}/comments`).set(auth(other.token)).send({ body: 'Amen!' });
    const list = await request(ctx.app).get('/v1/me/notifications').set(auth(author.token));
    expect(list.body.unread).toBe(1);
    expect(list.body.items[0]).toMatchObject({ kind: 'comment', targetType: 'post', targetId: post.body.id, read: false });
    expect(list.body.items[0].actor.username).toBeTruthy();
    expect((await request(ctx.app).get('/v1/me/notifications').set(auth(other.token))).body.items).toHaveLength(0);
    expect((await request(ctx.app).get('/v1/me/notifications')).status).toBe(401);

    const q = await request(ctx.app).post('/v1/questions').set(auth(author.token)).send({ title: 'How do I pray when I feel empty?', topics: ['prayer'] });
    await request(ctx.app).post(`/v1/questions/${q.body.id}/answers`).set(auth(other.token)).send({ body: 'Start with the Psalms and be honest with God.' });
    expect((await request(ctx.app).get('/v1/me/notifications/count').set(auth(author.token))).body.unread).toBe(2);

    await request(ctx.app).post('/v1/me/notifications/read').set(auth(author.token)).send({});
    expect((await request(ctx.app).get('/v1/me/notifications/count').set(auth(author.token))).body.unread).toBe(0);

    const [a] = await ctx.deps.db('units').insert({ kind: 'church', name: 'Grace A', verification_status: 'verified' }).returning('id');
    const sec = await newUser('katibu2@example.com', '+255712000503');
    await giveRole(sec.id, a.id, 'secretary');
    await request(ctx.app).post(`/v1/churches/${a.id}/join`).set(auth(other.token));
    await request(ctx.app).post(`/v1/churches/${a.id}/members/${other.id}/approve`).set(auth(sec.token));
    const mine = await request(ctx.app).get('/v1/me/notifications').set(auth(other.token));
    expect(mine.body.items.find((n: { kind: string }) => n.kind === 'join_approved')).toMatchObject({ name: 'Grace A', actor: null });
  });
});
