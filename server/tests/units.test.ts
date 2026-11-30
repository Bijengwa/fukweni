import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { api, db, login, makePlatformAdmin, resetDb } from './helpers.js';

beforeEach(resetDb);
afterAll(() => db.destroy());

const STAFF = '+255700000001'; // Fukweni team
const BISHOP = '+255700000002';
const PASTOR = '+255700000003';
const PASTOR2 = '+255700000004';
const MEMBER = '+255700000005';

type Session = Awaited<ReturnType<typeof login>>;

async function invite(by: Session, unitId: string, phone: string, role: string) {
  return api().post(`/units/${unitId}/invites`).set(by.auth).send({ phone, role });
}

async function accept(s: Session) {
  const list = await api().get('/me/invites').set(s.auth);
  const inv = list.body.invites[0];
  const r = await api().post(`/invites/${inv.id}/accept`).set(s.auth);
  expect(r.status).toBe(200);
  return r.body;
}

/** TAG (org) -> Dar region (level) -> TAG Mtongani (church), with a bishop and a pastor. */
async function setupTree() {
  const staff = await makePlatformAdmin(STAFF);
  const org = (await api().post('/units').set(staff.auth).send({ kind: 'organization', name: 'TAG' })).body.unit;
  expect(org.status).toBe('verified');

  expect((await invite(staff, org.id, BISHOP, 'org_admin')).status).toBe(201);
  const bishop = await login(BISHOP);
  await accept(bishop);

  const region = await api().post('/units').set(bishop.auth).send({ kind: 'level', name: 'Dar es Salaam', parentId: org.id, levelName: 'Region' });
  expect(region.status).toBe(201);
  const church = await api().post('/units').set(bishop.auth).send({ kind: 'church', name: 'TAG Mtongani', parentId: region.body.unit.id });
  expect(church.status).toBe(201);
  expect(church.body.unit.status).toBe('verified');

  expect((await invite(bishop, church.body.unit.id, PASTOR, 'church_admin')).status).toBe(201);
  const pastor = await login(PASTOR);
  await accept(pastor);

  return { staff, bishop, pastor, org, region: region.body.unit, church: church.body.unit };
}

describe('pilot registration (invite-only)', () => {
  it('ordinary users cannot create organizations or independent churches', async () => {
    const s = await login(MEMBER);
    const a = await api().post('/units').set(s.auth).send({ kind: 'organization', name: 'Fake Church Intl' });
    expect(a.status).toBe(403);
    expect(a.body.error).toBe('invite_only');
    const b = await api().post('/units').set(s.auth).send({ kind: 'church', name: 'Fake Church' });
    expect(b.status).toBe(403);
  });

  it('platform admins can add an independent church', async () => {
    const staff = await makePlatformAdmin(STAFF);
    const r = await api().post('/units').set(staff.auth).send({ kind: 'church', name: 'AGAPE Kunduchi' });
    expect(r.status).toBe(201);
    expect(r.body.unit).toMatchObject({ kind: 'church', status: 'verified', parentId: null });
  });

  it('a church admin cannot add units under someone else', async () => {
    const t = await setupTree();
    const r = await api().post('/units').set(t.pastor.auth).send({ kind: 'church', name: 'Branch', parentId: t.region.id });
    expect(r.status).toBe(403);
  });
});

describe('roles and the profile switcher', () => {
  it('shows each church or organization a person can act for', async () => {
    const t = await setupTree();
    const me = await api().get('/me').set(t.pastor.auth);
    expect(me.body.profiles).toEqual([
      { id: t.church.id, kind: 'church', name: 'TAG Mtongani', status: 'verified', roles: ['church_admin'] },
    ]);
  });

  it('roles flow down: an org admin manages churches below', async () => {
    const t = await setupTree();
    const r = await api().get(`/units/${t.church.id}`).set(t.bishop.auth);
    expect(r.body.canManage).toBe(true);
    const member = await login(MEMBER);
    const r2 = await api().get(`/units/${t.church.id}`).set(member.auth);
    expect(r2.body.canManage).toBe(false);
    expect((await api().get(`/units/${t.church.id}/roles`).set(member.auth)).status).toBe(403);
  });

  it('rejects roles that do not fit the unit', async () => {
    const t = await setupTree();
    const r = await invite(t.bishop, t.church.id, MEMBER, 'org_admin');
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('invalid_role');
  });

  it('a church admin can give church roles but not org roles', async () => {
    const t = await setupTree();
    expect((await invite(t.pastor, t.church.id, MEMBER, 'usher')).status).toBe(201);
    expect((await invite(t.pastor, t.org.id, MEMBER, 'org_admin')).status).toBe(403);
  });
});

