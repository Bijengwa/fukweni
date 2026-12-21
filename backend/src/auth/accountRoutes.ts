import { randomInt } from 'node:crypto';
import { Router, type Request } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';
import { devNote } from '../lib/devConsole.js';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import { logLoginEvent } from '../lib/events.js';
import { countTry, generateOtp, hmac, randomToken, safeEqual, sha256 } from '../lib/crypto.js';
import { maskEmail } from './email.js';
import { ADULT_AGE, MIN_AGE, ageInYears } from '../me/age.js';
import { toIsoDate } from '../me/dates.js';
import { hit } from './rateLimit.js';
import { requireAuth } from './middleware.js';
import { createSession, revokeSessions } from './sessions.js';
import { PASSWORD_MAX, PASSWORD_MESSAGES, checkPassword, hashPassword, verifyPassword } from './passwords.js';
import { checkContactCode, sendContactCode, type Channel } from './contactVerify.js';
import { DELETE_UNDO_DAYS, clientOf, deviceIdOf, issue } from './routes.js';

const USERNAME = /^[a-z0-9_.]{3,30}$/;
const RESET_TTL_MINUTES = 15;
const RESET_CODE_TTL = 600;
const UNVERIFIED_HOLD_HOURS = 24;
// Reserved so nobody can pretend to be Fukweni or a role.
const RESERVED = new Set(['fukweni', 'admin', 'support', 'help', 'staff', 'official', 'system', 'root', 'moderator', 'security']);

const usernameSchema = z.string().trim().toLowerCase().regex(USERNAME, 'Use 3 to 30 letters, numbers, dots or underscores');
const birthDate = z.iso.date().refine((s) => ageInYears(s) < 120 && ageInYears(s) >= 0, 'Check the date of birth');

function tooMany(retryAfter: number, message = 'Too many tries. Try again later.') {
  return new HttpError(429, 'too_many_requests', message, { retryAfter });
}

async function limit(deps: Deps, key: string, max: number, windowSeconds: number, message?: string) {
  const r = await hit(deps.redis, key, max, windowSeconds);
  if (!r.allowed) throw tooMany(r.retryAfter, message);
}

function usernameTaken(u: string) {
  return RESERVED.has(u) || [...RESERVED].some((w) => u.startsWith(`${w}.`) || u.startsWith(`${w}_`));
}

/** A username made from the name, for people who do not choose one: "Neema Joseph" becomes "neema.joseph". */
export function usernameFromName(name: string) {
  let base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 20)
    .replace(/\.+$/, '');
  if (base.length < 3) base = `user${base ? `.${base}` : ''}`;
  if (usernameTaken(base)) base = `u.${base}`.slice(0, 20);
  return base;
}

/** Gives the account a username made from its email, with 4 random digits if taken. Does nothing if it already has one. */
async function ensureUsername(trx: Knex | Knex.Transaction, userId: string, email: string | null): Promise<string | null> {
  const have = await trx('handles').where({ user_id: userId }).first('handle');
  if (have) return have.handle as string;
  if (!email) return null;
  const base = usernameFromName(email.split('@')[0]!);
  for (let i = 0; i < 10; i++) {
    const candidate = i === 0 ? base : `${base}${randomInt(1000, 10000)}`;
    if (!(await trx('handles').where({ handle: candidate }).first('handle'))) {
      await trx('handles').insert({ handle: candidate, user_id: userId });
      return candidate;
    }
  }
  const last = `${base}${randomInt(100000, 1000000)}`;
  await trx('handles').insert({ handle: last, user_id: userId });
  return last;
}

/** Finds the account for a sign-in name: a verified email or phone, never a username. */
async function findByIdentifier(deps: Deps, identifier: string) {
  const id = identifier.trim();
  if (id.indexOf('@') > 0) {
    return deps.db('users').whereRaw('email = ?', [id.toLowerCase()]).where({ email_verified: true }).first();
  }
  const phone = /^[+\d][\d\s-]{5,}$/.test(id) ? normalizePhone(id, deps.config.ALLOWED_COUNTRIES) : null;
  if (phone) return deps.db('users').where({ phone_number: phone, phone_number_verified: true }).first();
  // A username alone cannot sign in. Only a verified email or phone can.
  return undefined;
}

