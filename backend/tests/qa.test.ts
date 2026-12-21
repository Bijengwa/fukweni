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
  await request(ctx.app).post('/v1/auth/verify-contact/confirm').set('Authorization', `Bearer ${r.body.accessToken}`).send({ requestId: r.body.verify.requestId, code: lastEmailCode(ctx) });
  const s = await request(ctx.app).post('/v1/auth/password/sign-in').set('X-Device-Id', newDeviceId()).send({ identifier: email, password: 'mvua inanyesha leo 7' });
  return { token: s.body.accessToken as string, id: r.body.user.id as string };
}
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('questions and answers', () => {
  it('lists topics, takes a question and answers, votes, and marks the helpful answer', async () => {
    const asker = await newUser('neema@example.com', '+255712000101');
    const a = await newUser('juma@example.com', '+255712000102');
    const b = await newUser('asha@example.com', '+255712000103');
    expect((await request(ctx.app).get('/v1/topics')).body.topics.length).toBeGreaterThan(5);
    expect((await request(ctx.app).post('/v1/questions').send({ title: 'How do I pray well?' })).status).toBe(401);

    const q = await request(ctx.app).post('/v1/questions').set(auth(asker.token)).send({ title: 'How do I pray when I feel empty?', body: 'Some days I have no words.', anonymous: true, topics: ['prayer'], verses: ['ROM.8.26'] });
    expect(q.status).toBe(201);
    const list = await request(ctx.app).get('/v1/questions');
    expect(list.body.questions).toHaveLength(1);
    expect(list.body.questions[0]).toMatchObject({ answers: 0, answered: false, top: null, author: { anonymous: true, name: null, username: null } });
    expect((await request(ctx.app).get('/v1/questions').query({ topic: 'prayer' })).body.questions).toHaveLength(1);
    expect((await request(ctx.app).get('/v1/questions').query({ topic: 'baptism' })).body.questions).toHaveLength(0);
    expect((await request(ctx.app).get('/v1/questions').query({ q: 'EMPTY' })).body.questions).toHaveLength(1);

    const a1 = await request(ctx.app).post(`/v1/questions/${q.body.id}/answers`).set(auth(a.token)).send({ body: 'Start with one honest sentence to God.', verses: ['PSA.62.8'] });
    const a2 = await request(ctx.app).post(`/v1/questions/${q.body.id}/answers`).set(auth(b.token)).send({ body: 'Read a psalm out loud and pray it back.' });
    expect(a1.status).toBe(201);

    expect((await request(ctx.app).put(`/v1/answers/${a1.body.id}/vote`).set(auth(a.token)).send({ value: 1 })).body.error).toBe('own_answer');
    expect((await request(ctx.app).put(`/v1/answers/${a1.body.id}/vote`).set(auth(b.token)).send({ value: 1 })).body).toEqual({ score: 1, myVote: 1 });
    expect((await request(ctx.app).put(`/v1/answers/${a1.body.id}/vote`).set(auth(b.token)).send({ value: -1 })).body.score).toBe(-1);
    expect((await request(ctx.app).put(`/v1/answers/${a1.body.id}/vote`).set(auth(b.token)).send({ value: 0 })).body.score).toBe(0);
    await request(ctx.app).put(`/v1/answers/${a2.body.id}/vote`).set(auth(a.token)).send({ value: 1 });

    const detail = await request(ctx.app).get(`/v1/questions/${q.body.id}`).set(auth(asker.token));
    expect(detail.body.question).toMatchObject({ mine: true, author: { anonymous: true } });
    expect(detail.body.answers).toHaveLength(2);
    expect(detail.body.answers[0].id).toBe(a2.body.id);

    expect((await request(ctx.app).put(`/v1/answers/${a1.body.id}/helpful`).set(auth(a.token)).send({ on: true })).body.error).toBe('not_asker');
    expect((await request(ctx.app).put(`/v1/answers/${a1.body.id}/helpful`).set(auth(asker.token)).send({ on: true })).status).toBe(200);
    const after = await request(ctx.app).get(`/v1/questions/${q.body.id}`);
    expect(after.body.question.answered).toBe(true);
    expect(after.body.answers[0].id).toBe(a1.body.id);
    expect(after.body.answers[0].helpful).toBe(true);
    expect((await request(ctx.app).get('/v1/questions')).body.questions[0].top.body).toContain('honest sentence');

    expect((await request(ctx.app).delete(`/v1/questions/${q.body.id}`).set(auth(a.token))).status).toBe(404);
    expect((await request(ctx.app).delete(`/v1/questions/${q.body.id}`).set(auth(asker.token))).status).toBe(204);
    expect((await request(ctx.app).get('/v1/questions')).body.questions).toHaveLength(0);
  });

  it('keeps asking and answering for adults, and refuses short titles', async () => {
    const adult = await newUser('neema@example.com', '+255712000101');
    const teenBirth = new Date();
    teenBirth.setUTCFullYear(teenBirth.getUTCFullYear() - 15);
    const teen = await newUser('teen@example.com', '+255712000102', teenBirth.toISOString().slice(0, 10));
    expect((await request(ctx.app).post('/v1/questions').set(auth(teen.token)).send({ title: 'A question from a teen' })).status).toBe(403);
    expect((await request(ctx.app).post('/v1/questions').set(auth(adult.token)).send({ title: 'Short' })).status).toBe(400);
    const q = await request(ctx.app).post('/v1/questions').set(auth(adult.token)).send({ title: 'What is baptism for?' });
    expect((await request(ctx.app).post(`/v1/questions/${q.body.id}/answers`).set(auth(teen.token)).send({ body: 'I think it is a sign.' })).status).toBe(403);
  });
});
