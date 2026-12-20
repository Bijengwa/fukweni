import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { URI } from 'otpauth';
import { ADMIN_ORIGIN, clearCooldowns, lastCode, makeCtx, newDeviceId, type TestCtx } from './helpers.js';
import { SoftAuthenticator } from './softAuthenticator.js';
import { createStaffInvite } from '../src/admin/routes.js';
import type { StaffRole } from '../src/admin/roles.js';

let ctx: TestCtx;

async function freshCtx(overrides: Record<string, string> = {}) {
  if (ctx) await ctx.close();
  ctx = await makeCtx(overrides);
}
beforeEach(async () => freshCtx());
afterAll(async () => ctx?.close());

const OWNER = '+255714000001';
const ADMIN = '+255714000002';
const VERIFIER = '+255714000003';

const newKey = () => new SoftAuthenticator('admin.fukweni.com', ADMIN_ORIGIN);

function adminCookie(res: request.Response): string {
  const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const c = raw.find((x) => x.startsWith('__Host-fukweni_admin='));
  if (!c) throw new Error(`no admin cookie (status ${res.status} ${JSON.stringify(res.body)})`);
  expect(c).toMatch(/HttpOnly/);
  expect(c).toMatch(/Secure/);
  expect(c).toMatch(/SameSite=Strict/);
  return c.split(';')[0]!;
}

/** Calls the admin API like the admin web app: with the cookie and our own Origin. */
function api(cookie: string) {
  const wrap = (t: request.Test) => t.set('Cookie', cookie).set('Origin', ADMIN_ORIGIN);
  return {
    get: (p: string) => wrap(request(ctx.app).get(`/v1/admin${p}`)),
    post: (p: string, body: object = {}) => wrap(request(ctx.app).post(`/v1/admin${p}`)).send(body),
    patch: (p: string, body: object = {}) => wrap(request(ctx.app).patch(`/v1/admin${p}`)).send(body),
    del: (p: string) => wrap(request(ctx.app).delete(`/v1/admin${p}`)),
  };
}

/** Full invite acceptance: code to the phone, then a new passkey. */
async function acceptInvite(link: string, key: SoftAuthenticator) {
  const token = link.split('#')[1]!;
  const deviceId = newDeviceId();
  const r1 = await request(ctx.app).post('/v1/admin/invites/otp/request').set('X-Device-Id', deviceId).send({ token });
  expect(r1.status).toBe(202);
  const r2 = await request(ctx.app)
    .post('/v1/admin/invites/otp/verify')
    .set('X-Device-Id', deviceId)
    .send({ token, requestId: r1.body.requestId, code: lastCode(ctx) });
  expect(r2.status).toBe(200);
  const r3 = await request(ctx.app)
    .post('/v1/admin/invites/passkey')
    .send({ token, challengeId: r2.body.challengeId, response: key.register(r2.body.options), name: 'Laptop' });
  expect(r3.status).toBe(200);
  return { cookie: adminCookie(r3), totpUri: r3.body.totpUri as string, recoveryCodes: r3.body.recoveryCodes as string[] };
}

async function makeStaff(phone: string, role: StaffRole) {
  const key = newKey();
  const { link } = await createStaffInvite(ctx.deps, { phone, role, invitedBy: null, delayHours: 0 });
  return { key, ...(await acceptInvite(link, key)) };
}

async function passkeySignIn(key: SoftAuthenticator, opts: { userVerified?: boolean; origin?: string } = {}) {
  const o = await request(ctx.app).post('/v1/admin/auth/passkey/options');
  return request(ctx.app)
    .post('/v1/admin/auth/passkey/verify')
    .send({ challengeId: o.body.challengeId, response: key.authenticate(o.body.options, opts) });
}

async function stepUp(cookie: string, key: SoftAuthenticator) {
  const o = await api(cookie).post('/auth/step-up/options');
  const r = await api(cookie).post('/auth/step-up/verify', { challengeId: o.body.challengeId, response: key.authenticate(o.body.options) });
  expect(r.status).toBe(204);
}