/** Moves a new account on once a contact is verified: adults become active, 13 to 17 wait for a parent. */
function stageAfterVerify(birth: string | Date | null): 'active' | 'waiting_parent' {
  if (!birth) return 'waiting_parent';
  return ageInYears(toIsoDate(birth)) >= ADULT_AGE ? 'active' : 'waiting_parent';
}

function preferredChannel(deps: Deps, user: { phone_number: string | null; email: string | null; email_verified?: boolean; phone_number_verified?: boolean }): Channel | null {
  // An unverified email comes first (it is checked at sign-up); the phone is checked later.
  if (user.email && !user.email_verified && deps.email.enabled) return 'email';
  if (user.phone_number && !user.phone_number_verified) return 'sms';
  return null;
}

export function accountRoutes(deps: Deps): Router {
  const r = Router();

  // The Terms and Privacy Policy version the sign-up form must show and send back.
  r.get('/policy', (_req, res) => {
    res.json({ policyVersion: deps.config.POLICY_VERSION, effectiveDate: deps.config.POLICY_EFFECTIVE_DATE });
  });

  // Live check on the sign-up form. Usernames are public, so this tells nothing private.
  r.get('/username/:name', async (req, res) => {
    await limit(deps, `uname:${req.ip}`, 60, 60);
    const parsed = usernameSchema.safeParse(req.params.name);
    if (!parsed.success) return res.json({ available: false, reason: 'invalid' });
    if (usernameTaken(parsed.data)) return res.json({ available: false, reason: 'taken' });
    const row = await deps.db('handles').where({ handle: parsed.data }).first('handle');
    res.json({ available: !row, reason: row ? 'taken' : undefined });
  });

  // One-page sign-up. The account starts in 'needs_verification' until a phone or email code is confirmed.
  r.post('/signup', async (req, res) => {
    const body = z
      .strictObject({
        email: z.email().max(254).toLowerCase(),
        phone: z.string().max(20),
        password: z.string().min(1).max(PASSWORD_MAX),
        birthDate,
        acceptTerms: z.literal(true),
        policyVersion: z.string().max(40),
        remember: z.boolean().default(true),
      })
      .parse(req.body);
    const deviceId = deviceIdOf(req);
    const client = clientOf(req);
    await limit(deps, `signup:ip:${req.ip}`, 10, 3600);
    await limit(deps, `signup:dev:${deviceId}`, 5, 86400);
    if (!(await deps.botCheck.verify(req))) throw new HttpError(400, 'bot_check_failed', 'Please try again.');
    if (body.policyVersion !== deps.config.POLICY_VERSION) {
      throw new HttpError(409, 'policy_changed', 'The Terms or Privacy Policy changed. Please read them again.');
    }
    if (ageInYears(body.birthDate) < MIN_AGE) {
      throw new HttpError(422, 'too_young', 'You must be at least 13 years old to create an account.');
    }
    const phone = normalizePhone(body.phone, deps.config.ALLOWED_COUNTRIES);
    if (!phone) throw new HttpError(400, 'invalid_phone', 'Enter a valid mobile number.', { fields: ['phone'] });
    if (!deps.email.enabled) throw new HttpError(503, 'email_unavailable', 'Sign-up is not open yet. Try again later.');
    const emailName = body.email.split('@')[0]!;
    const problem = await checkPassword(deps.config, body.password, [emailName, phone]);
    if (problem) throw new HttpError(400, 'weak_password', PASSWORD_MESSAGES[problem], { fields: ['password'], reason: problem });
    const passwordHash = await hashPassword(body.password);

    const user = await deps.db.transaction(async (trx) => {
      // A contact typed by someone who never verified it is freed after 24 hours, so nobody can squat on yours.
      const stale = new Date(Date.now() - UNVERIFIED_HOLD_HOURS * 3600_000);
      if (body.email) {
        await trx('users').whereRaw('email = ?', [body.email]).where({ email_verified: false }).where('created_at', '<', stale).update({ email: null });
      }
      if (phone) {
        await trx('users').where({ phone_number: phone, phone_number_verified: false }).where('created_at', '<', stale).update({ phone_number: null });
      }
      const taken: string[] = [];
      if (await trx('users').whereRaw('email = ?', [body.email]).first('id')) taken.push('email');
      if (await trx('users').where({ phone_number: phone }).first('id')) taken.push('phone');
      if (taken.length) {
        throw new HttpError(409, 'contact_taken', 'This email or phone is already used. Sign in, or use Forgot password.', { fields: taken });
      }
      // The username is made after the email is verified. Until then the profile name is the start of the email.
      const [u] = await trx('users')
        .insert({
          name: emailName.slice(0, 80),
          email: body.email,
          phone_number: phone,
          birth_date: body.birthDate,
          account_stage: 'needs_verification',
        })
        .returning(['id', 'name', 'email', 'phone_number', 'email_verified', 'phone_number_verified', 'birth_date']);
      await trx('user_passwords').insert({ user_id: u.id, hash: passwordHash });
      await trx('user_consents').insert(
        (['terms', 'privacy'] as const).map((key) => ({
          user_id: u.id,
          consent_key: key,
          granted: true,
          policy_version: body.policyVersion,
          given_by_user_id: u.id,
          ip_address: req.ip ?? null,
        })),
      );
      return u;
    });

    const { session, token } = await createSession(deps.db, {
      userId: user.id,
      client,
      deviceId,
      ip: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      fresh: true,
      remember: body.remember,
    });
    await deps.db('users').where({ id: user.id }).update({ last_login_at: new Date() });
    await logLoginEvent(deps.db, req, { userId: user.id, sessionId: session.id, kind: 'sign_up', details: { method: 'password' } });
    const tokens = await issue(deps, res, client, session, token, 'needs_verification', body.remember);
    const verify = await sendContactCode(deps, user, 'email').catch(() => null);
    res.status(201).json({ ...tokens, user: { id: user.id, stage: 'needs_verification', isNew: true }, verify });
  });

  // Sign in with username, email or phone, plus password.
  r.post('/password/sign-in', async (req, res) => {
    const body = z
      .strictObject({
        identifier: z.string().trim().min(3).max(254),
        password: z.string().min(1).max(PASSWORD_MAX),
        remember: z.boolean().default(true),
      })
      .parse(req.body);
    const deviceId = deviceIdOf(req);
    const client = clientOf(req);
    const idKey = sha256(body.identifier.toLowerCase()).toString('base64url');
    await limit(deps, `pw:ip:${req.ip}`, 30, 900);
    const lockTtl = await deps.redis.ttl(`pw:lock:${idKey}`);
    if (lockTtl > 0) throw tooMany(lockTtl, 'Too many wrong tries. Wait a few minutes or reset your password.');
    if (!(await deps.botCheck.verify(req))) throw new HttpError(400, 'bot_check_failed', 'Please try again.');

    let user = await findByIdentifier(deps, body.identifier);
    const stored = user ? await deps.db('user_passwords').where({ user_id: user.id }).first('hash') : undefined;
    const ok = await verifyPassword(stored?.hash, body.password);
    if (!user || !ok) {
      const fails = await hit(deps.redis, `pw:fail:${idKey}`, 10, 900);
      if (!fails.allowed) await deps.redis.set(`pw:lock:${idKey}`, '1', 'EX', 900);
      await logLoginEvent(deps.db, req, { userId: user?.id ?? null, kind: 'password_failed' });
      // One message for "no such account" and "wrong password".
      throw new HttpError(401, 'wrong_credentials', 'The sign-in details are not right.');
    }
    await deps.redis.del(`rl:pw:fail:${idKey}`);

    if (user.status === 'deleted' && user.deletion_requested_at && user.deletion_requested_by === user.id &&
        Date.now() - new Date(user.deletion_requested_at).getTime() < DELETE_UNDO_DAYS * 86400_000) {
      [user] = await deps.db('users').where({ id: user.id })
        .update({ status: 'active', deletion_requested_at: null, deletion_requested_by: null }).returning('*');
      await deps.db('data_requests').where({ user_id: user.id, kind: 'delete', status: 'pending' })
        .update({ status: 'rejected', completed_at: new Date() });
    }
    if (user.status !== 'active') throw new HttpError(403, 'account_unavailable', 'This account cannot sign in.');
    if (user.locked_reason === 'guardian_paused') {
      throw new HttpError(423, 'paused_by_guardian', 'Your parent or guardian has paused this account.');
    }
    if (user.locked_reason) throw new HttpError(423, 'confirmation_required', 'This account needs a check before it can open.');

    const { session, token } = await createSession(deps.db, {
      userId: user.id,
      client,
      deviceId,
      ip: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      fresh: false,
      remember: body.remember,
    });
    const known = await deps.db('sessions').where({ user_id: user.id, device_id: deviceId }).whereNot({ id: session.id }).first('id');
    await deps.db('users').where({ id: user.id }).update({ last_login_at: new Date() });
    await logLoginEvent(deps.db, req, { userId: user.id, sessionId: session.id, kind: 'sign_in', details: { method: 'password', newDevice: !known } });
    if (!known && user.phone_number_verified && user.phone_number) {
      await deps.sms
        .send(user.phone_number, 'Fukweni: kuna aliyeingia kwenye akaunti yako kwenye kifaa kipya. Kama si wewe, badilisha nenosiri sasa.')
        .catch((err) => req.log.error({ err }, 'new device notice failed'));
    }
    const tokens = await issue(deps, res, client, session, token, user.account_stage, body.remember);
    res.json({ ...tokens, user: { id: user.id, stage: user.account_stage } });
  });

  // Verify the phone or email given at sign-up.
  r.post('/verify-contact/request', requireAuth, async (req, res) => {
    const body = z.strictObject({ channel: z.enum(['sms', 'email']).optional() }).parse(req.body ?? {});
    const user = await deps.db('users').where({ id: req.auth!.userId })
      .first('id', 'phone_number', 'email', 'phone_number_verified', 'email_verified');
    const channel = body.channel ?? preferredChannel(deps, user);
    if (!channel) throw new HttpError(400, 'no_contact', 'Add a phone number first.');
    res.status(202).json(await sendContactCode(deps, user, channel));
  });

  r.post('/verify-contact/confirm', requireAuth, async (req, res) => {
    const body = z.strictObject({ requestId: z.string().min(10).max(64), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    await limit(deps, `vc:try:${req.auth!.userId}`, 20, 3600);
    const proved = await checkContactCode(deps, req.auth!.userId, body.requestId, body.code);
    if (!proved) throw new HttpError(400, 'wrong_code', 'The code is wrong or has expired.');
    const user = await deps.db('users').where({ id: req.auth!.userId }).first('id', 'phone_number', 'email', 'birth_date', 'account_stage');
    // The contact must still be the one the code was sent to.
    if ((proved.channel === 'sms' ? user.phone_number : user.email) !== proved.target) {
      throw new HttpError(400, 'wrong_code', 'The code is wrong or has expired.');
    }
    const patch: Record<string, unknown> = proved.channel === 'sms' ? { phone_number_verified: true } : { email_verified: true };
    let stage = user.account_stage;
    if (stage === 'needs_verification') stage = patch.account_stage = stageAfterVerify(user.birth_date);
    const username = await deps.db.transaction(async (trx) => {
      await trx('users').where({ id: user.id }).update(patch);
      return proved.channel === 'email' ? ensureUsername(trx, user.id, user.email) : null;
    });
    await logLoginEvent(deps.db, req, { userId: user.id, sessionId: req.auth!.sessionId, kind: 'contact_verified', details: { channel: proved.channel } });
    res.json({ stage, verified: proved.channel, username: username ?? undefined });
  });

  // Forgot password, step 1: send a 6-digit code to the verified email. Same answer whether or not an account exists.
  r.post('/password/forgot', async (req, res) => {
    const body = z.strictObject({ email: z.email().max(254).toLowerCase() }).parse(req.body);
    await limit(deps, `forgot:ip:${req.ip}`, 10, 3600);
    if (!(await deps.botCheck.verify(req))) throw new HttpError(400, 'bot_check_failed', 'Please try again.');
    const requestId = randomToken(16);
    const reply = { requestId, sentTo: maskEmail(body.email), expiresIn: RESET_CODE_TTL, resendAfter: 60 };
    const user = await deps.db('users').whereRaw('email = ?', [body.email]).where({ email_verified: true }).first();
    if (!user || user.status !== 'active' || !deps.email.enabled) {
      // The reply is the same for every email, so nobody can find out who has an account. In development we say why no code came.
      if (deps.config.NODE_ENV === 'development') {
        devNote('Password reset: no code was sent', !deps.email.enabled ? 'EMAIL_PROVIDER is not "console" in .env.' : !user ? `No account with a VERIFIED email "${body.email}". Sign up first, or verify the email, then try again.` : 'This account is not active.');
      }
      return res.status(202).json(reply);
    }
    const perUser = await hit(deps.redis, `forgot:user:${user.id}`, 5, 3600);
    if (!perUser.allowed) return res.status(202).json(reply);
    const code = generateOtp();
    const pending = { userId: user.id, mac: hmac(deps.config.OTP_PEPPER, `reset:${requestId}:${code}`).toString('base64'), attempts: 0 };
    await deps.redis.set(`pr:${requestId}`, JSON.stringify(pending), 'EX', RESET_CODE_TTL);
    await deps.email
      .send(user.email, 'Your Fukweni password code', `Your Fukweni code to reset your password is ${code}. It expires in 10 minutes. If you did not ask for it, ignore this email.`)
      .catch((err) => req.log.error({ err }, 'reset code failed'));
    await logLoginEvent(deps.db, req, { userId: user.id, kind: 'password_reset_requested', details: { channel: 'email' } });
    res.status(202).json(reply);
  });

  // Forgot password, step 2: check the code. A right code returns a short-lived token for step 3.
  r.post('/password/reset-code', async (req, res) => {
    const body = z.strictObject({ requestId: z.string().min(10).max(64), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    await limit(deps, `resetcode:ip:${req.ip}`, 30, 3600);
    const wrong = new HttpError(400, 'wrong_code', 'The code is wrong or has expired.');
    const key = `pr:${body.requestId}`;
    const raw = await deps.redis.get(key);
    if (!raw) throw wrong;
    const pending = JSON.parse(raw) as { userId: string; mac: string };
    // 5 tries per code, counted atomically, so many guesses sent at once cannot get past the limit.
    if (!(await countTry(deps.redis, key, 5, RESET_CODE_TTL))) throw wrong;
    if (!safeEqual(hmac(deps.config.OTP_PEPPER, `reset:${body.requestId}:${body.code}`), Buffer.from(pending.mac, 'base64'))) throw wrong;
    // Only one request can win the code.
    if ((await deps.redis.del(key)) !== 1) throw wrong;
    const token = randomToken(32);
    await deps.db.transaction(async (trx) => {
      await trx('password_resets').where({ user_id: pending.userId }).whereNull('used_at').update({ used_at: new Date() });
      await trx('password_resets').insert({
        user_id: pending.userId,
        token_hash: sha256(token),
        channel: 'email',
        expires_at: new Date(Date.now() + RESET_TTL_MINUTES * 60_000),
      });
    });
    res.json({ resetToken: token });
  });

  r.post('/password/reset', async (req, res) => {
    const body = z.strictObject({ token: z.string().min(20).max(100), password: z.string().min(1).max(PASSWORD_MAX) }).parse(req.body);
    await limit(deps, `reset:ip:${req.ip}`, 20, 3600);
    const row = await deps.db('password_resets').where({ token_hash: sha256(body.token) }).first();
    if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) {
      throw new HttpError(400, 'reset_invalid', 'This link has expired or was already used. Ask for a new one.');
    }
    const user = await deps.db('users').leftJoin('handles', 'handles.user_id', 'users.id')
      .where('users.id', row.user_id).first('users.id', 'users.name', 'users.email', 'users.phone_number', 'handles.handle');
    const problem = await checkPassword(deps.config, body.password, [user.handle, user.name?.split(' ')[0], user.email?.split('@')[0], user.phone_number]);
    if (problem) throw new HttpError(400, 'weak_password', PASSWORD_MESSAGES[problem], { fields: ['password'], reason: problem });
    const passwordHash = await hashPassword(body.password);
    const used = await deps.db.transaction(async (trx) => {
      const n = await trx('password_resets').where({ id: row.id }).whereNull('used_at').update({ used_at: new Date() });
      if (n !== 1) return false;
      await trx('user_passwords').insert({ user_id: user.id, hash: passwordHash, changed_at: new Date() })
        .onConflict('user_id').merge();
      return true;
    });
    if (!used) throw new HttpError(400, 'reset_invalid', 'This link has expired or was already used. Ask for a new one.');
    await revokeSessions(deps.db, deps.redis, { userId: user.id }, 'password_reset');
    await logLoginEvent(deps.db, req as Request, { userId: user.id, kind: 'password_reset' });
    res.json({ message: 'Your password was changed. Sign in with the new password.' });
  });

  return r;
}
