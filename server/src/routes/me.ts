import { Router } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';

import { audit } from '../lib/audit.js';
import { ApiError } from '../lib/errors.js';
import type { SmsSender } from '../lib/sms.js';
import { authOf, requireAuth } from '../middleware/auth.js';
import { checkOtp, consumeOtp, requestOtp } from '../services/otp.js';
import { deviceIdField, phoneField } from './auth.js';

type UserRow = { id: string; phone: string | null; name: string | null; language: string; is_platform_admin: boolean; created_at: Date };

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    phone: u.phone,
    name: u.name,
    language: u.language,
    isPlatformAdmin: u.is_platform_admin,
    createdAt: u.created_at,
  };
}

/** Churches and organizations this user can act for, for the profile switcher. */
export async function profilesFor(db: Knex, userId: string) {
  const rows = await db('roles as r')
    .join('units as u', 'u.id', 'r.unit_id')
    .where('r.user_id', userId)
    .whereNull('r.revoked_at')
    .orderBy('u.name')
    .select('u.id', 'u.kind', 'u.name', 'u.status', 'r.role');
  const byUnit = new Map<string, { id: string; kind: string; name: string; status: string; roles: string[] }>();
  for (const r of rows) {
    const e = byUnit.get(r.id) ?? { id: r.id, kind: r.kind, name: r.name, status: r.status, roles: [] as string[] };
    e.roles.push(r.role);
    byUnit.set(r.id, e);
  }
  return [...byUnit.values()];
}

