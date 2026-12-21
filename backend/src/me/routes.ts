import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { requireAuth, requireFreshOtp } from '../auth/middleware.js';
import { toIsoDate } from './dates.js';
import { requestDeletion } from './guardian.js';
import { ADULT_AGE, MIN_AGE, ageInYears } from './age.js';
import { contactRoutes } from './contact.js';
import { phoneForDisplay } from '../lib/phone.js';
import { audit } from '../lib/audit.js';
import { paths, unlinkQuiet } from '../uploads/service.js';

export const CONSENT_KEYS = [
  'terms',
  'privacy',
  'religious_data',
  'gps_attendance',
  'marketing',
  'share_attendance_with_leaders',
] as const;
/** A teen may only accept these two; everything else needs the parent. */
const TEEN_SELF_KEYS = new Set(['terms', 'privacy']);

const birthDate = z.iso.date().refine((s) => ageInYears(s) < 120, 'Check the date of birth');

async function latestConsents(deps: Deps, userId: string): Promise<Record<string, boolean>> {
  const rows = await deps.db('user_consents')
    .distinctOn('consent_key')
    .where({ user_id: userId })
    .orderBy([{ column: 'consent_key' }, { column: 'created_at', order: 'desc' }, { column: 'id', order: 'desc' }])
    .select('consent_key', 'granted');
  return Object.fromEntries(rows.map((r) => [r.consent_key, r.granted]));
}

/** Moves an account forward once the profile and the required consents are in place. */
async function updateStage(deps: Deps, userId: string): Promise<string> {
  const user = await deps.db('users').where({ id: userId }).first('name', 'birth_date', 'account_stage');
  if (!user) throw new HttpError(404, 'not_found', 'Account not found.');
  if (user.account_stage !== 'needs_profile') return user.account_stage;
  const consents = await latestConsents(deps, userId);
  if (!user.name || !user.birth_date || !consents.terms || !consents.privacy) return user.account_stage;
  const age = ageInYears(toIsoDate(user.birth_date));
  const stage = age >= ADULT_AGE ? 'active' : 'waiting_parent';
  await deps.db('users').where({ id: userId }).update({ account_stage: stage });
  return stage;
}


