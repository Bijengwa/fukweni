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

async function newUser(email: string, phone: string, birthDate = '1995-03-10') {
  const r = await request(ctx.app).post('/v1/auth/signup').set('X-Device-Id', newDeviceId()).send({
    email, phone, password: 'mvua inanyesha leo 7', birthDate, acceptTerms: true, policyVersion: ctx.deps.config.POLICY_VERSION,
  });
  const v = await request(ctx.app).post('/v1/auth/verify-contact/confirm').set('Authorization', `Bearer ${r.body.accessToken}`).send({ requestId: r.body.verify.requestId, code: lastEmailCode(ctx) });
  expect(v.status).toBe(200);
  // The code check changed the stage, so ask for a token that knows it.
  const s = await request(ctx.app).post('/v1/auth/password/sign-in').set('X-Device-Id', newDeviceId()).send({ identifier: email, password: 'mvua inanyesha leo 7' });
  return { token: s.body.accessToken as string, id: r.body.user.id as string };
}
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('feed', () => {
  it('is open to everyone, and an adult can post, get Amen, and be commented on', async () => {
    const a = await newUser('neema@example.com', '+255712000101');
    const b = await newUser('juma@example.com', '+255712000102');
    expect((await request(ctx.app).get('/v1/feed')).body.posts).toEqual([]);
    expect((await request(ctx.app).post('/v1/posts').send({ body: 'Hello' })).status).toBe(401);

    const p = await request(ctx.app).post('/v1/posts').set(auth(a.token)).send({ kind: 'testimony', body: 'Mungu ni mwema sana.', verses: ['PSA.23.1'] });
    expect(p.status).toBe(201);
    const feed = await request(ctx.app).get('/v1/feed').set(auth(b.token));
    expect(feed.body.posts).toHaveLength(1);
    expect(feed.body.posts[0]).toMatchObject({ kind: 'testimony', amens: 0, amened: false, mine: false, verses: ['PSA.23.1'] });
    expect(feed.body.posts[0].author.username).toBe('neema');

    const amen = await request(ctx.app).put(`/v1/posts/${p.body.id}/amen`).set(auth(b.token)).send({ on: true });
    expect(amen.body).toEqual({ amens: 1, amened: true });
    expect((await request(ctx.app).put(`/v1/posts/${p.body.id}/amen`).set(auth(b.token)).send({ on: true })).body.amens).toBe(1);
    expect((await request(ctx.app).get('/v1/feed').set(auth(b.token))).body.posts[0].amened).toBe(true);
    expect((await request(ctx.app).put(`/v1/posts/${p.body.id}/amen`).set(auth(b.token)).send({ on: false })).body.amens).toBe(0);

    const c = await request(ctx.app).post(`/v1/posts/${p.body.id}/comments`).set(auth(b.token)).send({ body: 'Amen dada!' });
    expect(c.status).toBe(201);
    const list = await request(ctx.app).get(`/v1/posts/${p.body.id}/comments`).set(auth(b.token));
    expect(list.body.comments[0]).toMatchObject({ body: 'Amen dada!', mine: true });
    expect((await request(ctx.app).get(`/v1/posts/${p.body.id}`)).body.post.comments).toBe(1);
    expect((await request(ctx.app).delete(`/v1/comments/${c.body.id}`).set(auth(a.token))).status).toBe(404);
    expect((await request(ctx.app).delete(`/v1/comments/${c.body.id}`).set(auth(b.token))).status).toBe(204);

    expect((await request(ctx.app).delete(`/v1/posts/${p.body.id}`).set(auth(b.token))).status).toBe(404);
    expect((await request(ctx.app).delete(`/v1/posts/${p.body.id}`).set(auth(a.token))).status).toBe(204);
    expect((await request(ctx.app).get('/v1/feed')).body.posts).toEqual([]);
  });

  it('lets only the person who deleted a post bring it back, and only for 10 minutes', async () => {
    const a = await newUser('neema@example.com', '+255712000101');
    const b = await newUser('juma@example.com', '+255712000102');
    const p = await request(ctx.app).post('/v1/posts').set(auth(a.token)).send({ body: 'Bwana asifiwe' });
    expect((await request(ctx.app).get('/v1/feed').set(auth(a.token))).body.posts[0]).toMatchObject({ mine: true, canDelete: true });
    expect((await request(ctx.app).get('/v1/feed').set(auth(b.token))).body.posts[0]).toMatchObject({ mine: false, canDelete: false });
    expect((await request(ctx.app).delete(`/v1/posts/${p.body.id}`).set(auth(a.token))).status).toBe(204);
    expect((await request(ctx.app).delete(`/v1/posts/${p.body.id}`).set(auth(a.token))).status).toBe(404);
    expect((await request(ctx.app).post(`/v1/posts/${p.body.id}/restore`).set(auth(b.token))).status).toBe(404);
    expect((await request(ctx.app).post(`/v1/posts/${p.body.id}/restore`)).status).toBe(401);
    expect((await request(ctx.app).post(`/v1/posts/${p.body.id}/restore`).set(auth(a.token))).status).toBe(204);
    expect((await request(ctx.app).get('/v1/feed')).body.posts).toHaveLength(1);
    await request(ctx.app).delete(`/v1/posts/${p.body.id}`).set(auth(a.token));
    await ctx.deps.db.raw("UPDATE posts SET deleted_at = now() - interval '11 minutes' WHERE id = ?", [p.body.id]);
    expect((await request(ctx.app).post(`/v1/posts/${p.body.id}/restore`).set(auth(a.token))).status).toBe(404);
  });

  it('keeps posting for adults, lets teens read, and rejects church-only kinds and bad verses', async () => {
    const adult = await newUser('neema@example.com', '+255712000101');
    const teenBirth = new Date();
    teenBirth.setUTCFullYear(teenBirth.getUTCFullYear() - 15);
    const teen = await newUser('teen@example.com', '+255712000102', teenBirth.toISOString().slice(0, 10));
    const t = await request(ctx.app).post('/v1/posts').set(auth(teen.token)).send({ body: 'Hi everyone' });
    expect(t.status).toBe(403);
    expect((await request(ctx.app).post('/v1/posts').set(auth(adult.token)).send({ kind: 'sermon', body: 'Not allowed' })).status).toBe(400);
    expect((await request(ctx.app).post('/v1/posts').set(auth(adult.token)).send({ body: 'x' })).status).toBe(400);
    expect((await request(ctx.app).post('/v1/posts').set(auth(adult.token)).send({ body: 'Fine', verses: ['not a verse'] })).status).toBe(400);
  });

  it('pages the feed, filters by kind, and takes reports', async () => {
    const a = await newUser('neema@example.com', '+255712000101');
    const ids: string[] = [];
    const rows = Array.from({ length: 22 }, (_, i) => ({
      author_user_id: a.id, kind: i % 2 ? 'prayer_request' : 'text', body: `Post ${i}`, visibility: 'public', status: 'published',
      published_at: new Date(Date.now() - i * 60_000),
    }));
    for (const row of await ctx.deps.db('posts').insert(rows).returning('id')) ids.push(row.id);
    const first = await request(ctx.app).get('/v1/feed');
    expect(first.body.posts).toHaveLength(20);
    expect(first.body.next).toBeTruthy();
    const second = await request(ctx.app).get('/v1/feed').query({ cursor: first.body.next });
    expect(second.body.posts).toHaveLength(2);
    expect(second.body.next).toBeNull();
    const prayers = await request(ctx.app).get('/v1/feed').query({ kind: 'prayer_request' });
    expect(prayers.body.posts.every((p: { kind: string }) => p.kind === 'prayer_request')).toBe(true);
    expect((await request(ctx.app).get('/v1/feed').query({ cursor: 'junk' })).status).toBe(400);
    const rep = await request(ctx.app).post('/v1/reports').set(auth(a.token)).send({ type: 'post', id: ids[0], reason: 'spam' });
    expect(rep.status).toBe(201);
    expect(await ctx.deps.db('content_reports').count()).toEqual([{ count: '1' }]);
  });
});

