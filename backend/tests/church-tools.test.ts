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

describe('church tools', () => {
  it('lets a secretary approve members and an editor post and publish sermons, only at their own church', async () => {
    const [a] = await ctx.deps.db('units').insert({ kind: 'church', name: 'Grace A', verification_status: 'verified' }).returning('id');
    const [b] = await ctx.deps.db('units').insert({ kind: 'church', name: 'Grace B', verification_status: 'verified' }).returning('id');
    const sec = await newUser('katibu@example.com', '+255712000401');
    const edit = await newUser('mhariri@example.com', '+255712000402');
    const member = await newUser('mshirika@example.com', '+255712000403');
    await giveRole(sec.id, a.id, 'secretary');
    await giveRole(edit.id, a.id, 'editor');

    await request(ctx.app).post(`/v1/churches/${a.id}/join`).set(auth(member.token));
    expect((await request(ctx.app).get(`/v1/churches/${a.id}/my-access`).set(auth(member.token))).body.permissions).toEqual([]);
    expect((await request(ctx.app).get(`/v1/churches/${a.id}/my-access`).set(auth(sec.token))).body.permissions).toContain('members.manage');

    // a member cannot see the list; the secretary of A cannot touch B
    expect((await request(ctx.app).get(`/v1/churches/${a.id}/members`).set(auth(member.token))).status).toBe(403);
    expect((await request(ctx.app).get(`/v1/churches/${b.id}/members`).set(auth(sec.token))).status).toBe(403);
    const pending = await request(ctx.app).get(`/v1/churches/${a.id}/members`).set(auth(sec.token));
    expect(pending.body.members).toHaveLength(1);
    expect((await request(ctx.app).post(`/v1/churches/${a.id}/members/${member.id}/approve`).set(auth(sec.token))).status).toBe(200);
    expect((await request(ctx.app).post(`/v1/churches/${a.id}/members/${member.id}/approve`).set(auth(sec.token))).status).toBe(409);
    expect((await request(ctx.app).get(`/v1/churches/${a.id}`).set(auth(member.token))).body.church).toMatchObject({ membership: 'active', members: 1 });
    expect((await request(ctx.app).get(`/v1/churches/${a.id}/overview`).set(auth(sec.token))).body).toMatchObject({ members: 1, pending: 0 });

    // posting
    expect((await request(ctx.app).post(`/v1/churches/${a.id}/posts`).set(auth(member.token)).send({ body: 'Hello all' })).status).toBe(403);
    const post = await request(ctx.app).post(`/v1/churches/${a.id}/posts`).set(auth(edit.token)).send({ kind: 'announcement', title: 'Communion', body: 'Next Sunday after the service.' });
    expect(post.status).toBe(201);
    expect((await request(ctx.app).post(`/v1/churches/${b.id}/posts`).set(auth(edit.token)).send({ body: 'Not mine to post' })).status).toBe(403);
    // another officer of church A may delete A's post; a member and an officer of B may not
    const edit2 = await newUser('mhariri2@example.com', '+255712000404');
    const editB = await newUser('mhariri-b@example.com', '+255712000405');
    await giveRole(edit2.id, a.id, 'editor');
    await giveRole(editB.id, b.id, 'editor');
    expect((await request(ctx.app).delete(`/v1/posts/${post.body.id}`).set(auth(member.token))).status).toBe(404);
    expect((await request(ctx.app).delete(`/v1/posts/${post.body.id}`).set(auth(editB.token))).status).toBe(404);
    expect((await request(ctx.app).delete(`/v1/posts/${post.body.id}`).set(auth(edit2.token))).status).toBe(204);
    expect((await request(ctx.app).post(`/v1/posts/${post.body.id}/restore`).set(auth(edit.token))).status).toBe(404);
    expect((await request(ctx.app).post(`/v1/posts/${post.body.id}/restore`).set(auth(edit2.token))).status).toBe(204);
    const sermon = await request(ctx.app).post(`/v1/churches/${a.id}/sermons`).set(auth(edit.token)).send({
      title: 'Born again', preacher: 'Pastor Kiyeji', preachedOn: '2026-12-13', scripture: 'JHN.3.1-JHN.3.8', summary: 'A new beginning.', keyPoints: ['You must be born again'], videoUrl: 'https://youtu.be/abcdefghijk',
    });
    expect(sermon.status).toBe(201);
    expect((await request(ctx.app).post(`/v1/churches/${a.id}/sermons`).set(auth(edit.token)).send({ title: 'Bad link', preacher: 'X Y', preachedOn: '2026-12-13', videoUrl: 'http://evil.example/x' })).status).toBe(400);

    const feed = await request(ctx.app).get('/v1/feed');
    const kinds = feed.body.posts.map((p: any) => p.kind).sort();
    expect(kinds).toEqual(['announcement', 'sermon']);
    expect(feed.body.posts.find((p: any) => p.kind === 'sermon')).toMatchObject({ unit: { name: 'Grace A' }, sermon: { preacher: 'Pastor Kiyeji', keyPoints: [{ point: 'You must be born again', verses: [] }] } });
    const church = await request(ctx.app).get(`/v1/churches/${a.id}`);
    expect(church.body.church.posts).toHaveLength(2);
  });
});