describe('staff invite and passkey sign-in', () => {
  it('first owner accepts the invite and gets a passkey, an app code and 10 recovery codes', async () => {
    const owner = await makeStaff(OWNER, 'owner');
    expect(owner.totpUri).toMatch(/^otpauth:\/\/totp\//);
    expect(owner.recoveryCodes).toHaveLength(10);
    const me = await api(owner.cookie).get('/me');
    expect(me.status).toBe(200);
    expect(me.body.role).toBe('owner');
    expect(me.body.passkeys).toHaveLength(1);
    expect(me.body.user.phone).not.toContain('714000001');
  });

  it('signs in with the passkey; refuses no user check, a wrong website and a reused challenge', async () => {
    const owner = await makeStaff(OWNER, 'owner');
    const ok = await passkeySignIn(owner.key);
    expect(ok.status).toBe(200);
    adminCookie(ok);
    expect((await passkeySignIn(owner.key, { userVerified: false })).status).toBe(400);
    expect((await passkeySignIn(owner.key, { origin: 'https://evil.example' })).status).toBe(400);

    const o = await request(ctx.app).post('/v1/admin/auth/passkey/options');
    const answer = owner.key.authenticate(o.body.options);
    expect((await request(ctx.app).post('/v1/admin/auth/passkey/verify').send({ challengeId: o.body.challengeId, response: answer })).status).toBe(200);
    expect((await request(ctx.app).post('/v1/admin/auth/passkey/verify').send({ challengeId: o.body.challengeId, response: answer })).status).toBe(400);
  });

  it('an invite link works once', async () => {
    const key = newKey();
    const { link } = await createStaffInvite(ctx.deps, { phone: OWNER, role: 'owner', invitedBy: null, delayHours: 0 });
    await acceptInvite(link, key);
    const r = await request(ctx.app).post('/v1/admin/invites/lookup').send({ token: link.split('#')[1] });
    expect(r.status).toBe(404);
  });

  it('a new invite waits for the safety period, and owners get an SMS', async () => {
    await freshCtx({ STAFF_INVITE_DELAY_HOURS: '24' });
    const owner = await makeStaff(OWNER, 'owner');
    const r = await api(owner.cookie).post('/staff/invites', { phone: ADMIN, role: 'admin' });
    expect(r.status).toBe(201);
    expect(ctx.sms.at(-1)?.to).toBe(OWNER);
    expect(ctx.sms.at(-1)?.message).toMatch(/invite/);
    const token = (r.body.link as string).split('#')[1];
    const early = await request(ctx.app).post('/v1/admin/invites/otp/request').set('X-Device-Id', newDeviceId()).send({ token });
    expect(early.status).toBe(425);
  });

  it('nobody can be invited as owner through the API', async () => {
    const owner = await makeStaff(OWNER, 'owner');
    const r = await api(owner.cookie).post('/staff/invites', { phone: ADMIN, role: 'owner' });
    expect(r.status).toBe(400);
  });
});

describe('roles and protections', () => {
  it('each role only sees what it needs', async () => {
    await makeStaff(OWNER, 'owner');
    const verifier = await makeStaff(VERIFIER, 'verifier');
    expect((await api(verifier.cookie).get('/staff')).status).toBe(403);
    expect((await api(verifier.cookie).get('/audit')).status).toBe(403);
    expect((await api(verifier.cookie).get(`/users?phone=${encodeURIComponent(OWNER)}`)).status).toBe(403);
    const admin = await makeStaff(ADMIN, 'admin');
    expect((await api(admin.cookie).get('/audit')).status).toBe(200);
    expect((await api(admin.cookie).post('/staff/invites', { phone: '+255714000009', role: 'support' })).status).toBe(403);
  });

  it('dangerous actions need a passkey touch in the last 5 minutes', async () => {
    const owner = await makeStaff(OWNER, 'owner');
    await ctx.deps.db('sessions').where({ client: 'admin' }).update({ fresh_otp_at: null });
    const r = await api(owner.cookie).post('/staff/invites', { phone: ADMIN, role: 'admin' });
    expect(r.status).toBe(403);
    expect(r.body.error).toBe('step_up_required');
    await stepUp(owner.cookie, owner.key);
    expect((await api(owner.cookie).post('/staff/invites', { phone: ADMIN, role: 'admin' })).status).toBe(201);
  });

  it('suspending a staff member ends their admin session at once', async () => {
    const owner = await makeStaff(OWNER, 'owner');
    const admin = await makeStaff(ADMIN, 'admin');
    const adminId = (await ctx.deps.db('users').where({ phone_number: ADMIN }).first('id')).id;
    expect((await api(owner.cookie).patch(`/staff/${adminId}`, { status: 'suspended' })).status).toBe(200);
    expect((await api(admin.cookie).get('/me')).status).toBe(401);
    expect((await passkeySignIn(admin.key)).status).toBe(403);
  });

  it('refuses requests from another website (CSRF)', async () => {
    const owner = await makeStaff(OWNER, 'owner');
    const r = await request(ctx.app)
      .post('/v1/admin/staff/invites')
      .set('Cookie', owner.cookie)
      .set('Origin', 'https://evil.example')
      .send({ phone: ADMIN, role: 'admin' });
    expect(r.status).toBe(403);
  });

  it('the last passkey cannot be removed', async () => {
    const owner = await makeStaff(OWNER, 'owner');
    const id = owner.key.credentialId.toString('base64url');
    expect((await api(owner.cookie).del(`/me/passkeys/${id}`)).status).toBe(409);
  });

  it('writes every admin action to the audit log', async () => {
    const owner = await makeStaff(OWNER, 'owner');
    await api(owner.cookie).post('/staff/invites', { phone: ADMIN, role: 'support' });
    const log = await api(owner.cookie).get('/audit');
    const actions = (log.body.entries as { action: string }[]).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['staff.invite_accepted', 'admin.sign_in', 'staff.invite']));
  });
});

