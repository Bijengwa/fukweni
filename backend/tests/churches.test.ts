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

async function makeChurch(name: string, lng: number, lat: number, extra: Record<string, unknown> = {}) {
  const [u] = await ctx.deps.db('units').insert({ kind: 'church', name, verification_status: 'verified', ...extra }).returning('id');
  await ctx.deps.db('church_details').insert({ unit_id: u.id, location: ctx.deps.db.raw('ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography', [lng, lat]), region: 'Dar es Salaam', ward: 'Kunduchi' });
  return u.id as string;
}

describe('churches', () => {
  it('lists, searches, orders by distance, and shows a church page', async () => {
    const near = await makeChurch('Near Church', 39.27, -6.77);
    await makeChurch('Far Church', 32.9, -2.5);
    await makeChurch('Hidden Church', 39.2, -6.8, { visibility: 'private' });
    await makeChurch('Removed Church', 39.2, -6.8, { verification_status: 'removed' });
    await ctx.deps.db('service_schedules').insert({ church_id: near, weekday: 0, name: 'Sunday service', start_time: '09:00', language: 'sw' });

    const all = await request(ctx.app).get('/v1/churches');
    expect(all.body.churches.map((c: any) => c.name)).toEqual(['Far Church', 'Near Church']);
    const byDistance = await request(ctx.app).get('/v1/churches').query({ lat: -6.77, lng: 39.27 });
    expect(byDistance.body.churches[0]).toMatchObject({ name: 'Near Church', distanceKm: 0 });
    expect((await request(ctx.app).get('/v1/churches').query({ q: 'far' })).body.churches).toHaveLength(1);
    expect((await request(ctx.app).get('/v1/churches').query({ q: 'kunduchi' })).body.churches).toHaveLength(2);
    expect((await request(ctx.app).get('/v1/churches').query({ lat: 1 })).status).toBe(400);

    const page = await request(ctx.app).get(`/v1/churches/${near}`);
    expect(page.status).toBe(200);
    expect(page.body.church).toMatchObject({ name: 'Near Church', verified: true, followers: 0, members: 0, following: false, membership: null });
    expect(page.body.church.schedule[0]).toMatchObject({ weekday: 0, name: 'Sunday service', start: '09:00' });
    const hidden = await ctx.deps.db('units').where({ name: 'Hidden Church' }).first('id');
    expect((await request(ctx.app).get(`/v1/churches/${hidden.id}`)).status).toBe(404);
  });

  it('follows and asks to join, adults only, only for signed-in active people', async () => {
    const id = await makeChurch('Grace Church', 39.2, -6.8);
    const u = await newUser('neema@example.com', '+255712000201');
    expect((await request(ctx.app).put(`/v1/churches/${id}/follow`)).status).toBe(401);
    expect((await request(ctx.app).put(`/v1/churches/${id}/follow`).set(auth(u.token))).body).toEqual({ following: true });
    await request(ctx.app).put(`/v1/churches/${id}/follow`).set(auth(u.token));
    let page = await request(ctx.app).get(`/v1/churches/${id}`).set(auth(u.token));
    expect(page.body.church).toMatchObject({ followers: 1, following: true });
    await request(ctx.app).delete(`/v1/churches/${id}/follow`).set(auth(u.token));
    expect((await request(ctx.app).get(`/v1/churches/${id}`)).body.church.followers).toBe(0);

    const j = await request(ctx.app).post(`/v1/churches/${id}/join`).set(auth(u.token));
    expect(j.status).toBe(202);
    page = await request(ctx.app).get(`/v1/churches/${id}`).set(auth(u.token));
    expect(page.body.church).toMatchObject({ membership: 'pending', members: 0 });
    expect((await request(ctx.app).post(`/v1/churches/${id}/join`).set(auth(u.token))).body).toEqual({ membership: 'pending' });
    await request(ctx.app).delete(`/v1/churches/${id}/join`).set(auth(u.token));
    expect((await request(ctx.app).get(`/v1/churches/${id}`).set(auth(u.token))).body.church.membership).toBeNull();
    // a removed person cannot ask again
    await ctx.deps.db('memberships').where({ user_id: u.id }).update({ status: 'removed' });
    expect((await request(ctx.app).post(`/v1/churches/${id}/join`).set(auth(u.token))).status).toBe(403);
  });
});
