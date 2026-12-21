import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { makeCtx, newDeviceId, lastEmailCode, type TestCtx } from './helpers.js';
import { hashtagsIn, mentionsIn } from '../src/social/routes.js';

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

describe('composer text', () => {
  it('finds hashtags and mentions the way people type them', () => {
    expect(hashtagsIn('Asante #Neema na #imani_yetu! #a #neema email@x.com#no')).toEqual(['neema', 'imani_yetu']);
    expect(mentionsIn('Pamoja na @amani, @Juma.M. na mail a@bcd.com @ab')).toEqual(['amani', 'juma.m']);
  });
});

describe('hashtags and mentions', () => {
  it('links and tells adults, never under-18s or people who blocked you, and makes tags into a page', async () => {
    const a = await newUser('neema@example.com', '+255712000501');
    const b = await newUser('amani@example.com', '+255712000502');
    const teen = await newUser('kijana@example.com', '+255712000503');
    const blocker = await newUser('mzee@example.com', '+255712000504');
    await ctx.deps.db('users').where({ id: teen.id }).update({ birth_date: '2012-01-01' });
    await ctx.deps.db('blocks').insert({ blocker_id: blocker.id, blocked_id: a.id });

    // Suggestions while typing: adults only, nobody who blocked you, not yourself.
    const sug = await request(ctx.app).get('/v1/mentions/suggest?q=@').set(auth(a.token));
    expect(sug.status).toBe(400);
    const all = await request(ctx.app).get('/v1/mentions/suggest?q=a').set(auth(a.token));
    expect(all.body.people.map((p: { username: string }) => p.username)).toEqual(['amani']);
    expect((await request(ctx.app).get('/v1/mentions/suggest?q=kij').set(auth(a.token))).body.people).toEqual([]);
    expect((await request(ctx.app).get('/v1/mentions/suggest?q=mze').set(auth(a.token))).body.people).toEqual([]);
    expect((await request(ctx.app).get('/v1/mentions/suggest?q=ama')).status).toBe(401);

    const post = await request(ctx.app).post('/v1/posts').set(auth(a.token)).send({ kind: 'testimony', body: 'Asante @amani @kijana @mzee @nobody kwa maombi #Neema #maombi' });
    expect(post.status).toBe(201);
    const feed = await request(ctx.app).get('/v1/feed');
    expect(feed.body.posts[0].mentions).toEqual(['amani']);

    const told = await ctx.deps.db('notifications').where({ kind: 'mention' }).select('user_id');
    expect(told.map((n) => n.user_id)).toEqual([b.id]);

    // A tag page, and tag suggestions.
    await request(ctx.app).post('/v1/posts').set(auth(b.token)).send({ body: 'Leo #neema tena' });
    await request(ctx.app).post('/v1/posts').set(auth(b.token)).send({ body: 'Hakuna tagi hapa' });
    expect((await request(ctx.app).get('/v1/feed?tag=neema')).body.posts).toHaveLength(2);
    expect((await request(ctx.app).get('/v1/feed?tag=%23Neema')).body.posts).toHaveLength(2);
    expect((await request(ctx.app).get('/v1/feed?tag=maombi')).body.posts).toHaveLength(1);
    expect((await request(ctx.app).get('/v1/hashtags/suggest?q=ne')).body.tags).toEqual([{ tag: 'neema', posts: 2 }]);

    // Later the person stops being linkable (suspended): the post no longer links them.
    await ctx.deps.db('users').where({ id: b.id }).update({ status: 'suspended' });
    expect((await request(ctx.app).get(`/v1/posts/${post.body.id}`)).body.post.mentions).toEqual([]);
  });
});

describe('post as a church', () => {
  it('lets an officer with posting rights post as the church, with files and church kinds; nobody else', async () => {
    const [a] = await ctx.deps.db('units').insert({ kind: 'church', name: 'AGAPE Kunduchi', verification_status: 'verified' }).returning('id');
    const editor = await newUser('mhariri@example.com', '+255712000601');
    const member = await newUser('mshirika@example.com', '+255712000602');
    await giveRole(editor.id, a.id, 'editor');

    expect((await request(ctx.app).get('/v1/me/post-as').set(auth(editor.token))).body.churches).toEqual([{ id: a.id, name: 'AGAPE Kunduchi' }]);
    expect((await request(ctx.app).get('/v1/me/post-as').set(auth(member.token))).body.churches).toEqual([]);

    expect((await request(ctx.app).post('/v1/posts').set(auth(member.token)).send({ asUnitId: a.id, body: 'Si yangu' })).status).toBe(403);
    expect((await request(ctx.app).post('/v1/posts').set(auth(editor.token)).send({ asUnitId: a.id, kind: 'testimony', body: 'Ushuhuda wa kanisa' })).status).toBe(422);
    expect((await request(ctx.app).post('/v1/posts').set(auth(editor.token)).send({ kind: 'announcement', body: 'Tangazo binafsi' })).status).toBe(422);

    const ok = await request(ctx.app).post('/v1/posts').set(auth(editor.token)).send({ asUnitId: a.id, kind: 'announcement', body: 'Ibada ya shukrani Jumapili #shukrani', verses: ['PSA.100.4'] });
    expect(ok.status).toBe(201);
    const feed = await request(ctx.app).get('/v1/feed');
    expect(feed.body.posts[0]).toMatchObject({ kind: 'announcement', unit: { id: a.id, name: 'AGAPE Kunduchi' }, verses: ['PSA.100.4'] });
    expect((await request(ctx.app).get('/v1/feed?tag=shukrani')).body.posts).toHaveLength(1);
    expect(await ctx.deps.db('audit_log').where({ action: 'church.post', target_id: ok.body.id }).first('id')).toBeTruthy();
  });
});
