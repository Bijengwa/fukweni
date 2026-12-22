import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { hit } from '../auth/rateLimit.js';
import { requireActive } from '../auth/middleware.js';
import { requireUnitPermission } from '../authz/permissions.js';
import { ADULT_AGE, ageInYears } from '../me/age.js';
import { toIsoDate } from '../me/dates.js';

/**
 * Church attendance. The rules (also in docs/legal/privacy.md; change both together):
 * - The phone's place is read once, when the person taps Check in. It is compared here and then forgotten:
 *   it is never saved and never written to a log. We keep only: this person, this service, the time, how.
 * - Going to church shows a person's faith, which is sensitive data. So nothing is saved without a clear yes.
 *   Under 18, that yes must come from the approved parent or guardian.
 * - Leaders see a name only if the person agreed to share it. Otherwise they see a number.
 */
const uuid = z.uuid();
type Row = Record<string, any>;

/** The first policy version that explains attendance. A yes given to an older text does not count. */
export const ATTENDANCE_POLICY = '1.2.0';
/** A service nobody ended stops taking check-ins after this long. */
const MAX_SERVICE_HOURS = 12;
/** GPS is never exact. We forgive this many metres of error, and refuse a reading worse than MAX_ACCURACY_M. */
const SLACK_M = 50;
const MAX_ACCURACY_M = 150;
/** An usher may still confirm people for a day after the service. */
const CONFIRM_HOURS = 24;

export function atLeastVersion(version: string, min: string): boolean {
  const parse = (v: string) => (/^\d+\.\d+\.\d+$/.test(v) ? v.split('.').map(Number) : null);
  const a = parse(version);
  const b = parse(min)!;
  if (!a) return false;
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
}

const KEYS = ['gps_attendance', 'religious_data', 'share_attendance_with_leaders'] as const;
type Key = (typeof KEYS)[number];
type Answers = Record<Key, boolean>;

/** What each person agreed to, counting only answers from the right person (the parent, for under-18s). */
export async function attendanceConsents(deps: Deps, userIds: string[]): Promise<Map<string, Answers & { isTeen: boolean }>> {
  const out = new Map<string, Answers & { isTeen: boolean }>();
  if (userIds.length === 0) return out;
  const [users, rows, links] = await Promise.all([
    deps.db('users').whereIn('id', userIds).select('id', 'birth_date'),
    deps.db('user_consents').distinctOn(['user_id', 'consent_key']).whereIn('user_id', userIds).whereIn('consent_key', [...KEYS])
      .orderBy([{ column: 'user_id' }, { column: 'consent_key' }, { column: 'created_at', order: 'desc' }, { column: 'id', order: 'desc' }])
      .select('user_id', 'consent_key', 'granted', 'policy_version', 'given_by_user_id'),
    deps.db('guardian_links').whereIn('teen_user_id', userIds).where({ status: 'approved' }).select('teen_user_id', 'guardian_user_id'),
  ]);
  for (const u of users as Row[]) {
    const isTeen = !u.birth_date || ageInYears(toIsoDate(u.birth_date)) < ADULT_AGE;
    const yes = (key: Key) => (rows as Row[]).some((r) => r.user_id === u.id && r.consent_key === key && r.granted
      && atLeastVersion(r.policy_version, ATTENDANCE_POLICY)
      && (isTeen ? (links as Row[]).some((l) => l.teen_user_id === u.id && l.guardian_user_id === r.given_by_user_id) : r.given_by_user_id === u.id));
    out.set(u.id, { isTeen, gps_attendance: yes('gps_attendance'), religious_data: yes('religious_data'), share_attendance_with_leaders: yes('share_attendance_with_leaders') });
  }
  return out;
}

const openSince = () => new Date(Date.now() - MAX_SERVICE_HOURS * 3600_000);
const mineShape = (a: Row | undefined) => (a ? { id: a.id, method: a.method, counted: a.counted, at: a.created_at } : null);