export function meRoutes(deps: Deps): Router {
  const r = Router();
  r.use(requireAuth);
  r.use('/contact', contactRoutes(deps));

  r.get('/', async (req, res) => {
    const user = await deps.db('users')
      .leftJoin('handles', 'handles.user_id', 'users.id')
      .where('users.id', req.auth!.userId)
      .first('users.id', 'users.name', 'users.language', 'users.birth_date', 'users.account_stage', 'users.image', 'users.bio',
        'users.email', 'users.email_verified', 'users.phone_number', 'users.phone_number_verified', 'users.created_at', 'handles.handle as username');
    // The phone is shown masked. After about a day the app asks for it to be verified.
    const phone = user?.phone_number as string | null;
    const shown = phone ? phoneForDisplay(phone) : null;
    const out = {
      ...user,
      phone_number: phone ? `${phone.slice(0, 4)}•••••${phone.slice(-2)}` : null,
      phone_country: shown?.country ?? null,
      phone_dial: shown?.dial ?? null,
      phone_masked: shown?.masked ?? null,
      birth_date: user?.birth_date ? toIsoDate(user.birth_date) : null,
      phone_check_due: !!phone && !user?.phone_number_verified && Date.now() - new Date(user?.created_at).getTime() > 24 * 3600_000,
    };
    res.json({ user: out });
  });

  // Username: 3 to 30 letters, numbers, dots or underscores. Changeable, but not more than once a day.
  r.patch('/username', async (req, res) => {
    const body = z.strictObject({ username: z.string().trim().toLowerCase().regex(/^[a-z0-9_.]{3,30}$/, 'Use 3 to 30 letters, numbers, dots or underscores') }).parse(req.body);
    const reserved = ['fukweni', 'admin', 'support', 'help', 'staff', 'official', 'system', 'root', 'moderator', 'security'];
    if (reserved.some((w) => body.username === w || body.username.startsWith(`${w}.`) || body.username.startsWith(`${w}_`))) {
      throw new HttpError(409, 'username_taken', 'This username is taken.');
    }
    const mine = await deps.db('handles').where({ user_id: req.auth!.userId }).first('handle');
    if (mine?.handle === body.username) return res.json({ username: body.username });
    if (!(await deps.redis.set(`username:cool:${req.auth!.userId}`, '1', 'EX', 86400, 'NX'))) {
      throw new HttpError(429, 'too_many_requests', 'You can change your username once a day.');
    }
    try {
      if (mine) await deps.db('handles').where({ user_id: req.auth!.userId }).update({ handle: body.username });
      else await deps.db('handles').insert({ handle: body.username, user_id: req.auth!.userId });
    } catch (err) {
      await deps.redis.del(`username:cool:${req.auth!.userId}`);
      if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'username_taken', 'This username is taken.');
      throw err;
    }
    res.json({ username: body.username });
  });

  // Profile step after the first code check. Date of birth can be set once; changes go through support.
  r.patch('/profile', async (req, res) => {
    const body = z
      .strictObject({
        name: z.string().trim().min(2).max(80).optional(),
        bio: z.string().trim().max(300).optional(),
        language: z.enum(['sw', 'en']).optional(),
        birthDate: birthDate.optional(),
      })
      .parse(req.body);
    const current = await deps.db('users').where({ id: req.auth!.userId }).first('birth_date');
    const patch: Record<string, unknown> = {};
    if (body.name) patch.name = body.name;
    if (body.bio !== undefined) patch.bio = body.bio || null;
    if (body.language) patch.language = body.language;
    if (body.birthDate) {
      if (current?.birth_date) throw new HttpError(409, 'birth_date_locked', 'Contact support to change your date of birth.');
      if (ageInYears(body.birthDate) < MIN_AGE) {
        throw new HttpError(422, 'too_young', 'You must be 13 or older to make a Fukweni account.');
      }
      patch.birth_date = body.birthDate;
    }
    if (Object.keys(patch).length > 0) await deps.db('users').where({ id: req.auth!.userId }).update(patch);
    const stage = await updateStage(deps, req.auth!.userId);
    res.json({ stage });
  });

  // Profile photo: one of my own pictures that passed every upload check, or null to remove it.
  // A picture used as a profile photo is public (anyone can see a profile), see GET /v1/media/:id.
  r.put('/photo', async (req, res) => {
    const body = z.strictObject({ mediaId: z.uuid().nullable() }).parse(req.body);
    const userId = req.auth!.userId;
    const before = await deps.db('users').where({ id: userId }).first('image');
    let image: string | null = null;
    if (body.mediaId) {
      const m = await deps.db('media_assets').where({ id: body.mediaId, uploader_id: userId, kind: 'image', status: 'ready' }).first('id');
      if (!m) throw new HttpError(422, 'bad_media', 'This photo is not ready or is not yours.');
      image = `/v1/media/${m.id}`;
    }
    await deps.db('users').where({ id: userId }).update({ image });
    await audit(deps.db, req, { actorUserId: userId, action: image ? 'profile.photo_set' : 'profile.photo_removed', targetType: 'user', targetId: userId });
    // The old photo is deleted unless a post also uses it.
    const oldId = /^\/v1\/media\/([0-9a-f-]{36})$/.exec(before?.image ?? '')?.[1];
    if (oldId && oldId !== body.mediaId) {
      const onPost = await deps.db('post_media').where({ media_id: oldId }).first('post_id');
      const old = onPost ? null : await deps.db('media_assets').where({ id: oldId, uploader_id: userId }).whereIn('status', ['ready', 'quarantined']).first('id', 'storage_key');
      if (old) {
        const p = paths(deps.config, old.id, (old.storage_key as string).split('.').pop() ?? 'bin');
        await unlinkQuiet(p.ready);
        await unlinkQuiet(p.quarantine);
        await deps.db('media_assets').where({ id: old.id }).update({ status: 'removed' });
      }
    }
    res.json({ image });
  });

  r.get('/consents', async (req, res) => {
    res.json({ policyVersion: deps.config.POLICY_VERSION, consents: await latestConsents(deps, req.auth!.userId) });
  });

  // Each consent is its own switch, saved with the policy version. Never one "accept all".
  r.post('/consents', async (req, res) => {
    const body = z
      .strictObject({
        policyVersion: z.string().max(40),
        consents: z.partialRecord(z.enum(CONSENT_KEYS), z.boolean()),
      })
      .parse(req.body);
    if (body.policyVersion !== deps.config.POLICY_VERSION) {
      throw new HttpError(409, 'policy_changed', 'The policy was updated. Please read it again.');
    }
    const user = await deps.db('users').where({ id: req.auth!.userId }).first('birth_date');
    const isTeen = !user?.birth_date || ageInYears(toIsoDate(user.birth_date)) < ADULT_AGE;
    const entries = Object.entries(body.consents);
    if (entries.length === 0) throw new HttpError(400, 'nothing_to_save', 'No consent given.');
    if (isTeen && entries.some(([k, v]) => v && !TEEN_SELF_KEYS.has(k))) {
      throw new HttpError(403, 'parent_required', 'A parent or guardian must approve this.');
    }
    await deps.db('user_consents').insert(
      entries.map(([key, granted]) => ({
        user_id: req.auth!.userId,
        consent_key: key,
        granted,
        policy_version: body.policyVersion,
        given_by_user_id: req.auth!.userId,
        session_id: req.auth!.sessionId,
        ip_address: req.ip ?? null,
      })),
    );
    const stage = await updateStage(deps, req.auth!.userId);
    res.json({ stage, consents: await latestConsents(deps, req.auth!.userId) });
  });

  // Delete my account (store rules: in the app and on the web). 30 days to change your mind by signing in again.
  r.post('/delete', requireFreshOtp(deps), async (req, res) => {
    await requestDeletion(deps, req, req.auth!.userId, req.auth!.userId);
    res.status(202).json({ message: 'Your account will be deleted in 30 days. Sign in before then to cancel.' });
  });

  return r;
}
