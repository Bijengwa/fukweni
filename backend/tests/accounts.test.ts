import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { activateAdult, makeCtx, signInMobile, type TestCtx } from './helpers.js';

let ctx: TestCtx;

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await makeCtx();
});
afterAll(async () => ctx?.close());

const TEEN = '+255713000001';
const PARENT = '+255713000002';
const OTHER = '+255713000003';

function yearsAgo(n: number) {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - n);
  return d.toISOString().slice(0, 10);
}

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

/** A 15 year old who has accepted terms and privacy, now waiting for a parent. */
async function makeTeen() {
  const s = await signInMobile(ctx, TEEN);
  await request(ctx.app).patch('/v1/me/profile').set(bearer(s.accessToken)).send({ name: 'Neema', birthDate: yearsAgo(15) });
  const r = await request(ctx.app)
    .post('/v1/me/consents')
    .set(bearer(s.accessToken))
    .send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents: { terms: true, privacy: true } });
  expect(r.body.stage).toBe('waiting_parent');
  return s;
}

async function teenAsksParent(teenToken: string, phone = PARENT) {
  return request(ctx.app).post('/v1/me/guardian').set(bearer(teenToken)).send({ phone });
}

async function parentApproves(parent: { accessToken: string }, consents: Record<string, boolean> = { terms: true, privacy: true }) {
  const list = await request(ctx.app).get('/v1/guardian/requests').set(bearer(parent.accessToken));
  const id = list.body.requests[0]?.id as string;
  return {
    id,
    res: await request(ctx.app)
      .post(`/v1/guardian/requests/${id}/approve`)
      .set(bearer(parent.accessToken))
      .send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents }),
  };
}

describe('age rules', () => {
  it('refuses children under 13', async () => {
    const s = await signInMobile(ctx, TEEN);
    const r = await request(ctx.app).patch('/v1/me/profile').set(bearer(s.accessToken)).send({ name: 'Kid', birthDate: yearsAgo(12) });
    expect(r.status).toBe(422);
    expect(r.body.error).toBe('too_young');
  });

  it('a teen cannot grant sensitive consents alone, and cannot change the birth date', async () => {
    const s = await makeTeen();
    const r = await request(ctx.app)
      .post('/v1/me/consents')
      .set(bearer(s.accessToken))
      .send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents: { gps_attendance: true } });
    expect(r.status).toBe(403);
    const b = await request(ctx.app).patch('/v1/me/profile').set(bearer(s.accessToken)).send({ birthDate: yearsAgo(20) });
    expect(b.status).toBe(409);
  });
});

