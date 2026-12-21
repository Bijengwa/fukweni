import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import { hit } from '../auth/rateLimit.js';
import { phoneKey } from '../auth/otp.js';
import { requireActive, requireAuth, requireFreshOtp } from '../auth/middleware.js';
import { revokeSessions } from '../auth/sessions.js';
import { audit } from '../lib/audit.js';
import { ADULT_AGE, ageInYears } from './age.js';
import { toIsoDate } from './dates.js';

/** What a parent may approve for a teen. Marketing is never allowed for teens. */
const TEEN_CONSENT_KEYS = ['terms', 'privacy', 'religious_data', 'gps_attendance', 'share_attendance_with_leaders'] as const;
const consentBody = z.strictObject({
  policyVersion: z.string().max(40),
  consents: z.partialRecord(z.enum(TEEN_CONSENT_KEYS), z.boolean()),
});

async function saveTeenConsents(
  deps: Deps,
  req: Request,
  teenId: string,
  consents: Partial<Record<(typeof TEEN_CONSENT_KEYS)[number], boolean>>,
  policyVersion: string,
) {
  const rows = Object.entries(consents).map(([key, granted]) => ({
    user_id: teenId,
    consent_key: key,
    granted,
    policy_version: policyVersion,
    given_by_user_id: req.auth!.userId,
    session_id: req.auth!.sessionId,
    ip_address: req.ip ?? null,
  }));
  if (rows.length) await deps.db('user_consents').insert(rows);
}

async function approvedLink(deps: Deps, guardianId: string, teenId: string) {
  const link = await deps.db('guardian_links')
    .where({ guardian_user_id: guardianId, teen_user_id: teenId, status: 'approved' })
    .first();
  if (!link) throw new HttpError(404, 'not_found', 'Not found.');
  return link;
}

