import { Router } from 'express';
import { z } from 'zod';
import { notify } from '../notifications/notify.js';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { hit } from '../auth/rateLimit.js';
import { requireActive } from '../auth/middleware.js';
import { requireUnitPermission } from '../authz/permissions.js';

const uuid = z.string().uuid();
const VERSE = z.string().regex(/^[A-Z0-9]{3}\.\d{1,3}\.\d{1,3}(-[A-Z0-9]{3}\.\d{1,3}\.\d{1,3})?$/);
const CHURCH_KINDS = ['text', 'announcement', 'event', 'celebration', 'condolence', 'devotion'] as const;
// Only YouTube links for sermon video for now. Uploading files stays off until the malware check is built.
const YOUTUBE = /^https:\/\/(www\.)?(youtube\.com\/(watch\?v=|live\/|embed\/)|youtu\.be\/)[\w-]{6,}([&?][\w=&%.-]*)?$/;
const SHOWN = ['members.manage', 'members.view', 'post.as_unit', 'sermons.publish', 'events.manage', 'reports.view', 'services.run', 'attendance.record'];

/** Tools for church leaders. Every route checks the person's office on THIS church, so a leader of one church can do nothing at another. */
export function churchToolsRoutes(deps: Deps): Router {
  const r = Router();
  const idOf = (req: { params: unknown }) => (req.params as Record<string, string>).id;
  const need = (permission: string) => requireUnitPermission(deps, permission, idOf);

  async function limit(key: string, max: number, seconds: number) {
    const x = await hit(deps.redis, key, max, seconds);
    if (!x.allowed) throw new HttpError(429, 'too_many_requests', 'Too many tries. Try again later.', { retryAfter: x.retryAfter });
  }

  // What can I do at this church? The app shows the "Manage" row only if this is not empty.
  r.get('/churches/:id/my-access', requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const out: string[] = [];
    for (const key of SHOWN) {
      const row = await deps.db.raw('SELECT has_permission(?, ?, ?) AS ok', [req.auth!.userId, id, key]);
      if (row.rows[0]?.ok) out.push(key);
    }
    res.json({ permissions: out });
  });

  r.get('/churches/:id/overview', need('reports.view'), async (req, res) => {
    const id = uuid.parse(req.params.id);
    const count = async (q: Promise<{ count: string }[]>) => Number((await q)[0]?.count ?? 0);
    const [members, pending, followers, posts, sermons] = await Promise.all([
      count(deps.db('memberships').where({ unit_id: id, status: 'active' }).count<{ count: string }[]>('id')),
      count(deps.db('memberships').where({ unit_id: id, status: 'pending' }).count<{ count: string }[]>('id')),
      count(deps.db('follows').where({ followed_unit_id: id }).count<{ count: string }[]>('follower_id')),
      count(deps.db('posts').where({ as_unit_id: id, status: 'published' }).whereNull('deleted_at').count<{ count: string }[]>('id')),
      count(deps.db('sermons').where({ unit_id: id, status: 'published' }).count<{ count: string }[]>('id')),
    ]);
    res.json({ members, pending, followers, posts, sermons });
  });

  // People waiting to join, and the member list.
  r.get('/churches/:id/members', need('members.view'), async (req, res) => {
    const id = uuid.parse(req.params.id);
    const status = z.enum(['pending', 'active']).default('pending').parse(req.query.status);
    const rows = await deps.db('memberships')
      .join('users', 'users.id', 'memberships.user_id')
      .leftJoin('handles', 'handles.user_id', 'users.id')
      .where({ 'memberships.unit_id': id, 'memberships.status': status })
      .orderBy('memberships.joined_at', 'desc').limit(100)
      .select('memberships.user_id', 'memberships.joined_at', 'users.name', 'handles.handle');
    res.json({ members: rows.map((m) => ({ userId: m.user_id, name: m.name, username: m.handle, since: m.joined_at })) });
  });

  r.post('/churches/:id/members/:userId/:action', need('members.manage'), async (req, res) => {
    const id = uuid.parse(req.params.id);
    const userId = uuid.parse(req.params.userId);
    const action = z.enum(['approve', 'reject', 'remove']).parse(req.params.action);
    await limit(`church:manage:${req.auth!.userId}`, 120, 3600);
    const have = await deps.db('memberships').where({ unit_id: id, user_id: userId }).first('id', 'status');
    if (!have) throw new HttpError(404, 'not_found', 'This person is not in the list.');
    if (action === 'approve') {
      if (have.status !== 'pending') throw new HttpError(409, 'not_pending', 'This request was already answered.');
      await deps.db('memberships').where({ id: have.id }).update({ status: 'active', approved_by: req.auth!.userId, joined_at: deps.db.fn.now() });
    } else if (action === 'reject') {
      if (have.status !== 'pending') throw new HttpError(409, 'not_pending', 'This request was already answered.');
      await deps.db('memberships').where({ id: have.id }).update({ status: 'left', left_at: deps.db.fn.now() });
    } else {
      if (have.status !== 'active') throw new HttpError(409, 'not_active', 'This person is not a member.');
      await deps.db('memberships').where({ id: have.id }).update({ status: 'removed', left_at: deps.db.fn.now(), is_primary: false });
    }
    if (action === 'approve' || action === 'reject') {
      const unit = await deps.db('units').where({ id }).first('name');
      await notify(deps.db, { userId, kind: action === 'approve' ? 'join_approved' : 'join_declined', actorUnitId: id, targetType: 'unit', targetId: id, name: unit?.name });
    }
    await audit(deps.db, req, { actorUserId: req.auth!.userId, action: `church.member.${action}`, targetType: 'unit', targetId: id, details: { userId } });
    res.json({ ok: true });
  });

  // Post as the church. Notices, events, celebrations, condolences. Public for now.
  r.post('/churches/:id/posts', need('post.as_unit'), async (req, res) => {
    const id = uuid.parse(req.params.id);
    const body = z.strictObject({
      kind: z.enum(CHURCH_KINDS).default('announcement'),
      title: z.string().trim().max(120).optional(),
      body: z.string().trim().min(2).max(3000),
      verses: z.array(VERSE).max(5).default([]),
    }).parse(req.body);
    if (body.kind === 'event' && !(await deps.db.raw('SELECT has_permission(?, ?, ?) AS ok', [req.auth!.userId, id, 'events.manage'])).rows[0]?.ok) {
      throw new HttpError(403, 'forbidden', 'You cannot do this.');
    }
    await limit(`church:post:${id}`, 30, 86400);
    const [post] = await deps.db('posts').insert({
      author_user_id: req.auth!.userId, as_unit_id: id, kind: body.kind, title: body.title || null, body: body.body,
      scripture_refs: body.verses, visibility: 'public', status: 'published', published_at: new Date(),
    }).returning('id');
    await audit(deps.db, req, { actorUserId: req.auth!.userId, action: 'church.post', targetType: 'post', targetId: post.id, details: { unit: id, kind: body.kind } });
    res.status(201).json({ id: post.id });
  });

  // Publish a sermon. It shows in the feed as a sermon post of the church.
  r.post('/churches/:id/sermons', need('sermons.publish'), async (req, res) => {
    const id = uuid.parse(req.params.id);
    const b = z.strictObject({
      title: z.string().trim().min(3).max(120),
      preacher: z.string().trim().min(2).max(80),
      preachedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      scripture: VERSE.optional(),
      summary: z.string().trim().max(2000).optional(),
      keyPoints: z.array(z.string().trim().min(2).max(300)).max(8).default([]),
      action: z.string().trim().max(500).optional(),
      prayer: z.string().trim().max(1000).optional(),
      videoUrl: z.string().trim().regex(YOUTUBE, 'Use a YouTube link that starts with https://').optional(),
    }).parse(req.body);
    if (Number.isNaN(Date.parse(b.preachedOn))) throw new HttpError(400, 'bad_date', 'Check the date.');
    await limit(`church:sermon:${id}`, 10, 86400);
    const out = await deps.db.transaction(async (trx) => {
      const [post] = await trx('posts').insert({
        author_user_id: req.auth!.userId, as_unit_id: id, kind: 'sermon', title: b.title, body: b.summary ?? null,
        scripture_refs: b.scripture ? [b.scripture] : [], visibility: 'public', status: 'published', published_at: new Date(),
      }).returning('id');
      await trx('sermons').insert({
        post_id: post.id, unit_id: id, title: b.title, preacher_name: b.preacher, preached_on: b.preachedOn,
        main_scripture: b.scripture ?? null, summary: b.summary ?? null, key_points: JSON.stringify(b.keyPoints.map((p) => ({ point: p, verses: [] }))),
        action_this_week: b.action ?? null, prayer: b.prayer ?? null, video_url: b.videoUrl ?? null,
        status: 'published', written_by: req.auth!.userId, approved_by: req.auth!.userId, approved_at: new Date(),
      });
      return post.id as string;
    });
    await audit(deps.db, req, { actorUserId: req.auth!.userId, action: 'church.sermon', targetType: 'post', targetId: out, details: { unit: id } });
    res.status(201).json({ id: out });
  });

  return r;
}
