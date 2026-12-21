import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { hit } from '../auth/rateLimit.js';
import { requireActive } from '../auth/middleware.js';
import { ADULT_AGE, ageInYears } from '../me/age.js';
import { toIsoDate } from '../me/dates.js';

const PAGE = 20;
const uuid = z.string().uuid();
type Row = Record<string, any>;

/** Churches anyone may see: public, not removed. */
function visibleChurches(deps: Deps) {
  return deps.db('units')
    .leftJoin('church_details', 'church_details.unit_id', 'units.id')
    .leftJoin('traditions', 'traditions.id', 'units.tradition_id')
    .leftJoin('handles', 'handles.unit_id', 'units.id')
    .whereIn('units.kind', ['church', 'branch'])
    .whereNull('units.deleted_at')
    .where('units.visibility', 'public')
    .whereNotIn('units.verification_status', ['rejected', 'removed']);
}

const COLUMNS = [
  'units.id', 'units.name', 'units.short_name', 'units.bio', 'units.photo', 'units.cover_image', 'units.phone', 'units.email', 'units.website',
  'units.verification_status', 'handles.handle', 'traditions.name_en as tradition_en', 'traditions.name_sw as tradition_sw',
  'church_details.address', 'church_details.region', 'church_details.district', 'church_details.ward', 'church_details.languages', 'church_details.founded_year',
];

function shape(row: Row, extra: Row = {}) {
  return {
    id: row.id,
    name: row.name,
    shortName: row.short_name,
    handle: row.handle,
    bio: row.bio,
    photo: row.photo,
    cover: row.cover_image,
    verified: row.verification_status === 'verified',
    tradition: row.tradition_en ? { en: row.tradition_en, sw: row.tradition_sw } : null,
    address: row.address,
    region: row.region,
    district: row.district,
    ward: row.ward,
    languages: row.languages ?? [],
    founded: row.founded_year,
    phone: row.phone,
    email: row.email,
    website: row.website,
    ...extra,
  };
}