describe('backup sign-in', () => {
  it('app code works once; owners are told', async () => {
    const owner = await makeStaff(OWNER, 'owner');
    const code = (URI.parse(owner.totpUri) as unknown as { generate(): string }).generate();
    const r = await request(ctx.app).post('/v1/admin/auth/backup').send({ phone: OWNER, code });
    expect(r.status).toBe(200);
    adminCookie(r);
    expect(ctx.sms.at(-1)?.message).toMatch(/BACKUP/);
    expect((await request(ctx.app).post('/v1/admin/auth/backup').send({ phone: OWNER, code })).status).toBe(401);
  });

  it('a recovery code works once', async () => {
    const owner = await makeStaff(OWNER, 'owner');
    const recoveryCode = owner.recoveryCodes[0];
    expect((await request(ctx.app).post('/v1/admin/auth/backup').send({ phone: OWNER, recoveryCode })).status).toBe(200);
    expect((await request(ctx.app).post('/v1/admin/auth/backup').send({ phone: OWNER, recoveryCode })).status).toBe(401);
  });

  it('wrong codes are limited and owners are warned', async () => {
    await makeStaff(OWNER, 'owner');
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      statuses.push((await request(ctx.app).post('/v1/admin/auth/backup').send({ phone: OWNER, code: '000000' })).status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(statuses[5]).toBe(429);
    expect(ctx.sms.some((m) => /wrong backup codes/.test(m.message))).toBe(true);
  });

  it('a backup session cannot do dangerous things, but can add a new passkey after a code to the phone', async () => {
    const owner = await makeStaff(OWNER, 'owner');
    const r = await request(ctx.app).post('/v1/admin/auth/backup').send({ phone: OWNER, recoveryCode: owner.recoveryCodes[1] });
    const cookie = adminCookie(r);
    expect((await api(cookie).post('/staff/invites', { phone: ADMIN, role: 'admin' })).status).toBe(403);
    expect((await api(cookie).post('/me/passkeys/options')).status).toBe(403);

    await clearCooldowns(ctx); // the invite code was just sent to this phone
    const deviceId = newDeviceId();
    const q = await api(cookie).post('/me/passkeys/recover/request').set('X-Device-Id', deviceId);
    expect(q.status).toBe(202);
    const v = await api(cookie).post('/me/passkeys/recover/verify', { requestId: q.body.requestId, code: lastCode(ctx) }).set('X-Device-Id', deviceId);
    expect(v.status).toBe(204);

    const phone2 = newKey();
    const o = await api(cookie).post('/me/passkeys/options');
    expect(o.status).toBe(200);
    const add = await api(cookie).post('/me/passkeys', { challengeId: o.body.challengeId, response: phone2.register(o.body.options), name: 'New phone' });
    expect(add.status).toBe(201);
    // Only one passkey per recovery, and still no dangerous actions.
    expect((await api(cookie).post('/me/passkeys/options')).status).toBe(403);
    expect((await api(cookie).post('/staff/invites', { phone: ADMIN, role: 'admin' })).status).toBe(403);
    expect((await passkeySignIn(phone2)).status).toBe(200);
  });
});