export function attendanceRoutes(deps: Deps): Router {
  const r = Router();
  const churchOf = (req: { params: unknown }) => (req.params as Record<string, string>).id;
  const need = (permission: string) => requireUnitPermission(deps, permission, churchOf);

  async function limit(key: string, max: number, seconds: number) {
    const x = await hit(deps.redis, key, max, seconds);
    if (!x.allowed) throw new HttpError(429, 'too_many_requests', 'Too many tries. Try again later.', { retryAfter: x.retryAfter });
  }
  async function may(userId: string, unitId: string, permission: string): Promise<boolean> {
    return !!(await deps.db.raw('SELECT has_permission(?, ?, ?) AS ok', [userId, unitId, permission])).rows[0]?.ok;
  }
  const openService = (churchId: string): Promise<Row | undefined> =>
    deps.db('services').where({ church_id: churchId }).whereNull('ended_at').andWhere('started_at', '>', openSince()).first('id', 'name', 'started_at');

  // ---- the member's side ----

  /** The attendance card: my churches, the service running now, and whether I am checked in. */
  r.get('/attendance/now', requireActive, async (req, res) => {
    const me = req.auth!.userId;
    const churches: Row[] = await deps.db('memberships as m').join('units as u', 'u.id', 'm.unit_id')
      .leftJoin('church_details as d', 'd.unit_id', 'u.id')
      .where({ 'm.user_id': me, 'm.status': 'active' }).whereIn('u.kind', ['church', 'branch']).whereNull('u.deleted_at')
      .orderBy([{ column: 'm.is_primary', order: 'desc' }, { column: 'u.name' }]).limit(10)
      .select('u.id', 'u.name', deps.db.raw('d.location IS NOT NULL AS has_place'));
    const ids = churches.map((c) => c.id);
    const [services, schedules, consents]: [Row[], Row[], Awaited<ReturnType<typeof attendanceConsents>>] = await Promise.all([
      deps.db('services').whereIn('church_id', ids).whereNull('ended_at').andWhere('started_at', '>', openSince()).select('id', 'church_id', 'name', 'started_at'),
      deps.db('service_schedules').whereIn('church_id', ids).where({ is_active: true }).orderBy(['weekday', 'start_time']).select('church_id', 'weekday', 'name', 'start_time'),
      attendanceConsents(deps, [me]),
    ]);
    const mine: Row[] = await deps.db('attendance').where({ user_id: me }).whereIn('service_id', services.map((s) => s.id)).select('id', 'service_id', 'method', 'counted', 'created_at');
    const c = consents.get(me)!;
    res.json({
      consents: { gps: c.gps_attendance && c.religious_data, record: c.religious_data, share: c.share_attendance_with_leaders },
      needsParent: c.isTeen && !c.religious_data,
      isTeen: c.isTeen,
      churches: churches.map((ch) => {
        const s = services.find((x) => x.church_id === ch.id);
        return {
          id: ch.id, name: ch.name, hasPlace: !!ch.has_place,
          service: s ? { id: s.id, name: s.name, startedAt: s.started_at } : null,
          mine: s ? mineShape(mine.find((a) => a.service_id === s.id)) : null,
          schedule: schedules.filter((x) => x.church_id === ch.id).map((x) => ({ weekday: x.weekday, name: x.name, start: String(x.start_time).slice(0, 5) })),
        };
      }),
    });
  });

  /**
   * Check in. "gps": one reading, compared with the church's place, then forgotten. "self": no location at all;
   * it waits until an usher says yes, so refusing location never shuts anyone out.
   */
  r.post('/services/:serviceId/check-in', requireActive, async (req, res) => {
    const me = req.auth!.userId;
    const serviceId = uuid.parse((req.params as Record<string, string>).serviceId);
    const body = z.discriminatedUnion('method', [
      z.strictObject({ method: z.literal('gps'), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100_000), mocked: z.boolean().default(false) }),
      z.strictObject({ method: z.literal('self') }),
    ]).parse(req.body);
    await limit(`attendance:in:${me}`, 20, 3600);
    const service: Row | undefined = await deps.db('services').where({ id: serviceId }).first('id', 'church_id', 'started_at', 'ended_at');
    // Not a member and no such service look the same, so nobody can probe which services are running.
    const member = service && (await deps.db('memberships').where({ user_id: me, unit_id: service.church_id, status: 'active' }).first('id'));
    if (!service || !member) throw new HttpError(404, 'not_found', 'This service is not available.');
    if (service.ended_at || new Date(service.started_at) < openSince()) throw new HttpError(409, 'service_ended', 'This service has ended.');

    const c = (await attendanceConsents(deps, [me])).get(me)!;
    if (!c.religious_data || (body.method === 'gps' && !c.gps_attendance)) {
      if (c.isTeen) throw new HttpError(403, 'parent_required', 'A parent or guardian must approve this.');
      throw new HttpError(403, 'consent_required', 'Read the attendance notice and agree first.');
    }

    const have: Row | undefined = await deps.db('attendance').where({ service_id: serviceId, user_id: me }).first();
    if (have?.counted) return void res.json({ attendance: mineShape(have) });

    if (body.method === 'gps') {
      if (body.mocked) throw new HttpError(422, 'fake_location', 'Your phone is using a made-up location. Turn that off, or ask an usher.');
      if (body.accuracy > MAX_ACCURACY_M) throw new HttpError(422, 'weak_signal', 'The location signal is weak. Go near a window or outside and try again.');
      const near = await deps.db('church_details').where({ unit_id: service.church_id }).first(
        deps.db.raw('location IS NOT NULL AS has_place'),
        deps.db.raw('ST_DWithin(location, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography, geofence_radius_m + ?) AS inside', [body.lng, body.lat, Math.min(body.accuracy, SLACK_M)]),
      );
      if (!near?.has_place) throw new HttpError(409, 'no_place', 'This church has not set its place yet. Ask an usher.');
      if (!near.inside) throw new HttpError(422, 'outside', 'You do not seem to be at church yet.');
    } else if (have) return void res.json({ attendance: mineShape(have) });

    const row = { method: body.method, counted: body.method === 'gps', recorded_by: null };
    if (have) await deps.db('attendance').where({ id: have.id }).update(row);
    else await deps.db('attendance').insert({ ...row, service_id: serviceId, user_id: me }).onConflict(deps.db.raw('(service_id, user_id) WHERE user_id IS NOT NULL')).ignore();
    res.status(201).json({ attendance: mineShape(await deps.db('attendance').where({ service_id: serviceId, user_id: me }).first()) });
  });

  /** Everything we hold about my attendance. */
  r.get('/attendance/mine', requireActive, async (req, res) => {
    const offset = z.coerce.number().int().min(0).max(5000).default(0).parse(req.query.offset);
    const rows: Row[] = await deps.db('attendance as a').join('services as s', 's.id', 'a.service_id').join('units as u', 'u.id', 's.church_id')
      .where('a.user_id', req.auth!.userId).orderBy('a.created_at', 'desc').orderBy('a.id').limit(31).offset(offset)
      .select('a.id', 'a.method', 'a.counted', 'a.created_at', 's.name as service', 'u.name as church');
    res.json({ items: rows.slice(0, 30).map((a) => ({ ...mineShape(a), service: a.service, church: a.church })), next: rows.length > 30 ? offset + 30 : null });
  });
  r.delete('/attendance/mine', requireActive, async (req, res) => {
    const deleted = await deps.db('attendance').where({ user_id: req.auth!.userId }).delete();
    res.json({ deleted });
  });
  r.delete('/attendance/mine/:recordId', requireActive, async (req, res) => {
    const n = await deps.db('attendance').where({ id: uuid.parse((req.params as Record<string, string>).recordId), user_id: req.auth!.userId }).delete();
    if (!n) throw new HttpError(404, 'not_found', 'This record is not available.');
    res.status(204).end();
  });

  // ---- the usher's and leader's side ----

  /** Who sees what: an usher runs the service and confirms people; a leader with reports sees the same list without the waiting names. */
  async function leaderAccess(req: Request) {
    const id = uuid.safeParse(churchOf(req));
    if (!id.success) throw new HttpError(403, 'forbidden', 'You cannot do this.');
    const me = req.auth!.userId;
    const [run, record, reports] = await Promise.all([may(me, id.data, 'services.run'), may(me, id.data, 'attendance.record'), may(me, id.data, 'reports.view')]);
    if (!run && !record && !reports) throw new HttpError(403, 'forbidden', 'You cannot do this.');
    return { id: id.data, run, record, reports };
  }
  const counts = async (serviceIds: string[]): Promise<Map<string, { gps: number; usher: number; waiting: number }>> => {
    const rows: Row[] = serviceIds.length ? await deps.db('attendance').whereIn('service_id', serviceIds).groupBy('service_id').select('service_id',
      deps.db.raw(`count(*) FILTER (WHERE counted AND method = 'gps')::int AS gps`),
      deps.db.raw(`count(*) FILTER (WHERE counted AND method <> 'gps')::int AS usher`),
      deps.db.raw('count(*) FILTER (WHERE NOT counted)::int AS waiting')) : [];
    return new Map(rows.map((x) => [x.service_id, { gps: x.gps, usher: x.usher, waiting: x.waiting }]));
  };

  r.get('/churches/:id/services', requireActive, async (req, res) => {
    const a = await leaderAccess(req);
    const [open, past, details] = await Promise.all([
      openService(a.id),
      deps.db('services').where({ church_id: a.id }).whereNotNull('ended_at').orderBy('started_at', 'desc').limit(6).select('id', 'name', 'started_at', 'ended_at') as Promise<Row[]>,
      deps.db('church_details').where({ unit_id: a.id }).first(deps.db.raw('location IS NOT NULL AS has_place')),
    ]);
    const n = await counts([...(open ? [open.id] : []), ...past.map((p) => p.id)]);
    const zero = { gps: 0, usher: 0, waiting: 0 };
    const shape = (s: Row) => ({ id: s.id, name: s.name, startedAt: s.started_at, endedAt: s.ended_at ?? null, ...(n.get(s.id) ?? zero) });
    res.json({ canRun: a.run, canConfirm: a.record, hasPlace: !!details?.has_place, open: open ? shape(open) : null, past: past.map(shape) });
  });

  r.post('/churches/:id/services', need('services.run'), async (req, res) => {
    const id = uuid.parse(churchOf(req));
    const { name } = z.strictObject({ name: z.string().trim().min(2).max(80) }).parse(req.body);
    await limit(`attendance:run:${id}`, 20, 86400);
    // A service somebody forgot to end must not block the next one.
    await deps.db('services').where({ church_id: id }).whereNull('ended_at').andWhere('started_at', '<=', openSince())
      .update({ ended_at: deps.db.raw(`started_at + interval '${MAX_SERVICE_HOURS} hours'`) });
    let service: Row | undefined;
    try {
      [service] = await deps.db('services').insert({ church_id: id, name, started_at: new Date(), started_by: req.auth!.userId }).returning(['id', 'name', 'started_at']);
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'already_running', 'A service is already running.');
      throw err;
    }
    await audit(deps.db, req, { actorUserId: req.auth!.userId, action: 'church.service.start', targetType: 'unit', targetId: id, details: { service: service!.id } });
    res.status(201).json({ service: { id: service!.id, name: service!.name, startedAt: service!.started_at } });
  });

  r.post('/churches/:id/services/:serviceId/end', need('services.run'), async (req, res) => {
    const id = uuid.parse(churchOf(req));
    const serviceId = uuid.parse((req.params as Record<string, string>).serviceId);
    const n = await deps.db('services').where({ id: serviceId, church_id: id }).whereNull('ended_at').update({ ended_at: deps.db.fn.now(), ended_by: req.auth!.userId });
    if (!n) throw new HttpError(409, 'not_running', 'This service has already ended.');
    await audit(deps.db, req, { actorUserId: req.auth!.userId, action: 'church.service.end', targetType: 'unit', targetId: id, details: { service: serviceId } });
    res.json({ ok: true });
  });

  /** Names of people who agreed to share, and a number for everyone else. Waiting names go only to people who can confirm them. */
  r.get('/churches/:id/services/:serviceId/people', requireActive, async (req, res) => {
    const a = await leaderAccess(req);
    if (!a.record && !a.reports) throw new HttpError(403, 'forbidden', 'You cannot do this.');
    const serviceId = uuid.parse((req.params as Record<string, string>).serviceId);
    if (!(await deps.db('services').where({ id: serviceId, church_id: a.id }).first('id'))) throw new HttpError(404, 'not_found', 'This service is not available.');
    const rows: Row[] = await deps.db('attendance as a').join('users as u', 'u.id', 'a.user_id').leftJoin('handles as h', 'h.user_id', 'u.id')
      .where('a.service_id', serviceId).orderBy('a.created_at').limit(2000)
      .select('a.user_id', 'a.method', 'a.counted', 'a.created_at', 'u.name', 'h.handle');
    const consents = await attendanceConsents(deps, rows.map((x) => x.user_id));
    const shape = (x: Row) => ({ userId: x.user_id, name: x.name, username: x.handle, method: x.method, at: x.created_at });
    const counted = rows.filter((x) => x.counted);
    const shared = counted.filter((x) => consents.get(x.user_id)?.share_attendance_with_leaders);
    res.json({
      total: counted.length,
      people: shared.map(shape),
      hidden: counted.length - shared.length,
      waiting: a.record ? rows.filter((x) => !x.counted).map(shape) : [],
    });
  });

  r.post('/churches/:id/services/:serviceId/people/:userId/confirm', need('attendance.record'), async (req, res) => {
    const p = req.params as Record<string, string>;
    const id = uuid.parse(p.id);
    const serviceId = uuid.parse(p.serviceId);
    const userId = uuid.parse(p.userId);
    if (userId === req.auth!.userId) throw new HttpError(403, 'not_yourself', 'Another usher must confirm you.');
    const s: Row | undefined = await deps.db('services').where({ id: serviceId, church_id: id }).first('id', 'ended_at');
    if (!s) throw new HttpError(404, 'not_found', 'This service is not available.');
    if (s.ended_at && Date.now() - new Date(s.ended_at).getTime() > CONFIRM_HOURS * 3600_000) throw new HttpError(409, 'too_late', 'It is too late to change this service.');
    const n = await deps.db('attendance').where({ service_id: serviceId, user_id: userId, counted: false }).update({ counted: true, method: 'usher', recorded_by: req.auth!.userId });
    if (!n) throw new HttpError(404, 'not_found', 'This person is not waiting.');
    await audit(deps.db, req, { actorUserId: req.auth!.userId, action: 'church.attendance.confirm', targetType: 'unit', targetId: id, details: { service: serviceId, userId } });
    res.json({ ok: true });
  });

  /** The church's own place (the building, not a person). Set by standing in the church and tapping once. */
  r.put('/churches/:id/place', need('services.run'), async (req, res) => {
    const id = uuid.parse(churchOf(req));
    const b = z.strictObject({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100_000) }).parse(req.body);
    if (b.accuracy > SLACK_M) throw new HttpError(422, 'weak_signal', 'The location signal is weak. Go outside near the church and try again.');
    await limit(`attendance:place:${id}`, 5, 86400);
    const location = deps.db.raw('ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography', [b.lng, b.lat]);
    await deps.db('church_details').insert({ unit_id: id, location }).onConflict('unit_id').merge({ location });
    await audit(deps.db, req, { actorUserId: req.auth!.userId, action: 'church.place', targetType: 'unit', targetId: id });
    res.json({ ok: true });
  });

  return r;
}
