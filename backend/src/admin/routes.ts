import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { normalizePhone } from '../lib/phone.js';
import { audit } from '../lib/audit.js';
import { logLoginEvent } from '../lib/events.js';
import { hit } from '../auth/rateLimit.js';
import { requestOtp, verifyOtp } from '../auth/otp.js';
import { ADMIN_COOKIE, clearSessionCookie } from '../auth/middleware.js';
import { createSession, revokeSessions, LIFETIMES } from '../auth/sessions.js';
import {
  authenticationOptions,
  registrationOptions,
  verifyAuthentication,
  verifyRegistration,
} from './passkeys.js';
import { checkTotp, createRecoveryCodes, createTotp, useRecoveryCode } from './backupCodes.js';
import { requireAdminFresh, requireStaff, requireStaffPermission } from './middleware.js';
import { STAFF_PERMISSIONS, STAFF_ROLES, staffCan, type StaffRole } from './roles.js';

const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{30,80}$/);
const deviceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);
const BACKUP_TRIES_PER_DAY = 10;
const BACKUP_ALERT_AFTER = 3;
const RECOVER_SECONDS = 300;

function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  return `${phone.slice(0, 4)} *** ** ${phone.slice(-3)}`;
}

function setAdminCookie(res: Response, token: string) {
  res.cookie(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: LIFETIMES.admin.absoluteMs,
  });
}

function clearAdminCookie(res: Response) {
  res.clearCookie(ADMIN_COOKIE, { httpOnly: true, secure: true, sameSite: 'strict', path: '/' });
}

/** Tells every owner about admin sign-ins by others, and every backup-code sign-in. */
async function alertOwners(deps: Deps, req: Request, text: string, exceptUserId?: string) {
  const owners = await deps.db('staff_members as s')
    .join('users as u', 'u.id', 's.user_id')
    .where({ 's.role': 'owner', 's.status': 'active' })
    .select('u.id', 'u.phone_number');
  for (const o of owners) {
    if (o.id === exceptUserId || !o.phone_number) continue;
    await deps.sms.send(o.phone_number, text).catch((err) => req.log.error({ err }, 'owner alert failed'));
  }
}

async function startAdminSession(deps: Deps, req: Request, res: Response, userId: string, method: string) {
  const { token, session } = await createSession(deps.db, {
    userId,
    client: 'admin',
    deviceId: null,
    ip: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
    fresh: method === 'passkey',
  });
  setAdminCookie(res, token);
  await deps.db('staff_members').where({ user_id: userId }).update({ last_admin_login_at: new Date() });
  await logLoginEvent(deps.db, req, { userId, sessionId: session.id, kind: 'admin_sign_in', details: { method } });
  await audit(deps.db, req, { actorUserId: userId, action: 'admin.sign_in', details: { method } });
  const who = await deps.db('users').where({ id: userId }).first('name');
  const when = new Date().toISOString().slice(0, 16).replace('T', ' ');
  if (method !== 'passkey') {
    await alertOwners(deps, req, `Fukweni admin: ${who?.name ?? 'staff'} signed in with a BACKUP code at ${when} UTC.`);
  } else {
    await alertOwners(deps, req, `Fukweni admin: ${who?.name ?? 'staff'} signed in at ${when} UTC.`, userId);
  }
}

async function findInvite(deps: Deps, token: string) {
  const invite = await deps.db('staff_invites as i')
    .join('users as u', 'u.id', 'i.user_id')
    .where({ 'i.token_hash': sha256(token) })
    .whereNull('i.used_at')
    .andWhere('i.expires_at', '>', new Date())
    .first('i.id', 'i.user_id', 'i.role', 'i.usable_after', 'u.phone_number', 'u.name');
  if (!invite) throw new HttpError(404, 'invite_invalid', 'This invite link is not valid or has expired.');
  return invite;
}

function assertUsable(invite: { usable_after: Date }) {
  if (new Date(invite.usable_after) > new Date()) {
    throw new HttpError(425, 'invite_waiting', 'This invite opens after the safety waiting period.', {
      usableAfter: invite.usable_after,
    });
  }
}

