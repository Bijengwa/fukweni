import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { atLeastVersion } from '../src/attendance/routes.js';
import { makeCtx, newDeviceId, lastEmailCode, type TestCtx } from './helpers.js';

let ctx: TestCtx;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await makeCtx();
});
afterAll(async () => ctx?.close());

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
// A made-up church in Dar es Salaam. 0.001 degrees is about 110 m.
const HERE = { lat: -6.67, lng: 39.21 };
const gps = (over: Record<string, unknown> = {}) => ({ method: 'gps', ...HERE, accuracy: 12, ...over });

let n = 0;
async function newUser(name: string) {
  n += 1;
  const email = `att${n}@example.com`;
  const r = await request(ctx.app).post('/v1/auth/signup').set('X-Device-Id', newDeviceId()).send({
    email, phone: `+2557130${String(10000 + n)}`, password: 'mvua inanyesha leo 7', birthDate: '1990-03-10', acceptTerms: true, policyVersion: ctx.deps.config.POLICY_VERSION,
  });
  await request(ctx.app).post('/v1/auth/verify-contact/confirm').set(auth(r.body.accessToken)).send({ requestId: r.body.verify.requestId, code: lastEmailCode(ctx) });
  const s = await request(ctx.app).post('/v1/auth/password/sign-in').set('X-Device-Id', newDeviceId()).send({ identifier: email, password: 'mvua inanyesha leo 7' });
  await ctx.deps.db('users').where({ id: r.body.user.id }).update({ name });
  return { token: s.body.accessToken as string, id: r.body.user.id as string };
}
type User = Awaited<ReturnType<typeof newUser>>;

async function church(name = 'Grace', place = true) {
  const [u] = await ctx.deps.db('units').insert({ kind: 'church', name, verification_status: 'verified' }).returning('id');
  if (place) await ctx.deps.db('church_details').insert({ unit_id: u.id, location: ctx.deps.db.raw('ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography', [HERE.lng, HERE.lat]) });
  return u.id as string;
}
const join = (u: User, unit: string) => ctx.deps.db('memberships').insert({ user_id: u.id, unit_id: unit, status: 'active' });
async function role(u: User, unit: string, key: string) {
  const r = await ctx.deps.db('roles').whereNull('organization_id').andWhere({ key }).first('id');
  const [o] = await ctx.deps.db('offices').insert({ unit_id: unit, role_id: r.id }).returning('id');
  await ctx.deps.db('office_holders').insert({ office_id: o.id, user_id: u.id });
}
const agree = (u: User, consents: Record<string, boolean>) =>
  request(ctx.app).post('/v1/me/consents').set(auth(u.token)).send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents });
const checkIn = (u: User, service: string, body: object = gps()) => request(ctx.app).post(`/v1/services/${service}/check-in`).set(auth(u.token)).send(body);
async function start(u: User, unit: string) {
  const r = await request(ctx.app).post(`/v1/churches/${unit}/services`).set(auth(u.token)).send({ name: 'Main service' });
  expect(r.status).toBe(201);
  return r.body.service.id as string;
}
async function setup() {
  const unit = await church();
  const usher = await newUser('Usher');
  const member = await newUser('Neema J');
  await role(usher, unit, 'usher');
  await join(member, unit);
  return { unit, usher, member, service: await start(usher, unit) };
}