export function churchRoutes(deps: Deps): Router {
  const r = Router();

  // Find churches. q = name/place text, region = government region, lat+lng = nearest first. Open to everyone.
  r.get('/churches', async (req, res) => {
    const q = z.object({
      q: z.string().trim().max(80).optional(),
      region: z.string().trim().max(60).optional(),
      lat: z.coerce.number().min(-90).max(90).optional(),
      lng: z.coerce.number().min(-180).max(180).optional(),
      offset: z.coerce.number().int().min(0).max(2000).default(0),
    }).parse(req.query);
    if ((q.lat === undefined) !== (q.lng === undefined)) throw new HttpError(400, 'bad_place', 'Send both lat and lng.');
    const query = visibleChurches(deps).select(COLUMNS).limit(PAGE + 1).offset(q.offset);
    if (q.region) query.whereRaw('lower(church_details.region) = lower(?)', [q.region]);
    if (q.q) {
      const like = `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      query.where((b) => b.whereILike('units.name', like).orWhereILike('church_details.address', like).orWhereILike('church_details.ward', like).orWhereILike('church_details.district', like));
    }
    if (q.lat !== undefined && q.lng !== undefined) {
      const pt = deps.db.raw('ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography', [q.lng, q.lat]);
      query.select(deps.db.raw('ST_Distance(church_details.location, ?) as distance_m', [pt]));
      query.orderByRaw('church_details.location IS NULL, church_details.location <-> ?', [pt]);
    } else {
      query.orderBy([{ column: 'units.name', order: 'asc' }, { column: 'units.id', order: 'asc' }]);
    }
    const rows: Row[] = await query;
    const page = rows.slice(0, PAGE);
    res.json({
      churches: page.map((c) => shape(c, { distanceKm: c.distance_m == null ? null : Math.round(Number(c.distance_m) / 100) / 10 })),
      next: rows.length > PAGE ? q.offset + PAGE : null,
    });
  });

  r.get('/churches/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const row: Row | undefined = await visibleChurches(deps).where('units.id', id).first(COLUMNS);
    if (!row) throw new HttpError(404, 'not_found', 'This church is not available.');
    const [followers, members, schedules, posts] = await Promise.all([
      deps.db('follows').where({ followed_unit_id: id }).count<{ count: string }[]>('follower_id'),
      deps.db('memberships').where({ unit_id: id, status: 'active' }).count<{ count: string }[]>('id'),
      deps.db('service_schedules').where({ church_id: id, is_active: true }).orderBy(['weekday', 'start_time']).select('id', 'weekday', 'name', 'start_time', 'end_time', 'language'),
      deps.db('posts').where({ as_unit_id: id, status: 'published', visibility: 'public' }).whereNull('deleted_at')
        .orderBy('published_at', 'desc').limit(10).select('id', 'kind', 'title', 'body', 'published_at', 'reaction_count', 'comment_count'),
    ]);
    let following = false;
    let membership: string | null = null;
    if (req.auth) {
      following = !!(await deps.db('follows').where({ follower_id: req.auth.userId, followed_unit_id: id }).first('follower_id'));
      membership = (await deps.db('memberships').where({ user_id: req.auth.userId, unit_id: id }).first('status'))?.status ?? null;
    }
    res.json({
      church: shape(row, {
        followers: Number(followers[0]?.count ?? 0),
        members: Number(members[0]?.count ?? 0),
        following,
        membership: membership === 'active' || membership === 'pending' ? membership : null,
        schedule: schedules.map((s: Row) => ({ id: s.id, weekday: s.weekday, name: s.name, start: String(s.start_time).slice(0, 5), end: s.end_time ? String(s.end_time).slice(0, 5) : null, language: s.language })),
        posts: posts.map((p: Row) => ({ id: p.id, kind: p.kind, title: p.title, body: p.body, at: p.published_at, amens: p.reaction_count, comments: p.comment_count })),
      }),
    });
  });

  async function rate(userId: string) {
    const x = await hit(deps.redis, `church:act:${userId}`, 30, 3600);
    if (!x.allowed) throw new HttpError(429, 'too_many_requests', 'Too many tries. Try again later.', { retryAfter: x.retryAfter });
  }

  async function mustExist(id: string) {
    const row = await visibleChurches(deps).where('units.id', id).first('units.id');
    if (!row) throw new HttpError(404, 'not_found', 'This church is not available.');
  }

  r.put('/churches/:id/follow', requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    await rate(req.auth!.userId);
    await mustExist(id);
    await deps.db('follows').insert({ follower_id: req.auth!.userId, followed_unit_id: id }).onConflict(deps.db.raw('(follower_id, followed_unit_id) WHERE followed_unit_id IS NOT NULL')).ignore();
    res.json({ following: true });
  });

  r.delete('/churches/:id/follow', requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    await deps.db('follows').where({ follower_id: req.auth!.userId, followed_unit_id: id }).delete();
    res.json({ following: false });
  });

  // Ask to join. The church leaders approve it (church tools come later), so this only makes a pending request.
  r.post('/churches/:id/join', requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    await rate(req.auth!.userId);
    await mustExist(id);
    const user = await deps.db('users').where({ id: req.auth!.userId }).first('birth_date');
    if (!user || ageInYears(toIsoDate(user.birth_date)) < ADULT_AGE) throw new HttpError(403, 'adults_only', 'Joining a church needs a grown-up account for now.');
    const have = await deps.db('memberships').where({ user_id: req.auth!.userId, unit_id: id }).first('id', 'status');
    if (have && (have.status === 'active' || have.status === 'pending')) return void res.json({ membership: have.status });
    if (have?.status === 'removed') throw new HttpError(403, 'not_allowed', 'You cannot ask to join this church.');
    if (have) await deps.db('memberships').where({ id: have.id }).update({ status: 'pending', left_at: null });
    else await deps.db('memberships').insert({ user_id: req.auth!.userId, unit_id: id, status: 'pending' });
    res.status(202).json({ membership: 'pending' });
  });

  r.delete('/churches/:id/join', requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    await deps.db('memberships').where({ user_id: req.auth!.userId, unit_id: id }).whereIn('status', ['pending', 'active'])
      .update({ status: 'left', left_at: deps.db.fn.now(), is_primary: false });
    res.json({ membership: null });
  });

  return r;
}