describe('parent approval', () => {
  it('teen asks, parent approves with consents, teen becomes active', async () => {
    const teen = await makeTeen();
    expect((await teenAsksParent(teen.accessToken)).status).toBe(202);
    const sms = ctx.sms.at(-1)!;
    expect(sms.to).toBe(PARENT);
    expect(sms.message).toContain('/parent');

    const parent = await activateAdult(ctx, await signInMobile(ctx, PARENT));
    const { res } = await parentApproves(parent, { terms: true, privacy: true, gps_attendance: true });
    expect(res.status).toBe(200);

    const stage = (await ctx.deps.db('users').where({ phone_number: TEEN }).first('account_stage')).account_stage;
    expect(stage).toBe('active');
    const children = await request(ctx.app).get('/v1/guardian/children').set(bearer(parent.accessToken));
    expect(children.body.children).toHaveLength(1);
    expect(children.body.children[0].consents).toMatchObject({ terms: true, privacy: true, gps_attendance: true });
  });

  it('marketing can never be approved for a teen', async () => {
    const teen = await makeTeen();
    await teenAsksParent(teen.accessToken);
    const parent = await activateAdult(ctx, await signInMobile(ctx, PARENT));
    const { res } = await parentApproves(parent, { terms: true, privacy: true, marketing: true });
    expect(res.status).toBe(400);
  });

  it('only the invited number can see and approve the request', async () => {
    const teen = await makeTeen();
    await teenAsksParent(teen.accessToken);
    const stranger = await activateAdult(ctx, await signInMobile(ctx, OTHER));
    const list = await request(ctx.app).get('/v1/guardian/requests').set(bearer(stranger.accessToken));
    expect(list.body.requests).toHaveLength(0);
    const linkId = (await ctx.deps.db('guardian_links').first('id')).id;
    const r = await request(ctx.app)
      .post(`/v1/guardian/requests/${linkId}/approve`)
      .set(bearer(stranger.accessToken))
      .send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents: { terms: true, privacy: true } });
    expect(r.status).toBe(404);
  });

  it('a teen cannot use their own number as the parent', async () => {
    const teen = await makeTeen();
    const r = await teenAsksParent(teen.accessToken, TEEN);
    expect(r.status).toBe(400);
  });

  it('another teen cannot approve', async () => {
    const teen = await makeTeen();
    await teenAsksParent(teen.accessToken, OTHER);
    // OTHER is 16: signs in, sets profile, but is not active, so cannot even list requests.
    const s = await signInMobile(ctx, OTHER);
    await request(ctx.app).patch('/v1/me/profile').set(bearer(s.accessToken)).send({ name: 'Teen Two', birthDate: yearsAgo(16) });
    const list = await request(ctx.app).get('/v1/guardian/requests').set(bearer(s.accessToken));
    expect(list.status).toBe(403);
  });

  it('approving needs a fresh code', async () => {
    const teen = await makeTeen();
    await teenAsksParent(teen.accessToken);
    const parent = await activateAdult(ctx, await signInMobile(ctx, PARENT));
    await ctx.deps.db('sessions').where({ user_id: (await ctx.deps.db('users').where({ phone_number: PARENT }).first('id')).id }).update({ fresh_otp_at: null });
    const { res } = await parentApproves(parent);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('step_up_required');
  });

  it('pausing a teen ends their sessions and blocks sign-in until resumed', async () => {
    const teen = await makeTeen();
    await teenAsksParent(teen.accessToken);
    const parent = await activateAdult(ctx, await signInMobile(ctx, PARENT));
    await parentApproves(parent);
    const teenId = (await ctx.deps.db('users').where({ phone_number: TEEN }).first('id')).id;

    expect((await request(ctx.app).post(`/v1/guardian/children/${teenId}/pause`).set(bearer(parent.accessToken))).status).toBe(200);
    expect((await request(ctx.app).get('/v1/me').set(bearer(teen.accessToken))).status).toBe(401);
    await expect(signInMobile(ctx, TEEN)).rejects.toThrow(/423/);

    expect((await request(ctx.app).post(`/v1/guardian/children/${teenId}/resume`).set(bearer(parent.accessToken))).status).toBe(200);
    await expect(signInMobile(ctx, TEEN)).resolves.toBeTruthy();
  });

  it('withdrawing terms puts the teen back to waiting', async () => {
    const teen = await makeTeen();
    await teenAsksParent(teen.accessToken);
    const parent = await activateAdult(ctx, await signInMobile(ctx, PARENT));
    await parentApproves(parent);
    const teenId = (await ctx.deps.db('users').where({ phone_number: TEEN }).first('id')).id;
    const r = await request(ctx.app)
      .post(`/v1/guardian/children/${teenId}/consents`)
      .set(bearer(parent.accessToken))
      .send({ policyVersion: ctx.deps.config.POLICY_VERSION, consents: { terms: false } });
    expect(r.status).toBe(200);
    expect((await ctx.deps.db('users').where({ id: teenId }).first('account_stage')).account_stage).toBe('waiting_parent');
  });
});

describe('delete account', () => {
  it('deletes, ends sessions, and signing in within 30 days cancels it', async () => {
    const s = await activateAdult(ctx, await signInMobile(ctx, OTHER));
    const r = await request(ctx.app).post('/v1/me/delete').set(bearer(s.accessToken));
    expect(r.status).toBe(202);
    expect((await request(ctx.app).get('/v1/me').set(bearer(s.accessToken))).status).toBe(401);
    const again = await signInMobile(ctx, OTHER);
    expect(again.user.stage).toBe('active');
    const u = await ctx.deps.db('users').where({ phone_number: OTHER }).first('status', 'deletion_requested_at');
    expect(u.status).toBe('active');
    expect(u.deletion_requested_at).toBeNull();
  });

  it('needs a fresh code', async () => {
    const s = await activateAdult(ctx, await signInMobile(ctx, OTHER));
    await ctx.deps.db('sessions').update({ fresh_otp_at: null });
    const r = await request(ctx.app).post('/v1/me/delete').set(bearer(s.accessToken));
    expect(r.status).toBe(403);
  });

  it('a teen cannot undo a deletion their parent asked for', async () => {
    const teen = await makeTeen();
    await teenAsksParent(teen.accessToken);
    const parent = await activateAdult(ctx, await signInMobile(ctx, PARENT));
    await parentApproves(parent);
    const teenId = (await ctx.deps.db('users').where({ phone_number: TEEN }).first('id')).id;
    expect((await request(ctx.app).delete(`/v1/guardian/children/${teenId}`).set(bearer(parent.accessToken))).status).toBe(200);
    await expect(signInMobile(ctx, TEEN)).rejects.toThrow(/403/);
  });

  it('a deleted user can be removed for good even with audit and consent history', async () => {
    const s = await activateAdult(ctx, await signInMobile(ctx, OTHER));
    await request(ctx.app).post('/v1/me/delete').set(bearer(s.accessToken));
    await ctx.deps.db('users').where({ id: s.user.id }).del();
    expect(await ctx.deps.db('users').where({ id: s.user.id }).first()).toBeUndefined();
    // History rows stay, without the link to the person.
    const audit = await ctx.deps.db('audit_log').where({ action: 'account.delete_requested' }).first('actor_user_id');
    expect(audit.actor_user_id).toBeNull();
  });
});