/** Creates (or re-creates) a staff invite. Returns the secret link; it is shown once. */
export async function createStaffInvite(
  deps: Deps,
  input: { phone: string; role: StaffRole; invitedBy: string | null; delayHours: number },
): Promise<{ link: string; usableAfter: Date; userId: string }> {
  let user = await deps.db('users').where({ phone_number: input.phone }).first('id');
  if (!user) {
    [user] = await deps.db('users').insert({ phone_number: input.phone, account_stage: 'needs_profile' }).returning('id');
  }
  const token = randomToken(32);
  const usableAfter = new Date(Date.now() + input.delayHours * 3600_000);
  await deps.db.transaction(async (trx) => {
    await trx('staff_members')
      .insert({ user_id: user.id, role: input.role, status: 'invited', invited_by: input.invitedBy })
      .onConflict('user_id')
      .merge({ role: input.role, invited_by: input.invitedBy, status: 'invited' });
    await trx('staff_invites').where({ user_id: user.id }).whereNull('used_at').update({ expires_at: new Date() });
    await trx('staff_invites').insert({
      user_id: user.id,
      role: input.role,
      token_hash: sha256(token),
      invited_by: input.invitedBy,
      usable_after: usableAfter,
      expires_at: new Date(usableAfter.getTime() + 7 * 86400_000),
    });
  });
  // The token sits in the #fragment, so it never reaches server logs.
  return { link: `${deps.config.ADMIN_ORIGIN}/invite#${token}`, usableAfter, userId: user.id };
}