describe('people pages', () => {
  it('shows an adult profile with public posts, hides teens, lists my churches', async () => {
    const u = await (async () => {
      const r = await request(ctx.app).post('/v1/auth/signup').set('X-Device-Id', newDeviceId()).send({ email: 'ruth@example.com', phone: '+255712000301', password: 'mvua inanyesha leo 7', birthDate: '1992-01-01', acceptTerms: true, policyVersion: ctx.deps.config.POLICY_VERSION });
      await request(ctx.app).post('/v1/auth/verify-contact/confirm').set('Authorization', `Bearer ${r.body.accessToken}`).send({ requestId: r.body.verify.requestId, code: lastEmailCode(ctx) });
      const s = await request(ctx.app).post('/v1/auth/password/sign-in').set('X-Device-Id', newDeviceId()).send({ identifier: 'ruth@example.com', password: 'mvua inanyesha leo 7' });
      return s.body.accessToken as string;
    })();
    const me = await request(ctx.app).get('/v1/me').set('Authorization', `Bearer ${u}`);
    const username = me.body.user?.username ?? me.body.username;
    expect(username).toBeTruthy();
    await request(ctx.app).post('/v1/posts').set('Authorization', `Bearer ${u}`).send({ kind: 'testimony', body: 'God is good.' });
    const page = await request(ctx.app).get(`/v1/people/${username}`);
    expect(page.status).toBe(200);
    expect(page.body.person).toMatchObject({ username, posts: 1, mine: false });
    expect((await request(ctx.app).get(`/v1/people/${username}/posts`)).body.posts).toHaveLength(1);
    expect((await request(ctx.app).get('/v1/people/nobody.here')).status).toBe(404);
    // a teen is never public
    await ctx.deps.db('users').where({ name: 'ruth' }).update({ birth_date: new Date(Date.now() - 15 * 365 * 86400000) });
    expect((await request(ctx.app).get(`/v1/people/${username}`)).status).toBe(404);
    expect((await request(ctx.app).get('/v1/me/churches').set('Authorization', `Bearer ${u}`)).body).toEqual({ following: [], memberships: [] });
    expect((await request(ctx.app).get('/v1/me/churches')).status).toBe(401);
  });
});