describe('attendance', () => {
  it('compares policy versions', () => {
    expect(atLeastVersion('1.2.0', '1.2.0')).toBe(true);
    expect(atLeastVersion('1.10.0', '1.2.0')).toBe(true);
    expect(atLeastVersion('1.1.9', '1.2.0')).toBe(false);
    expect(atLeastVersion('2026-12-18', '1.2.0')).toBe(false);
  });

  it('saves nothing without a clear yes, and a yes to an older policy does not count', async () => {
    const { member, service } = await setup();
    expect((await checkIn(member, service)).body.error).toBe('consent_required');
    expect((await checkIn(member, service, { method: 'self' })).body.error).toBe('consent_required');
    await ctx.deps.db('user_consents').insert(['gps_attendance', 'religious_data'].map((consent_key) => ({ user_id: member.id, consent_key, granted: true, policy_version: '1.1.0', given_by_user_id: member.id })));
    expect((await checkIn(member, service)).body.error).toBe('consent_required');
    // agreeing to be recorded is not agreeing to GPS
    await agree(member, { religious_data: true });
    expect((await checkIn(member, service)).body.error).toBe('consent_required');
    expect(await ctx.deps.db('attendance').first()).toBeUndefined();
  });

  it('checks in at church, refuses elsewhere, weak or made-up places, and never keeps the place', async () => {
    const { member, service } = await setup();
    await agree(member, { gps_attendance: true, religious_data: true });
    expect((await checkIn(member, service, gps({ lat: HERE.lat + 0.01 }))).body.error).toBe('outside');
    // a very wide reading must not stretch the church area
    expect((await checkIn(member, service, gps({ lat: HERE.lat + 0.0012, accuracy: 149 }))).body.error).toBe('outside');
    expect((await checkIn(member, service, gps({ accuracy: 900 }))).body.error).toBe('weak_signal');
    expect((await checkIn(member, service, gps({ mocked: true }))).body.error).toBe('fake_location');
    const ok = await checkIn(member, service, gps({ lat: HERE.lat + 0.0002 }));
    expect(ok.status).toBe(201);
    expect(ok.body.attendance).toMatchObject({ method: 'gps', counted: true });
    expect((await checkIn(member, service)).status).toBe(200);
    const rows = await ctx.deps.db('attendance');
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual(['counted', 'created_at', 'id', 'method', 'percent_inside', 'person_name', 'recorded_by', 'service_id', 'user_id']);
    expect(await ctx.deps.db('service_presence').first()).toBeUndefined();
    const now = await request(ctx.app).get('/v1/attendance/now').set(auth(member.token));
    expect(now.body.churches[0]).toMatchObject({ hasPlace: true, service: { id: service }, mine: { method: 'gps', counted: true } });
    expect(JSON.stringify(now.body)).not.toMatch(/39\.21|6\.67/);
  });

  it('works without location: an usher confirms, not the person', async () => {
    const { unit, usher, member, service } = await setup();
    await agree(member, { religious_data: true });
    expect((await checkIn(member, service, { method: 'self' })).body.attendance).toMatchObject({ method: 'self', counted: false });
    const people = () => request(ctx.app).get(`/v1/churches/${unit}/services/${service}/people`).set(auth(usher.token));
    expect((await people()).body).toMatchObject({ total: 0, waiting: [{ userId: member.id, name: 'Neema J' }] });
    const confirm = (by: User, who: string) => request(ctx.app).post(`/v1/churches/${unit}/services/${service}/people/${who}/confirm`).set(auth(by.token)).send({});
    expect((await confirm(member, member.id)).status).toBe(403);
    expect((await confirm(usher, member.id)).status).toBe(200);
    expect((await confirm(usher, member.id)).status).toBe(404);
    // the usher cannot confirm themselves
    await join(usher, unit);
    await agree(usher, { religious_data: true });
    await checkIn(usher, service, { method: 'self' });
    expect((await confirm(usher, usher.id)).body.error).toBe('not_yourself');
    expect((await people()).body).toMatchObject({ total: 1, people: [], hidden: 1 });
  });

  it('shows leaders a name only after the person agrees, and hides it again when they change their mind', async () => {
    const { unit, usher, member, service } = await setup();
    const secretary = await newUser('Katibu');
    await role(secretary, unit, 'secretary');
    await agree(member, { gps_attendance: true, religious_data: true });
    await checkIn(member, service);
    const people = (u: User) => request(ctx.app).get(`/v1/churches/${unit}/services/${service}/people`).set(auth(u.token));
    expect((await people(secretary)).body).toMatchObject({ total: 1, people: [], hidden: 1 });
    await agree(member, { share_attendance_with_leaders: true });
    expect((await people(secretary)).body.people).toMatchObject([{ name: 'Neema J', method: 'gps' }]);
    await agree(member, { share_attendance_with_leaders: false });
    expect((await people(usher)).body).toMatchObject({ people: [], hidden: 1 });
    expect((await people(member)).status).toBe(403);
    // someone waiting is shown only to a person who can confirm them
    const other = await newUser('Daudi');
    await join(other, unit);
    await agree(other, { religious_data: true });
    await checkIn(other, service, { method: 'self' });
    expect((await people(secretary)).body.waiting).toEqual([]);
    expect((await people(usher)).body.waiting).toHaveLength(1);
  });

  it('keeps churches apart', async () => {
    const { unit, usher, service } = await setup();
    const other = await church('Other');
    const outsider = await newUser('Outsider');
    await join(outsider, other);
    await agree(outsider, { gps_attendance: true, religious_data: true });
    expect((await checkIn(outsider, service)).status).toBe(404);
    expect((await checkIn(outsider, '00000000-0000-4000-8000-000000000000')).status).toBe(404);
    const post = (path: string, body: object = {}) => request(ctx.app).post(path).set(auth(usher.token)).send(body);
    expect((await post(`/v1/churches/${other}/services`, { name: 'Not mine' })).status).toBe(403);
    expect((await request(ctx.app).get(`/v1/churches/${other}/services`).set(auth(usher.token))).status).toBe(403);
    await role(usher, other, 'usher');
    // an usher of both still cannot reach a service through the wrong church
    expect((await post(`/v1/churches/${other}/services/${service}/end`)).status).toBe(409);
    expect((await request(ctx.app).get(`/v1/churches/${other}/services/${service}/people`).set(auth(usher.token))).status).toBe(404);
    expect((await post(`/v1/churches/${unit}/services`, { name: 'Second' })).body.error).toBe('already_running');
  });

  it('stops when the service ends or was forgotten', async () => {
    const { unit, usher, member, service } = await setup();
    await agree(member, { gps_attendance: true, religious_data: true });
    await ctx.deps.db('services').where({ id: service }).update({ started_at: new Date(Date.now() - 13 * 3600_000) });
    expect((await checkIn(member, service)).body.error).toBe('service_ended');
    const next = await start(usher, unit);
    expect((await request(ctx.app).post(`/v1/churches/${unit}/services/${next}/end`).set(auth(usher.token)).send({})).status).toBe(200);
    expect((await checkIn(member, next)).body.error).toBe('service_ended');
    expect((await request(ctx.app).get(`/v1/churches/${unit}/services`).set(auth(usher.token))).body).toMatchObject({ open: null, canRun: true, canConfirm: true });
  });

  it('lets a person see and delete only their own records', async () => {
    const { member, usher, service } = await setup();
    await agree(member, { gps_attendance: true, religious_data: true });
    await checkIn(member, service);
    const list = await request(ctx.app).get('/v1/attendance/mine').set(auth(member.token));
    expect(list.body.items).toMatchObject([{ church: 'Grace', service: 'Main service', method: 'gps' }]);
    const id = list.body.items[0].id;
    expect((await request(ctx.app).delete(`/v1/attendance/mine/${id}`).set(auth(usher.token))).status).toBe(404);
    expect((await request(ctx.app).delete(`/v1/attendance/mine/${id}`).set(auth(member.token))).status).toBe(204);
    await checkIn(member, service);
    expect((await request(ctx.app).delete('/v1/attendance/mine').set(auth(member.token))).body.deleted).toBe(1);
  });

  it('under 18: only the approved parent can say yes', async () => {
    const { member: teen, usher: parent, service } = await setup();
    const birth = new Date(Date.now() - 15.5 * 365.25 * 86400_000).toISOString().slice(0, 10);
    await agree(teen, { gps_attendance: true, religious_data: true }); // said yes as if an adult
    await ctx.deps.db('users').where({ id: teen.id }).update({ birth_date: birth });
    expect((await checkIn(teen, service)).body.error).toBe('parent_required');
    expect((await agree(teen, { gps_attendance: true })).status).toBe(403);
    const yes = () => ctx.deps.db('user_consents').insert(['gps_attendance', 'religious_data'].map((consent_key) => ({ user_id: teen.id, consent_key, granted: true, policy_version: ctx.deps.config.POLICY_VERSION, given_by_user_id: parent.id })));
    await yes();
    expect((await checkIn(teen, service)).body.error).toBe('parent_required'); // not an approved parent
    await ctx.deps.db('guardian_links').insert({ teen_user_id: teen.id, guardian_user_id: parent.id, guardian_phone_hash: Buffer.alloc(32), status: 'approved', approved_at: new Date() });
    expect((await checkIn(teen, service)).status).toBe(201);
    // the teen may turn it off alone
    expect((await agree(teen, { gps_attendance: false })).status).toBe(200);
    await request(ctx.app).delete('/v1/attendance/mine').set(auth(teen.token));
    expect((await checkIn(teen, service)).body.error).toBe('parent_required');
  });

  it('an usher sets the church place once with a good signal', async () => {
    const unit = await church('No place', false);
    const usher = await newUser('Usher');
    const member = await newUser('Member');
    await role(usher, unit, 'usher');
    await join(member, unit);
    await agree(member, { gps_attendance: true, religious_data: true });
    const service = await start(usher, unit);
    expect((await checkIn(member, service)).body.error).toBe('no_place');
    const put = (u: User, accuracy: number) => request(ctx.app).put(`/v1/churches/${unit}/place`).set(auth(u.token)).send({ ...HERE, accuracy });
    expect((await put(member, 10)).status).toBe(403);
    expect((await put(usher, 80)).body.error).toBe('weak_signal');
    expect((await put(usher, 10)).status).toBe(200);
    expect((await checkIn(member, service)).status).toBe(201);
  });
});