describe('two-admin rule', () => {
  it('blocks removing the last admin, even yourself', async () => {
    const t = await setupTree();
    const roles = (await api().get(`/units/${t.church.id}/roles`).set(t.pastor.auth)).body.roles;
    const mine = roles.find((r: { role: string }) => r.role === 'church_admin');

    const leave = await api().delete(`/units/${t.church.id}/roles/${mine.id}`).set(t.pastor.auth);
    expect(leave.status).toBe(409);
    expect(leave.body.error).toBe('last_admin');

    const byBishop = await api().delete(`/units/${t.church.id}/roles/${mine.id}`).set(t.bishop.auth);
    expect(byBishop.status).toBe(409);
  });

  it('allows it once there is a second admin', async () => {
    const t = await setupTree();
    await invite(t.pastor, t.church.id, PASTOR2, 'church_admin');
    const p2 = await login(PASTOR2);
    await accept(p2);

    const roles = (await api().get(`/units/${t.church.id}/roles`).set(t.pastor.auth)).body.roles;
    const first = roles.find((r: { user: { id: string } }) => r.user.id === t.pastor.user.id);
    expect((await api().delete(`/units/${t.church.id}/roles/${first.id}`).set(t.pastor.auth)).status).toBe(204);

    const left = (await api().get(`/units/${t.church.id}/roles`).set(p2.auth)).body.roles;
    expect(left).toHaveLength(1);
    expect(await db('audit_log').where({ action: 'role.leave' }).first()).toBeTruthy();
  });

  it('also protects the last org admin', async () => {
    const t = await setupTree();
    const roles = (await api().get(`/units/${t.org.id}/roles`).set(t.bishop.auth)).body.roles;
    const r = await api().delete(`/units/${t.org.id}/roles/${roles[0].id}`).set(t.staff.auth);
    expect(r.status).toBe(409);
  });
});

describe('invites', () => {
  it('waits for people who have no account yet', async () => {
    const t = await setupTree();
    await invite(t.pastor, t.church.id, MEMBER, 'editor');
    const member = await login(MEMBER); // signs up after the invite
    const me = await api().get('/me').set(member.auth);
    expect(me.body.pendingInvites).toBe(1);
    await accept(member);
    expect((await api().get('/me').set(member.auth)).body.profiles[0].roles).toEqual(['editor']);
  });

  it('only the invited number can accept', async () => {
    const t = await setupTree();
    const inv = (await invite(t.pastor, t.church.id, MEMBER, 'usher')).body.invite;
    const other = await login(PASTOR2);
    expect((await api().post(`/invites/${inv.id}/accept`).set(other.auth)).status).toBe(404);
  });

  it('expires after 14 days', async () => {
    const t = await setupTree();
    const inv = (await invite(t.pastor, t.church.id, MEMBER, 'usher')).body.invite;
    const days = (new Date(inv.expiresAt).getTime() - Date.now()) / 86400_000;
    expect(Math.round(days)).toBe(14);

    await db('invites').where({ id: inv.id }).update({ expires_at: db.raw("now() - interval '1 minute'") });
    const member = await login(MEMBER);
    expect((await api().get('/me/invites').set(member.auth)).body.invites).toHaveLength(0);
    const r = await api().post(`/invites/${inv.id}/accept`).set(member.auth);
    expect(r.status).toBe(410);
    expect(r.body.error).toBe('invite_expired');
  });

  it('can be cancelled by an admin', async () => {
    const t = await setupTree();
    const inv = (await invite(t.pastor, t.church.id, MEMBER, 'usher')).body.invite;
    expect((await api().delete(`/invites/${inv.id}`).set(t.bishop.auth)).status).toBe(204);
    const member = await login(MEMBER);
    const r = await api().post(`/invites/${inv.id}/accept`).set(member.auth);
    expect(r.body.error).toBe('invite_cancelled');
  });

  it('strangers cannot cancel', async () => {
    const t = await setupTree();
    const inv = (await invite(t.pastor, t.church.id, MEMBER, 'usher')).body.invite;
    const other = await login(PASTOR2);
    expect((await api().delete(`/invites/${inv.id}`).set(other.auth)).status).toBe(403);
  });

  it('sending again replaces the old invite', async () => {
    const t = await setupTree();
    const first = (await invite(t.pastor, t.church.id, MEMBER, 'usher')).body.invite;
    await invite(t.pastor, t.church.id, MEMBER, 'usher');
    const member = await login(MEMBER);
    expect((await api().get('/me/invites').set(member.auth)).body.invites).toHaveLength(1);
    expect((await api().post(`/invites/${first.id}/accept`).set(member.auth)).body.error).toBe('invite_cancelled');
  });

  it('every step is in the audit log with the church it was done for', async () => {
    const t = await setupTree();
    const rows = await db('audit_log').where({ as_unit_id: t.church.id }).orderBy('id').pluck('action');
    expect(rows).toEqual(['invite.create', 'invite.accept']);
  });
});

describe('verification', () => {
  it('org leaders verify their own churches; others cannot', async () => {
    const t = await setupTree();
    const member = await login(MEMBER);
    expect((await api().post(`/units/${t.church.id}/verification`).set(member.auth).send({ status: 'rejected' })).status).toBe(403);
    expect((await api().post(`/units/${t.church.id}/verification`).set(t.pastor.auth).send({ status: 'verified' })).status).toBe(403);
    const r = await api().post(`/units/${t.church.id}/verification`).set(t.bishop.auth).send({ status: 'verified' });
    expect(r.status).toBe(200);
  });
});