export function adminRoutes(deps: Deps): Router {
  const r = Router();
  const staff = requireStaff(deps);
  const fresh = requireAdminFresh(deps);
  const freshOrRecovering: typeof fresh = async (req, res, next) => {
    try {
      if (await deps.redis.exists(`passkey-recover:${req.staff!.sessionId}`)) return next();
    } catch (err) {
      return next(err);
    }
    return fresh(req, res, next);
  };

  async function adminLimit(req: Request, key: string) {
    const ip = await hit(deps.redis, `admin:ip:${req.ip}`, 20, 900);
    const k = await hit(deps.redis, `admin:${key}`, 5, 900);
    if (!ip.allowed || !k.allowed) {
      throw new HttpError(429, 'too_many_requests', 'Too many tries. Wait 15 minutes.', { retryAfter: Math.max(ip.retryAfter, k.retryAfter) });
    }
  }

  // ---- Invite acceptance: invite link + code to the invited phone + new passkey ----
  r.post('/invites/lookup', async (req, res) => {
    const { token } = z.strictObject({ token: tokenSchema }).parse(req.body);
    await adminLimit(req, `invite:${req.ip}`);
    const invite = await findInvite(deps, token);
    res.json({ role: invite.role, phone: maskPhone(invite.phone_number), usableAfter: invite.usable_after });
  });

  r.post('/invites/otp/request', async (req, res) => {
    const { token } = z.strictObject({ token: tokenSchema }).parse(req.body);
    const deviceId = deviceIdSchema.parse(req.get('x-device-id'));
    const invite = await findInvite(deps, token);
    assertUsable(invite);
    const out = await requestOtp(deps, req, { phone: invite.phone_number, deviceId, purpose: 'staff_invite', userId: invite.user_id });
    res.status(202).json(out);
  });

  r.post('/invites/otp/verify', async (req, res) => {
    const body = z.strictObject({ token: tokenSchema, requestId: z.string().min(10).max(64), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const deviceId = deviceIdSchema.parse(req.get('x-device-id'));
    const invite = await findInvite(deps, body.token);
    assertUsable(invite);
    const result = await verifyOtp(deps, { requestId: body.requestId, code: body.code, deviceId });
    if (!result.ok || result.purpose !== 'staff_invite' || result.userId !== invite.user_id) {
      throw new HttpError(400, 'wrong_code', 'The code is wrong or has expired.');
    }
    await deps.db('users').where({ id: invite.user_id }).update({ phone_number_verified: true });
    const { challengeId, options } = await registrationOptions(
      deps,
      { id: invite.user_id, name: invite.name, phone: invite.phone_number },
      invite.id,
    );
    res.json({ challengeId, options });
  });

  r.post('/invites/passkey', async (req, res) => {
    const body = z
      .strictObject({ token: tokenSchema, challengeId: z.string(), response: z.any(), name: z.string().trim().min(1).max(60).optional() })
      .parse(req.body);
    const invite = await findInvite(deps, body.token);
    assertUsable(invite);
    await verifyRegistration(deps, body.challengeId, body.response, { userId: invite.user_id, inviteId: invite.id }, body.name ?? 'Passkey');
    await deps.db.transaction(async (trx) => {
      await trx('staff_invites').where({ id: invite.id }).update({ used_at: new Date() });
      await trx('staff_members').where({ user_id: invite.user_id }).update({ role: invite.role, status: 'active', activated_at: new Date() });
    });
    const totpUri = await createTotp(deps, invite.user_id, invite.name ?? invite.phone_number);
    const recoveryCodes = await createRecoveryCodes(deps, invite.user_id);
    await audit(deps.db, req, { actorUserId: invite.user_id, action: 'staff.invite_accepted', details: { role: invite.role } });
    await startAdminSession(deps, req, res, invite.user_id, 'passkey');
    res.json({ totpUri, recoveryCodes });
  });

  // ---- Sign in ----
  r.post('/auth/passkey/options', async (req, res) => {
    await adminLimit(req, `passkey:${req.ip}`);
    res.json(await authenticationOptions(deps, 'sign_in'));
  });

  r.post('/auth/passkey/verify', async (req, res) => {
    const body = z.strictObject({ challengeId: z.string(), response: z.any() }).parse(req.body);
    const userId = await verifyAuthentication(deps, body.challengeId, body.response, 'sign_in');
    const s = await deps.db('staff_members as s').join('users as u', 'u.id', 's.user_id')
      .where({ 's.user_id': userId, 's.status': 'active', 'u.status': 'active' }).first('s.role');
    if (!s) throw new HttpError(403, 'not_staff', 'This passkey cannot open the admin.');
    await startAdminSession(deps, req, res, userId, 'passkey');
    res.json({ ok: true });
  });

  // Backup: authenticator app code or a recovery code, with the phone number. Strict limits; owners are alerted.
  r.post('/auth/backup', async (req, res) => {
    const body = z
      .strictObject({ phone: z.string().min(6).max(20), code: z.string().max(20).optional(), recoveryCode: z.string().max(20).optional() })
      .parse(req.body);
    const phone = normalizePhone(body.phone, deps.config.ALLOWED_COUNTRIES) ?? 'invalid';
    await adminLimit(req, `backup:${sha256(phone).toString('base64url')}`);
    // A 6-digit code can be guessed with enough tries, so tries are also capped per day.
    const phoneTag = sha256(phone).toString('base64url');
    const daily = await hit(deps.redis, `admin:backup-day:${phoneTag}`, BACKUP_TRIES_PER_DAY, 86400);
    if (!daily.allowed) throw new HttpError(429, 'too_many_requests', 'Too many tries today. Use your passkey or ask the owner.', { retryAfter: daily.retryAfter });
    const fail = new HttpError(401, 'backup_failed', 'That did not work.');
    const user = await deps.db('users as u').join('staff_members as s', 's.user_id', 'u.id')
      .where({ 'u.phone_number': phone, 's.status': 'active', 'u.status': 'active' }).first('u.id', 'u.name');
    if (!user) throw fail;
    const ok = body.code
      ? await checkTotp(deps, user.id, body.code)
      : body.recoveryCode
        ? await useRecoveryCode(deps, user.id, body.recoveryCode)
        : false;
    if (!ok) {
      await logLoginEvent(deps.db, req, { userId: user.id, kind: 'admin_backup_failed' });
      const fails = await deps.redis.incr(`admin:backup-fails:${user.id}`);
      await deps.redis.expire(`admin:backup-fails:${user.id}`, 86400, 'NX');
      if (fails === BACKUP_ALERT_AFTER) {
        await alertOwners(deps, req, `Fukweni admin: ${BACKUP_ALERT_AFTER} wrong backup codes for ${user.name ?? 'a staff member'} today. If this is not them, suspend the account.`);
      }
      throw fail;
    }
    await startAdminSession(deps, req, res, user.id, body.code ? 'totp' : 'recovery_code');
    res.json({ ok: true });
  });

  r.post('/auth/logout', staff, async (req, res) => {
    await revokeSessions(deps.db, deps.redis, { userId: req.staff!.userId, sessionId: req.staff!.sessionId }, 'logout');
    clearAdminCookie(res);
    clearSessionCookie(res);
    res.status(204).end();
  });

  // Passkey touch for dangerous actions.
  r.post('/auth/step-up/options', staff, async (req, res) => {
    res.json(await authenticationOptions(deps, 'step_up', req.staff!.userId));
  });

  r.post('/auth/step-up/verify', staff, async (req, res) => {
    const body = z.strictObject({ challengeId: z.string(), response: z.any() }).parse(req.body);
    const userId = await verifyAuthentication(deps, body.challengeId, body.response, 'step_up');
    if (userId !== req.staff!.userId) throw new HttpError(400, 'passkey_failed', 'Passkey check failed. Try again.');
    await deps.db('sessions').where({ id: req.staff!.sessionId }).update({ fresh_otp_at: new Date() });
    res.status(204).end();
  });

  // ---- Me ----
  r.get('/me', staff, async (req, res) => {
    const me = await deps.db('users').where({ id: req.staff!.userId }).first('id', 'name', 'phone_number');
    const passkeys = await deps.db('webauthn_credentials').where({ user_id: req.staff!.userId })
      .select('id', 'name', 'device_type', 'backed_up', 'created_at', 'last_used_at').orderBy('created_at');
    const codes = await deps.db('recovery_codes').where({ user_id: req.staff!.userId }).whereNull('used_at').count('* as n').first();
    const session = await deps.db('sessions').where({ id: req.staff!.sessionId }).first('expires_at', 'absolute_expires_at');
    res.json({
      user: { id: me.id, name: me.name, phone: maskPhone(me.phone_number) },
      role: req.staff!.role,
      permissions: STAFF_PERMISSIONS[req.staff!.role],
      passkeys,
      recoveryCodesLeft: Number(codes?.n ?? 0),
      session,
    });
  });

  /**
   * Lost passkey: after a backup sign-in, a code to the staff phone allows adding ONE new passkey
   * (nothing else) in the next 5 minutes. Owners get an SMS.
   */
  r.post('/me/passkeys/recover/request', staff, async (req, res) => {
    const deviceId = deviceIdSchema.parse(req.get('x-device-id'));
    const me = await deps.db('users').where({ id: req.staff!.userId }).first('phone_number');
    const out = await requestOtp(deps, req, { phone: me.phone_number, deviceId, purpose: 'step_up', userId: req.staff!.userId });
    res.status(202).json(out);
  });

  r.post('/me/passkeys/recover/verify', staff, async (req, res) => {
    const body = z.strictObject({ requestId: z.string().min(10).max(64), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const deviceId = deviceIdSchema.parse(req.get('x-device-id'));
    const result = await verifyOtp(deps, { ...body, deviceId });
    if (!result.ok || result.purpose !== 'step_up' || result.userId !== req.staff!.userId) {
      throw new HttpError(400, 'wrong_code', 'The code is wrong or has expired.');
    }
    await deps.redis.set(`passkey-recover:${req.staff!.sessionId}`, '1', 'EX', RECOVER_SECONDS);
    const who = await deps.db('users').where({ id: req.staff!.userId }).first('name');
    await audit(deps.db, req, { actorUserId: req.staff!.userId, action: 'staff.passkey_recovery_started' });
    await alertOwners(deps, req, `Fukweni admin: ${who?.name ?? 'a staff member'} is adding a new passkey after a backup sign-in.`, req.staff!.userId);
    res.status(204).end();
  });

  r.post('/me/passkeys/options', staff, freshOrRecovering, async (req, res) => {
    const me = await deps.db('users').where({ id: req.staff!.userId }).first('id', 'name', 'phone_number');
    res.json(await registrationOptions(deps, { id: me.id, name: me.name, phone: me.phone_number }));
  });

  r.post('/me/passkeys', staff, freshOrRecovering, async (req, res) => {
    const body = z.strictObject({ challengeId: z.string(), response: z.any(), name: z.string().trim().min(1).max(60) }).parse(req.body);
    await verifyRegistration(deps, body.challengeId, body.response, { userId: req.staff!.userId }, body.name);
    await deps.redis.del(`passkey-recover:${req.staff!.sessionId}`);
    await audit(deps.db, req, { actorUserId: req.staff!.userId, action: 'staff.passkey_added' });
    res.status(201).json({ ok: true });
  });

  r.delete('/me/passkeys/:id', staff, fresh, async (req, res) => {
    const id = z.string().max(400).parse(req.params.id);
    const count = await deps.db('webauthn_credentials').where({ user_id: req.staff!.userId }).count('* as n').first();
    if (Number(count?.n) <= 1) throw new HttpError(409, 'last_passkey', 'Add another passkey before removing this one.');
    const n = await deps.db('webauthn_credentials').where({ id, user_id: req.staff!.userId }).del();
    if (!n) throw new HttpError(404, 'not_found', 'Not found.');
    await audit(deps.db, req, { actorUserId: req.staff!.userId, action: 'staff.passkey_removed' });
    res.status(204).end();
  });

  r.post('/me/recovery-codes', staff, fresh, async (req, res) => {
    const recoveryCodes = await createRecoveryCodes(deps, req.staff!.userId);
    await audit(deps.db, req, { actorUserId: req.staff!.userId, action: 'staff.recovery_codes_reset' });
    res.json({ recoveryCodes });
  });

  // ---- Staff (owner manages; admin and auditor can view) ----
  r.get('/staff', staff, requireStaffPermission('staff.view'), async (_req, res) => {
    const rows = await deps.db('staff_members as s').join('users as u', 'u.id', 's.user_id')
      .select('u.id', 'u.name', 'u.phone_number', 's.role', 's.status', 's.created_at', 's.activated_at', 's.last_admin_login_at')
      .orderBy('s.created_at');
    res.json({ staff: rows.map((x) => ({ ...x, phone_number: maskPhone(x.phone_number) })) });
  });

  r.post('/staff/invites', staff, requireStaffPermission('staff.manage'), fresh, async (req, res) => {
    const body = z.strictObject({ phone: z.string().min(6).max(20), role: z.enum(STAFF_ROLES).exclude(['owner']) }).parse(req.body);
    const phone = normalizePhone(body.phone, deps.config.ALLOWED_COUNTRIES);
    if (!phone) throw new HttpError(400, 'invalid_phone', 'Enter a valid mobile number.');
    const existing = await deps.db('staff_members as s').join('users as u', 'u.id', 's.user_id')
      .where({ 'u.phone_number': phone, 's.status': 'active' }).first('s.user_id');
    if (existing) throw new HttpError(409, 'already_staff', 'This person is already staff.');
    const out = await createStaffInvite(deps, { phone, role: body.role, invitedBy: req.staff!.userId, delayHours: deps.config.STAFF_INVITE_DELAY_HOURS });
    await audit(deps.db, req, { actorUserId: req.staff!.userId, action: 'staff.invite', targetType: 'user', targetId: out.userId, details: { role: body.role } });
    await alertOwners(deps, req, `Fukweni admin: a new ${body.role} invite was created. It opens ${out.usableAfter.toISOString().slice(0, 16)} UTC. If this was not you, act now.`);
    res.status(201).json({ link: out.link, usableAfter: out.usableAfter });
  });

  r.patch('/staff/:userId', staff, requireStaffPermission('staff.manage'), fresh, async (req, res) => {
    const userId = z.uuid().parse(req.params.userId);
    const body = z
      .strictObject({ role: z.enum(STAFF_ROLES).exclude(['owner']).optional(), status: z.enum(['active', 'suspended']).optional() })
      .parse(req.body);
    if (userId === req.staff!.userId) throw new HttpError(409, 'not_self', 'You cannot change your own staff access.');
    const target = await deps.db('staff_members').where({ user_id: userId }).first('role', 'status');
    if (!target) throw new HttpError(404, 'not_found', 'Not found.');
    if (target.role === 'owner') throw new HttpError(409, 'owner_locked', 'Owner access cannot be changed here.');
    await deps.db('staff_members').where({ user_id: userId }).update(body);
    if (body.status === 'suspended' || body.role) {
      const ids = await deps.db('sessions').where({ user_id: userId, client: 'admin' }).whereNull('revoked_at').pluck('id');
      for (const id of ids) await revokeSessions(deps.db, deps.redis, { userId, sessionId: id }, 'staff_changed');
    }
    await audit(deps.db, req, { actorUserId: req.staff!.userId, action: 'staff.update', targetType: 'user', targetId: userId, details: body });
    res.json({ ok: true });
  });

  // ---- Users (support, moderation) ----
  r.get('/users', staff, requireStaffPermission('users.view'), async (req, res) => {
    const q = z.object({ phone: z.string().min(6).max(20) }).parse(req.query);
    const phone = normalizePhone(q.phone, deps.config.ALLOWED_COUNTRIES);
    if (!phone) return res.json({ users: [] });
    const rows = await deps.db('users').where({ phone_number: phone })
      .select('id', 'name', 'phone_number', 'account_stage', 'status', 'locked_reason', 'created_at', 'last_login_at');
    await audit(deps.db, req, { actorUserId: req.staff!.userId, action: 'admin.user_lookup', details: { found: rows.length } });
    res.json({ users: rows.map((u) => ({ ...u, phone_number: maskPhone(u.phone_number) })) });
  });

  r.post('/users/:id/suspend', staff, requireStaffPermission('users.suspend'), fresh, async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { reason } = z.strictObject({ reason: z.string().trim().min(5).max(500) }).parse(req.body);
    const isStaff = await deps.db('staff_members').where({ user_id: id, status: 'active' }).first('role');
    if (isStaff && !staffCan(req.staff!.role, 'staff.manage')) throw new HttpError(403, 'forbidden', 'You cannot do this.');
    const n = await deps.db('users').where({ id, status: 'active' }).update({ status: 'suspended' });
    if (!n) throw new HttpError(404, 'not_found', 'Not found.');
    await revokeSessions(deps.db, deps.redis, { userId: id }, 'suspended');
    await audit(deps.db, req, { actorUserId: req.staff!.userId, action: 'user.suspend', targetType: 'user', targetId: id, details: { reason } });
    res.json({ ok: true });
  });

  r.post('/users/:id/unsuspend', staff, requireStaffPermission('users.suspend'), fresh, async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { reason } = z.strictObject({ reason: z.string().trim().min(5).max(500) }).parse(req.body);
    const n = await deps.db('users').where({ id, status: 'suspended' }).update({ status: 'active' });
    if (!n) throw new HttpError(404, 'not_found', 'Not found.');
    await audit(deps.db, req, { actorUserId: req.staff!.userId, action: 'user.unsuspend', targetType: 'user', targetId: id, details: { reason } });
    res.json({ ok: true });
  });

  // Recovery after a support check (church leader confirmation + ID check). Never by secret questions.
  r.post('/users/:id/unlock', staff, requireStaffPermission('users.unlock'), fresh, async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { evidence } = z.strictObject({ evidence: z.string().trim().min(10).max(1000) }).parse(req.body);
    const n = await deps.db('users').where({ id }).whereIn('locked_reason', ['recycled_number_check', 'recovery_hold'])
      .update({ locked_reason: null, last_login_at: new Date() });
    if (!n) throw new HttpError(404, 'not_found', 'No locked account found.');
    await audit(deps.db, req, { actorUserId: req.staff!.userId, action: 'user.unlock', targetType: 'user', targetId: id, details: { evidence } });
    res.json({ ok: true });
  });

  // ---- Audit log ----
  r.get('/audit', staff, requireStaffPermission('audit.view'), async (req, res) => {
    const q = z.object({ before: z.coerce.number().int().positive().optional() }).parse(req.query);
    const rows = await deps.db('audit_log as a').leftJoin('users as u', 'u.id', 'a.actor_user_id')
      .modify((b) => { if (q.before) b.where('a.id', '<', q.before); })
      .orderBy('a.id', 'desc').limit(50)
      .select('a.id', 'a.action', 'a.target_type', 'a.target_id', 'a.details', 'a.ip_address', 'a.created_at', 'u.name as actor_name');
    res.json({ entries: rows });
  });

  return r;
}