export function meRouter(db: Knex, sms: SmsSender) {
  const r = Router();
  r.use(requireAuth(db));

  r.get('/', async (req, res) => {
    const { userId } = authOf(req);
    const user = await db('users').where({ id: userId }).first();
    const invites = await db('invites')
      .where({ phone: user.phone })
      .whereNull('cancelled_at')
      .whereNull('accepted_at')
      .where('expires_at', '>', db.fn.now())
      .count<{ count: string }>({ count: '*' })
      .first();
    res.json({ user: publicUser(user), profiles: await profilesFor(db, userId), pendingInvites: Number(invites?.count ?? 0) });
  });

  r.patch('/', async (req, res) => {
    const { userId } = authOf(req);
    const body = z
      .object({ name: z.string().trim().min(2).max(120).optional(), language: z.enum(['sw', 'en']).optional() })
      .strict()
      .parse(req.body);
    if (Object.keys(body).length === 0) throw new ApiError(400, 'invalid_input', 'Nothing to change.');
    const [user] = await db('users')
      .where({ id: userId })
      .update({ ...body, updated_at: db.fn.now() })
      .returning('*');
    await audit(db, { actorUserId: userId, action: 'user.update', targetType: 'user', targetId: userId, details: { fields: Object.keys(body) }, ip: req.ip });
    res.json({ user: publicUser(user) });
  });

  /** Devices where this account is logged in. */
  r.get('/sessions', async (req, res) => {
    const { userId, sessionId } = authOf(req);
    const rows = await db('sessions')
      .where({ user_id: userId })
      .whereNull('revoked_at')
      .where('expires_at', '>', db.fn.now())
      .orderBy('last_seen_at', 'desc')
      .select('id', 'device_name', 'created_at', 'last_seen_at');
    res.json({
      sessions: rows.map((s) => ({ id: s.id, deviceName: s.device_name, createdAt: s.created_at, lastSeenAt: s.last_seen_at, current: s.id === sessionId })),
    });
  });

  r.delete('/sessions/:id', async (req, res) => {
    const { userId } = authOf(req);
    const n = await db('sessions')
      .where({ id: req.params.id, user_id: userId })
      .whereNull('revoked_at')
      .update({ revoked_at: db.fn.now(), revoked_reason: 'logged_out_by_user' });
    if (!n) throw new ApiError(404, 'not_found', 'Device not found.');
    await audit(db, { actorUserId: userId, action: 'auth.session_revoked', targetType: 'session', targetId: req.params.id, ip: req.ip });
    res.status(204).end();
  });

  /** Change phone number, step 1: codes go to BOTH the old and the new number. */
  r.post('/phone/request', async (req, res) => {
    const { userId } = authOf(req);
    const body = z.object({ newPhone: phoneField, deviceId: deviceIdField }).parse(req.body);
    const user = await db('users').where({ id: userId }).first();
    if (!user.phone) throw new ApiError(400, 'no_phone', 'This account has no phone number.');
    if (body.newPhone === user.phone) throw new ApiError(400, 'same_phone', 'That is already your number.');
    const taken = await db('users').where({ phone: body.newPhone }).first('id');
    if (taken) throw new ApiError(409, 'phone_in_use', 'That number already has a Fukweni account.');

    await requestOtp(db, sms, { phone: user.phone, deviceId: body.deviceId, ip: req.ip ?? null, purpose: 'phone_change' });
    const out = await requestOtp(db, sms, { phone: body.newPhone, deviceId: body.deviceId, ip: req.ip ?? null, purpose: 'phone_change' });
    res.status(202).json(out);
  });

  /** Change phone number, step 2: both codes must be right. Other devices are logged out. */
  r.post('/phone/confirm', async (req, res) => {
    const { userId, sessionId } = authOf(req);
    const body = z
      .object({ newPhone: phoneField, oldCode: z.string().regex(/^\d{4,8}$/), newCode: z.string().regex(/^\d{4,8}$/) })
      .parse(req.body);
    const user = await db('users').where({ id: userId }).first();
    if (!user.phone) throw new ApiError(400, 'no_phone', 'This account has no phone number.');

    // Check both before using either, so one typo does not mean starting over.
    const errOld = await db.transaction((trx) => checkOtp(trx, user.phone, 'phone_change', body.oldCode, { consume: false }));
    if (errOld) throw new ApiError(errOld.status, errOld.code, `Old number: ${errOld.message}`, errOld.extra);
    const errNew = await db.transaction((trx) => checkOtp(trx, body.newPhone, 'phone_change', body.newCode, { consume: false }));
    if (errNew) throw new ApiError(errNew.status, errNew.code, `New number: ${errNew.message}`, errNew.extra);

    const updated = await db.transaction(async (trx) => {
      const taken = await trx('users').where({ phone: body.newPhone }).first('id');
      if (taken) throw new ApiError(409, 'phone_in_use', 'That number already has a Fukweni account.');
      await consumeOtp(trx, user.phone, 'phone_change');
      await consumeOtp(trx, body.newPhone, 'phone_change');
      const [u] = await trx('users')
        .where({ id: userId })
        .update({ phone: body.newPhone, previous_phone: user.phone, updated_at: trx.fn.now() })
        .returning('*');
      await trx('sessions')
        .where({ user_id: userId })
        .whereNot({ id: sessionId })
        .whereNull('revoked_at')
        .update({ revoked_at: trx.fn.now(), revoked_reason: 'phone_changed' });
      await audit(trx, { actorUserId: userId, action: 'user.phone_changed', targetType: 'user', targetId: userId, ip: req.ip });
      return u;
    });
    res.json({ user: publicUser(updated) });
  });

  /** Invites waiting for this person's phone number. */
  r.get('/invites', async (req, res) => {
    const { userId } = authOf(req);
    const user = await db('users').where({ id: userId }).first('phone');
    const rows = await db('invites as i')
      .join('units as u', 'u.id', 'i.unit_id')
      .join('users as by', 'by.id', 'i.invited_by')
      .where('i.phone', user.phone)
      .whereNull('i.cancelled_at')
      .whereNull('i.accepted_at')
      .where('i.expires_at', '>', db.fn.now())
      .orderBy('i.created_at', 'desc')
      .select('i.id', 'i.role', 'i.expires_at', 'u.id as unit_id', 'u.name as unit_name', 'u.kind as unit_kind', 'by.name as invited_by_name');
    res.json({
      invites: rows.map((i) => ({
        id: i.id,
        role: i.role,
        expiresAt: i.expires_at,
        unit: { id: i.unit_id, name: i.unit_name, kind: i.unit_kind },
        invitedBy: i.invited_by_name,
      })),
    });
  });

  return r;
}