export function guardianRoutes(deps: Deps): Router {
  const r = Router();

  // Teen side: ask a parent or guardian to approve.
  r.post('/me/guardian', requireAuth, async (req, res) => {
    const body = z.strictObject({ phone: z.string().min(6).max(20) }).parse(req.body);
    const teen = await deps.db('users').where({ id: req.auth!.userId }).first('id', 'name', 'phone_number', 'account_stage');
    if (teen?.account_stage !== 'waiting_parent') throw new HttpError(409, 'not_waiting', 'This account does not need a parent approval.');
    const phone = normalizePhone(body.phone, deps.config.ALLOWED_COUNTRIES);
    if (!phone) throw new HttpError(400, 'invalid_phone', 'Enter a valid mobile number.');
    if (phone === teen.phone_number) throw new HttpError(400, 'same_phone', 'Use your parent’s or guardian’s own number.');
    const limit = await hit(deps.redis, `guardian-invite:${teen.id}`, 3, 86400);
    if (!limit.allowed) throw new HttpError(429, 'too_many_requests', 'Too many requests. Try again later.', { retryAfter: limit.retryAfter });

    await deps.db.transaction(async (trx) => {
      await trx('guardian_links').where({ teen_user_id: teen.id, status: 'invited' }).update({ status: 'expired' });
      await trx('guardian_links').insert({ teen_user_id: teen.id, guardian_phone_hash: Buffer.from(phoneKey(deps, phone), 'base64url') });
    });
    const name = (teen.name ?? '').slice(0, 40);
    await deps.sms
      .send(phone, `${name} ameomba ruhusa yako kujiunga na Fukweni. Fungua ${deps.config.WEB_ORIGIN}/parent kuthibitisha au kukataa.`)
      .catch((err) => req.log.error({ err }, 'guardian sms failed'));
    res.status(202).json({ message: 'We sent a message to your parent or guardian.' });
  });

  r.get('/me/guardian', requireAuth, async (req, res) => {
    const link = await deps.db('guardian_links')
      .where({ teen_user_id: req.auth!.userId })
      .orderBy('invited_at', 'desc')
      .first('status', 'invited_at', 'expires_at', 'approved_at');
    res.json({ link: link ?? null });
  });

  // Parent side. The parent must be an active adult account; the request is found by the parent's own number.
  r.get('/guardian/requests', requireActive, async (req, res) => {
    const me = await deps.db('users').where({ id: req.auth!.userId }).first('phone_number', 'phone_number_verified');
    // Only a phone the parent has proven is theirs can receive a child's request.
    if (!me?.phone_number || !me.phone_number_verified) return res.json({ requests: [] });
    const rows = await deps.db('guardian_links as g')
      .join('users as t', 't.id', 'g.teen_user_id')
      .where({ 'g.guardian_phone_hash': Buffer.from(phoneKey(deps, me.phone_number), 'base64url'), 'g.status': 'invited' })
      .andWhere('g.expires_at', '>', new Date())
      .select('g.id', 't.name', 't.birth_date', 'g.invited_at');
    res.json({
      requests: rows.map((x) => ({ id: x.id, name: x.name, age: x.birth_date ? ageInYears(toIsoDate(x.birth_date)) : null, invitedAt: x.invited_at })),
    });
  });

  async function openRequest(req: Request) {
    const id = z.uuid().parse(req.params.id);
    const me = await deps.db('users').where({ id: req.auth!.userId }).first('id', 'phone_number', 'phone_number_verified', 'birth_date');
    if (!me?.birth_date || ageInYears(toIsoDate(me.birth_date)) < ADULT_AGE) {
      throw new HttpError(403, 'adult_required', 'Only an adult can approve.');
    }
    if (!me.phone_number || !me.phone_number_verified) throw new HttpError(404, 'not_found', 'Request not found.');
    const link = await deps.db('guardian_links').where({ id, status: 'invited' }).andWhere('expires_at', '>', new Date()).first();
    const myHash = Buffer.from(phoneKey(deps, me.phone_number), 'base64url');
    if (!link || !Buffer.from(link.guardian_phone_hash).equals(myHash) || link.teen_user_id === me.id) {
      throw new HttpError(404, 'not_found', 'Request not found.');
    }
    return link;
  }

  // Approving is a sensitive action: it needs a fresh code.
  r.post('/guardian/requests/:id/approve', requireActive, requireFreshOtp(deps), async (req, res) => {
    const body = consentBody.parse(req.body);
    if (body.policyVersion !== deps.config.POLICY_VERSION) throw new HttpError(409, 'policy_changed', 'The policy was updated. Please read it again.');
    if (!body.consents.terms || !body.consents.privacy) throw new HttpError(400, 'terms_required', 'Terms and privacy must be accepted.');
    const link = await openRequest(req);
    await deps.db.transaction(async (trx) => {
      await trx('guardian_links').where({ id: link.id }).update({ status: 'approved', guardian_user_id: req.auth!.userId, approved_at: new Date() });
      await trx('users').where({ id: link.teen_user_id, account_stage: 'waiting_parent' }).update({ account_stage: 'active' });
    });
    await saveTeenConsents(deps, req, link.teen_user_id, body.consents, body.policyVersion);
    await audit(deps.db, req, { actorUserId: req.auth!.userId, action: 'guardian.approve', targetType: 'user', targetId: link.teen_user_id });
    res.json({ ok: true });
  });

  r.post('/guardian/requests/:id/decline', requireActive, async (req, res) => {
    const link = await openRequest(req);
    await deps.db('guardian_links').where({ id: link.id }).update({ status: 'revoked', revoked_at: new Date() });
    res.json({ ok: true });
  });

  // "My children" page. The parent sees settings and churches, never private messages or the prayer journal.
  r.get('/guardian/children', requireActive, async (req, res) => {
    const rows = await deps.db('guardian_links as g')
      .join('users as t', 't.id', 'g.teen_user_id')
      .where({ 'g.guardian_user_id': req.auth!.userId, 'g.status': 'approved' })
      .select('t.id', 't.name', 't.birth_date', 't.locked_reason', 'g.approved_at');
    const children = [];
    for (const c of rows) {
      const consents = await deps.db('user_consents')
        .distinctOn('consent_key')
        .where({ user_id: c.id })
        .orderBy([{ column: 'consent_key' }, { column: 'created_at', order: 'desc' }, { column: 'id', order: 'desc' }])
        .select('consent_key', 'granted');
      const churches = await deps.db('memberships as m').join('units as u', 'u.id', 'm.unit_id')
        .where({ 'm.user_id': c.id, 'm.status': 'active' }).select('u.id', 'u.name');
      children.push({
        id: c.id,
        name: c.name,
        age: c.birth_date ? ageInYears(toIsoDate(c.birth_date)) : null,
        paused: c.locked_reason === 'guardian_paused',
        approvedAt: c.approved_at,
        consents: Object.fromEntries(consents.map((x) => [x.consent_key, x.granted])),
        churches,
      });
    }
    res.json({ children });
  });

  // Changing a child's consents is sensitive: it needs a fresh code.
  r.post('/guardian/children/:id/consents', requireActive, requireFreshOtp(deps), async (req, res) => {
    const teenId = z.uuid().parse(req.params.id);
    await approvedLink(deps, req.auth!.userId, teenId);
    const body = consentBody.parse(req.body);
    if (body.policyVersion !== deps.config.POLICY_VERSION) throw new HttpError(409, 'policy_changed', 'The policy was updated. Please read it again.');
    await saveTeenConsents(deps, req, teenId, body.consents, body.policyVersion);
    // Withdrawing terms or privacy stops the account until a parent approves again.
    if (body.consents.terms === false || body.consents.privacy === false) {
      await deps.db('users').where({ id: teenId }).update({ account_stage: 'waiting_parent' });
      await revokeSessions(deps.db, deps.redis, { userId: teenId }, 'guardian_withdrew');
    }
    await audit(deps.db, req, { actorUserId: req.auth!.userId, action: 'guardian.consents', targetType: 'user', targetId: teenId, details: body.consents });
    res.json({ ok: true });
  });

  r.post('/guardian/children/:id/pause', requireActive, async (req, res) => {
    const teenId = z.uuid().parse(req.params.id);
    const link = await approvedLink(deps, req.auth!.userId, teenId);
    await deps.db('users').where({ id: teenId }).update({ locked_reason: 'guardian_paused' });
    await deps.db('guardian_links').where({ id: link.id }).update({ paused_at: new Date() });
    await revokeSessions(deps.db, deps.redis, { userId: teenId }, 'guardian_paused');
    await audit(deps.db, req, { actorUserId: req.auth!.userId, action: 'guardian.pause', targetType: 'user', targetId: teenId });
    res.json({ ok: true });
  });

  r.post('/guardian/children/:id/resume', requireActive, async (req, res) => {
    const teenId = z.uuid().parse(req.params.id);
    const link = await approvedLink(deps, req.auth!.userId, teenId);
    await deps.db('users').where({ id: teenId, locked_reason: 'guardian_paused' }).update({ locked_reason: null });
    await deps.db('guardian_links').where({ id: link.id }).update({ paused_at: null });
    await audit(deps.db, req, { actorUserId: req.auth!.userId, action: 'guardian.resume', targetType: 'user', targetId: teenId });
    res.json({ ok: true });
  });

  // Deleting a teen's account: sensitive, needs a fresh code.
  r.delete('/guardian/children/:id', requireActive, requireFreshOtp(deps), async (req, res) => {
    const teenId = z.uuid().parse(req.params.id);
    await approvedLink(deps, req.auth!.userId, teenId);
    await requestDeletion(deps, req, teenId, req.auth!.userId);
    res.json({ ok: true });
  });

  return r;
}

/** Marks an account for deletion. It is removed for good after 30 days by the cleanup job. */
export async function requestDeletion(deps: Deps, req: Request, userId: string, requestedBy: string): Promise<void> {
  await deps.db('users').where({ id: userId }).update({ status: 'deleted', deletion_requested_at: new Date(), deletion_requested_by: requestedBy });
  await deps.db('data_requests').insert({ user_id: userId, kind: 'delete', status: 'pending' });
  await revokeSessions(deps.db, deps.redis, { userId }, 'account_deleted');
  await audit(deps.db, req, { actorUserId: requestedBy, action: 'account.delete_requested', targetType: 'user', targetId: userId });
}
