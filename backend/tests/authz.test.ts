import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { activateAdult, clearCooldowns, lastCode, makeCtx, signInMobile, type TestCtx } from './helpers.js';
import { authenticate } from '../src/auth/middleware.js';
import { requireUnitPermission } from '../src/authz/permissions.js';
import { HttpError } from '../src/lib/errors.js';

let ctx: TestCtx;
let app: express.Express;

beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await makeCtx();
  app = express();
  app.use(express.json());
  app.use(authenticate(ctx.deps));
  const unitId = (req: Request) => req.params.id;
  app.get('/units/:id/members', requireUnitPermission(ctx.deps, 'members.view', unitId), (_req, res) => res.json({ ok: true }));
  app.delete('/units/:id', requireUnitPermission(ctx.deps, 'unit.delete', unitId), (_req, res) => res.json({ ok: true }));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.code });
    res.status(500).json({ error: String(err) });
  });
});
afterAll(async () => ctx?.close());

async function unit(kind: string, name: string, parentId: string | null = null): Promise<string> {
  const [row] = await ctx.deps.db('units').insert({ kind, name, parent_id: parentId }).returning('id');
  return row.id;
}

async function giveRole(userId: string, unitId: string, roleKey: string) {
  const role = await ctx.deps.db('roles').whereNull('organization_id').andWhere({ key: roleKey }).first('id');
  const [office] = await ctx.deps.db('offices').insert({ unit_id: unitId, role_id: role.id }).returning('id');
  await ctx.deps.db('office_holders').insert({ office_id: office.id, user_id: userId });
}

describe('church-scoped access', () => {
  it('a leader of one church can never act on another church, even in the same organization', async () => {
    const agape = await unit('organization', 'Agape');
    const kunduchi = await unit('church', 'Agape Kunduchi', agape);
    const mbezi = await unit('church', 'Agape Mbezi', agape);
    const tag = await unit('organization', 'TAG');
    const tagChurch = await unit('church', 'TAG Sinza', tag);

    const secretary = await activateAdult(ctx, await signInMobile(ctx, '+255712100001'));
    await giveRole(secretary.user.id, kunduchi, 'secretary');
    const auth = { Authorization: `Bearer ${secretary.accessToken}` };

    expect((await request(app).get(`/units/${kunduchi}/members`).set(auth)).status).toBe(200);
    expect((await request(app).get(`/units/${mbezi}/members`).set(auth)).status).toBe(403);
    expect((await request(app).get(`/units/${agape}/members`).set(auth)).status).toBe(403);
    expect((await request(app).get(`/units/${tagChurch}/members`).set(auth)).status).toBe(403);
    // Unknown or malformed ids give the same answer, so nobody can probe which churches exist.
    expect((await request(app).get(`/units/00000000-0000-0000-0000-000000000000/members`).set(auth)).status).toBe(403);
    expect((await request(app).get(`/units/not-a-uuid/members`).set(auth)).status).toBe(403);
    // The secretary role does not include deleting the page.
    expect((await request(app).delete(`/units/${kunduchi}`).set(auth)).status).toBe(403);
  });

  it('a role on an organization covers the churches under it, but not other organizations', async () => {
    const agape = await unit('organization', 'Agape');
    const kunduchi = await unit('church', 'Agape Kunduchi', agape);
    const tag = await unit('organization', 'TAG');
    const supervisor = await activateAdult(ctx, await signInMobile(ctx, '+255712100002'));
    await giveRole(supervisor.user.id, agape, 'supervisor');
    const auth = { Authorization: `Bearer ${supervisor.accessToken}` };
    expect((await request(app).get(`/units/${kunduchi}/members`).set(auth)).status).toBe(200);
    expect((await request(app).get(`/units/${tag}/members`).set(auth)).status).toBe(403);
  });

  it('dangerous actions need a fresh code, even for the owner', async () => {
    const church = await unit('church', 'Independent Church');
    const owner = await activateAdult(ctx, await signInMobile(ctx, '+255712100003'));
    await giveRole(owner.user.id, church, 'owner');
    const auth = { Authorization: `Bearer ${owner.accessToken}` };
    await ctx.deps.db('sessions').update({ fresh_otp_at: new Date(Date.now() - 30 * 60_000) });
    const blocked = await request(app).delete(`/units/${church}`).set(auth);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toBe('step_up_required');

    await clearCooldowns(ctx);
    const r1 = await request(ctx.app).post('/v1/auth/step-up/request').set(auth).set('X-Device-Id', owner.deviceId);
    expect(r1.status).toBe(202);
    const r2 = await request(ctx.app)
      .post('/v1/auth/step-up/verify')
      .set(auth)
      .set('X-Device-Id', owner.deviceId)
      .send({ requestId: r1.body.requestId, code: lastCode(ctx) });
    expect(r2.status).toBe(204);
    expect((await request(app).delete(`/units/${church}`).set(auth)).status).toBe(200);
  });

  it('accounts that are not active (no profile, teen waiting for parent) cannot use church roles', async () => {
    const church = await unit('church', 'Kanisa');
    const s = await signInMobile(ctx, '+255712100004');
    await giveRole(s.user.id, church, 'secretary');
    expect((await request(app).get(`/units/${church}/members`).set('Authorization', `Bearer ${s.accessToken}`)).status).toBe(403);
  });
});
