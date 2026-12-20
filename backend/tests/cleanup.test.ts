import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { makeCtx, type TestCtx } from './helpers.js';
import { runCleanup } from '../src/jobs/cleanup.js';

let ctx: TestCtx;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await makeCtx();
});
afterAll(async () => ctx?.close());

const ago = (days: number) => new Date(Date.now() - days * 86400_000);

describe('daily clean-up', () => {
  it('removes old deleted and unfinished accounts, keeps the rest and staff', async () => {
    const db = ctx.deps.db;
    const [oldDeleted] = await db('users').insert({ phone_number: '+255715000001', status: 'deleted', deletion_requested_at: ago(31), account_stage: 'active' }).returning('id');
    const [newDeleted] = await db('users').insert({ phone_number: '+255715000002', status: 'deleted', deletion_requested_at: ago(5), account_stage: 'active' }).returning('id');
    const [oldUnfinished] = await db('users').insert({ phone_number: '+255715000003', account_stage: 'needs_profile', created_at: ago(40) }).returning('id');
    const [oldTeen] = await db('users').insert({ phone_number: '+255715000004', account_stage: 'waiting_parent', created_at: ago(40) }).returning('id');
    const [active] = await db('users').insert({ phone_number: '+255715000005', account_stage: 'active', created_at: ago(400) }).returning('id');
    const [invitedStaff] = await db('users').insert({ phone_number: '+255715000006', account_stage: 'needs_profile', created_at: ago(40) }).returning('id');
    await db('staff_members').insert({ user_id: invitedStaff.id, role: 'support', status: 'invited' });
    await db('login_events').insert([{ kind: 'sign_in', created_at: ago(400) }, { kind: 'sign_in', created_at: ago(10) }]);

    const r = await runCleanup(db);
    expect(r).toMatchObject({ deletedAccounts: 1, unfinishedAccounts: 2, failedDeletes: 0, loginEvents: 1 });
    const left = await db('users').pluck('id');
    expect(left).toEqual(expect.arrayContaining([newDeleted.id, active.id, invitedStaff.id]));
    expect(left).not.toContain(oldDeleted.id);
    expect(left).not.toContain(oldUnfinished.id);
    expect(left).not.toContain(oldTeen.id);
  });
});
