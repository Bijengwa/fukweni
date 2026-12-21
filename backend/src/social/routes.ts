import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { hit } from '../auth/rateLimit.js';
import { requireActive, requireAuth } from '../auth/middleware.js';
import { ADULT_AGE, ageInYears } from '../me/age.js';
import { toIsoDate } from '../me/dates.js';
import { notify } from '../notifications/notify.js';

// What an ordinary adult can post. Church-only kinds (sermon, announcement, event) come with the church tools.
const PERSON_KINDS = ['text', 'photo', 'testimony', 'prayer_request', 'devotion'] as const;
const PAGE = 20;
const uuid = z.string().uuid();

async function limit(deps: Deps, key: string, max: number, windowSeconds: number) {
  const r = await hit(deps.redis, key, max, windowSeconds);
  if (!r.allowed) throw new HttpError(429, 'too_many_requests', 'Too many tries. Try again later.', { retryAfter: r.retryAfter });
}

/** Posts anyone may read: public and published. Church-only audiences come with membership. */
function visiblePosts(deps: Deps) {
  return deps.db('posts')
    .join('users', 'users.id', 'posts.author_user_id')
    .leftJoin('handles', 'handles.user_id', 'users.id')
    .leftJoin('units', 'units.id', 'posts.as_unit_id')
    .leftJoin('sermons', 'sermons.post_id', 'posts.id')
    .where('posts.status', 'published')
    .whereNull('posts.deleted_at')
    .where('posts.visibility', 'public')
    .whereNot('users.status', 'deleted');
}

const COLUMNS = [
  'posts.id', 'posts.kind', 'posts.title', 'posts.body', 'posts.scripture_refs', 'posts.reaction_count', 'posts.comment_count',
  'posts.published_at', 'posts.comments_enabled', 'users.name as author_name', 'handles.handle as author_username', 'users.image as author_image',
  'units.id as unit_id', 'units.name as unit_name', 'posts.author_user_id',
  'sermons.main_scripture', 'sermons.summary as sermon_summary', 'sermons.key_points', 'sermons.action_this_week', 'sermons.prayer as sermon_prayer',
  'sermons.video_url', 'sermons.preacher_name', 'sermons.preached_on',
];

type Row = Record<string, any>;

/** Which of these posts may this person delete? Their own, or a church's post if they are an officer with posting rights. */
async function deletable(deps: Deps, userId: string | undefined, rows: Row[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!userId) return out;
  const units = new Map<string, boolean>();
  for (const row of rows) {
    if (row.author_user_id === userId) { out.add(row.id); continue; }
    const unit = row.unit_id as string | null;
    if (!unit) continue;
    if (!units.has(unit)) units.set(unit, !!(await deps.db.raw('SELECT has_permission(?, ?, ?) AS ok', [userId, unit, 'post.as_unit'])).rows[0]?.ok);
    if (units.get(unit)) out.add(row.id);
  }
  return out;
}

async function withDelete<T extends { id: string }>(deps: Deps, userId: string | undefined, rows: Row[], shaped: T[]) {
  const ok = await deletable(deps, userId, rows);
  return shaped.map((x) => ({ ...x, canDelete: ok.has(x.id) }));
}

function shape(row: Row, mine: Set<string>, userId?: string, photos: Map<string, { id: string; url: string }[]> = new Map()) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    verses: row.scripture_refs,
    photos: photos.get(row.id) ?? [],
    amens: row.reaction_count,
    comments: row.comment_count,
    commentsOn: row.comments_enabled,
    at: row.published_at,
    mine: userId === row.author_user_id,
    amened: mine.has(row.id),
    author: { name: row.author_name, username: row.author_username, image: row.author_image },
    unit: row.unit_id ? { id: row.unit_id, name: row.unit_name } : null,
    sermon: row.kind === 'sermon'
      ? {
          preacher: row.preacher_name,
          preachedOn: row.preached_on ? toIsoDate(row.preached_on) : null,
          scripture: row.main_scripture,
          summary: row.sermon_summary,
          keyPoints: row.key_points,
          action: row.action_this_week,
          prayer: row.sermon_prayer,
          videoUrl: row.video_url,
        }
      : null,
  };
}

/** Photos on posts: only files that passed every check ("ready"). */
async function photosFor(deps: Deps, ids: string[]): Promise<Map<string, { id: string; url: string }[]>> {
  const out = new Map<string, { id: string; url: string }[]>();
  if (ids.length === 0) return out;
  const rows = await deps.db('post_media').join('media_assets', 'media_assets.id', 'post_media.media_id')
    .whereIn('post_media.post_id', ids).where('media_assets.status', 'ready').orderBy('post_media.position')
    .select('post_media.post_id', 'media_assets.id');
  for (const r of rows) out.set(r.post_id, [...(out.get(r.post_id) ?? []), { id: r.id, url: `/v1/media/${r.id}` }]);
  return out;
}

async function amenedBy(deps: Deps, userId: string | undefined, ids: string[]): Promise<Set<string>> {
  if (!userId || ids.length === 0) return new Set();
  const rows = await deps.db('post_reactions').where({ user_id: userId }).whereIn('post_id', ids).select('post_id');
  return new Set(rows.map((r) => r.post_id as string));
}

export function socialRoutes(deps: Deps): Router {
  const r = Router();

  // The Mwanzo feed. Open to everyone, newest first. cursor = "<iso time>_<id>" of the last post seen.
  r.get('/feed', async (req, res) => {
    const q = z.object({ cursor: z.string().max(80).optional(), kind: z.enum(['text', 'testimony', 'prayer_request', 'devotion', 'sermon', 'announcement', 'event']).optional() }).parse(req.query);
    const query = visiblePosts(deps).select(COLUMNS).orderBy([{ column: 'posts.published_at', order: 'desc' }, { column: 'posts.id', order: 'desc' }]).limit(PAGE + 1);
    if (q.kind) query.where('posts.kind', q.kind);
    if (q.cursor) {
      const [at, id] = q.cursor.split('_');
      if (!at || !id || Number.isNaN(Date.parse(at)) || !uuid.safeParse(id).success) throw new HttpError(400, 'bad_cursor', 'Bad page.');
      query.whereRaw('(posts.published_at, posts.id) < (?, ?)', [at, id]);
    }
    const rows: Row[] = await query;
    const more = rows.length > PAGE;
    const page = rows.slice(0, PAGE);
    const mine = await amenedBy(deps, req.auth?.userId, page.map((p) => p.id));
    const photos = await photosFor(deps, page.map((p) => p.id));
    const last = page.at(-1);
    res.json({
      posts: await withDelete(deps, req.auth?.userId, page, page.map((p) => shape(p, mine, req.auth?.userId, photos))),
      next: more && last ? `${new Date(last.published_at).toISOString()}_${last.id}` : null,
    });
  });

  r.get('/posts/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const row: Row | undefined = await visiblePosts(deps).where('posts.id', id).first(COLUMNS);
    if (!row) throw new HttpError(404, 'not_found', 'This post is not available.');
    res.json({ post: (await withDelete(deps, req.auth?.userId, [row], [shape(row, await amenedBy(deps, req.auth?.userId, [id]), req.auth?.userId, await photosFor(deps, [id]))]))[0] });
  });

  // New post. Adults only for now: under-18s can read and say Amen, and their own posting comes with the teen safety rules.
  r.post('/posts', requireActive, async (req, res) => {
    const body = z.strictObject({
      kind: z.enum(PERSON_KINDS).default('text'),
      title: z.string().trim().max(120).optional(),
      body: z.string().trim().max(2000).default(''),
      verses: z.array(z.string().regex(/^[A-Z0-9]{3}\.\d{1,3}\.\d{1,3}(-[A-Z0-9]{3}\.\d{1,3}\.\d{1,3})?$/)).max(5).default([]),
      mediaIds: z.array(uuid).max(4).default([]),
    }).refine((b) => b.body.length >= 2 || b.mediaIds.length > 0, { message: 'Write a few words or add a photo.', path: ['body'] }).parse(req.body);
    const user = await deps.db('users').where({ id: req.auth!.userId }).first('birth_date');
    if (!user?.birth_date || ageInYears(toIsoDate(user.birth_date)) < ADULT_AGE) {
      throw new HttpError(403, 'adults_only', 'Posting is for people aged 18 and over for now. You can read, say Amen and comment.');
    }
    await limit(deps, `post:day:${req.auth!.userId}`, 20, 86400);
    const ids = [...new Set(body.mediaIds)];
    const id = await deps.db.transaction(async (trx) => {
      if (ids.length) {
        // Only your own pictures that passed every check, and not already used by another post.
        const ok = await trx('media_assets').whereIn('id', ids).where({ uploader_id: req.auth!.userId, kind: 'image', status: 'ready' })
          .whereNotIn('id', trx('post_media').select('media_id')).forUpdate().select('id');
        if (ok.length !== ids.length) throw new HttpError(422, 'bad_media', 'One of the photos is not ready or is not yours.');
      }
      const [post] = await trx('posts').insert({
        author_user_id: req.auth!.userId,
        kind: body.kind === 'text' && ids.length ? 'photo' : body.kind,
        title: body.title || null,
        body: body.body || null,
        scripture_refs: body.verses,
        visibility: 'public',
        status: 'published',
        published_at: new Date(),
      }).returning('id');
      if (ids.length) await trx('post_media').insert(ids.map((mediaId, position) => ({ post_id: post.id, media_id: mediaId, position })));
      return post.id as string;
    });
    res.status(201).json({ id });
  });

  // Delete a post. Only the author, or an officer of the church it was posted as. It is kept for 10 minutes so the person can undo.
  r.delete('/posts/:id', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const row: Row | undefined = await deps.db('posts').where({ id }).whereNull('deleted_at').first('id', 'author_user_id', 'as_unit_id as unit_id');
    if (!row || !(await deletable(deps, req.auth!.userId, [row])).has(id)) throw new HttpError(404, 'not_found', 'This post is not available.');
    await deps.db('posts').where({ id }).whereNull('deleted_at').update({ deleted_at: new Date(), status: 'removed', deleted_by_user_id: req.auth!.userId });
    res.status(204).end();
  });

  // Undo a delete: only the person who deleted it, and only within 10 minutes.
  r.post('/posts/:id/restore', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const n = await deps.db('posts')
      .where({ id, deleted_by_user_id: req.auth!.userId, status: 'removed' })
      .whereRaw("deleted_at > now() - interval '10 minutes'")
      .update({ deleted_at: null, status: 'published', deleted_by_user_id: null });
    if (!n) throw new HttpError(404, 'not_found', 'This post cannot be brought back.');
    res.status(204).end();
  });

  // Amen on or off. The count is kept in step with the reactions inside one transaction.
  r.put('/posts/:id/amen', requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const on = z.strictObject({ on: z.boolean() }).parse(req.body).on;
    await limit(deps, `amen:${req.auth!.userId}`, 120, 3600);
    const out = await deps.db.transaction(async (trx) => {
      const post = await trx('posts').where({ id, status: 'published', visibility: 'public' }).whereNull('deleted_at').forUpdate().first('id');
      if (!post) throw new HttpError(404, 'not_found', 'This post is not available.');
      if (on) {
        const ins = await trx('post_reactions').insert({ post_id: id, user_id: req.auth!.userId, kind: 'amen' }).onConflict(['post_id', 'user_id']).ignore().returning('post_id');
        if (ins.length) await trx('posts').where({ id }).increment('reaction_count', 1);
      } else {
        const del = await trx('post_reactions').where({ post_id: id, user_id: req.auth!.userId }).del();
        if (del) await trx('posts').where({ id }).decrement('reaction_count', 1);
      }
      const row = await trx('posts').where({ id }).first('reaction_count');
      return row as { reaction_count: number };
    });
    res.json({ amens: out.reaction_count, amened: on });
  });

  r.get('/posts/:id/comments', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const post = await visiblePosts(deps).where('posts.id', id).first('posts.id');
    if (!post) throw new HttpError(404, 'not_found', 'This post is not available.');
    const rows: Row[] = await deps.db('comments')
      .join('users', 'users.id', 'comments.author_user_id')
      .leftJoin('handles', 'handles.user_id', 'users.id')
      .where({ 'comments.post_id': id, 'comments.status': 'visible' })
      .whereNull('comments.deleted_at')
      .orderBy('comments.created_at', 'asc')
      .limit(200)
      .select('comments.id', 'comments.body', 'comments.created_at', 'comments.author_user_id', 'users.name as author_name', 'handles.handle as author_username');
    res.json({ comments: rows.map((c) => ({ id: c.id, body: c.body, at: c.created_at, mine: c.author_user_id === req.auth?.userId, author: { name: c.author_name, username: c.author_username } })) });
  });

  r.post('/posts/:id/comments', requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const body = z.strictObject({ body: z.string().trim().min(1).max(1000) }).parse(req.body);
    await limit(deps, `comment:${req.auth!.userId}`, 60, 3600);
    const out = await deps.db.transaction(async (trx) => {
      const post = await trx('posts').where({ id, status: 'published', visibility: 'public' }).whereNull('deleted_at').forUpdate().first('id', 'comments_enabled', 'author_user_id');
      if (!post) throw new HttpError(404, 'not_found', 'This post is not available.');
      if (!post.comments_enabled) throw new HttpError(403, 'comments_off', 'Comments are off for this post.');
      const [c] = await trx('comments').insert({ post_id: id, author_user_id: req.auth!.userId, body: body.body }).returning(['id', 'created_at']);
      await trx('posts').where({ id }).increment('comment_count', 1);
      await notify(trx, { userId: post.author_user_id, kind: 'comment', actorUserId: req.auth!.userId, targetType: 'post', targetId: id });
      return c;
    });
    res.status(201).json({ id: out.id, at: out.created_at });
  });

  r.delete('/comments/:id', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const out = await deps.db.transaction(async (trx) => {
      const c = await trx('comments').where({ id, author_user_id: req.auth!.userId }).whereNull('deleted_at').first('post_id');
      if (!c) return false;
      await trx('comments').where({ id }).update({ deleted_at: new Date(), status: 'removed' });
      await trx('posts').where({ id: c.post_id }).decrement('comment_count', 1);
      return true;
    });
    if (!out) throw new HttpError(404, 'not_found', 'This comment is not available.');
    res.status(204).end();
  });

  // Anyone signed in can report a post or comment. Staff review these in the admin console.
  r.post('/reports', requireActive, async (req, res) => {
    const body = z.strictObject({
      type: z.enum(['post', 'comment']),
      id: uuid,
      reason: z.enum(['scam', 'hate', 'sexual', 'violence', 'fake_church', 'fake_leader', 'spam', 'other']),
      details: z.string().trim().max(500).optional(),
    }).parse(req.body);
    await limit(deps, `report:${req.auth!.userId}`, 20, 86400);
    await deps.db('content_reports').insert({ reporter_id: req.auth!.userId, target_type: body.type, target_id: body.id, reason: body.reason, details: body.details || null });
    res.status(201).json({ message: 'Thank you. We will review it.' });
  });

  // A person's page. Adults only: under-18 profiles are never public.
  async function publicPerson(username: string) {
    const person: Row | undefined = await deps.db('handles').join('users', 'users.id', 'handles.user_id')
      .where('handles.handle', username.toLowerCase()).whereNot('users.status', 'deleted')
      .first('users.id', 'users.name', 'users.bio', 'users.image', 'users.birth_date', 'users.account_stage', 'users.created_at', 'handles.handle');
    if (!person || person.account_stage !== 'active' || !person.birth_date || ageInYears(toIsoDate(person.birth_date)) < ADULT_AGE) {
      throw new HttpError(404, 'not_found', 'This person is not available.');
    }
    return person;
  }

  r.get('/people/:username', async (req, res) => {
    const person = await publicPerson(z.string().min(3).max(30).parse(req.params.username));
    const count = await visiblePosts(deps).where('posts.author_user_id', person.id).count<{ count: string }[]>('posts.id');
    res.json({ person: { username: person.handle, name: person.name, bio: person.bio, image: person.image, joined: person.created_at, posts: Number(count[0]?.count ?? 0), mine: req.auth?.userId === person.id } });
  });

  r.get('/people/:username/posts', async (req, res) => {
    const person = await publicPerson(z.string().min(3).max(30).parse(req.params.username));
    const q = z.object({ cursor: z.string().max(80).optional() }).parse(req.query);
    const query = visiblePosts(deps).where('posts.author_user_id', person.id).select(COLUMNS)
      .orderBy([{ column: 'posts.published_at', order: 'desc' }, { column: 'posts.id', order: 'desc' }]).limit(PAGE + 1);
    if (q.cursor) {
      const [at, id] = q.cursor.split('_');
      if (!at || !id || Number.isNaN(Date.parse(at)) || !uuid.safeParse(id).success) throw new HttpError(400, 'bad_cursor', 'Bad page.');
      query.whereRaw('(posts.published_at, posts.id) < (?, ?)', [at, id]);
    }
    const rows: Row[] = await query;
    const page = rows.slice(0, PAGE);
    const mine = await amenedBy(deps, req.auth?.userId, page.map((p) => p.id));
    const photos = await photosFor(deps, page.map((p) => p.id));
    const last = page.at(-1);
    res.json({ posts: await withDelete(deps, req.auth?.userId, page, page.map((p) => shape(p, mine, req.auth?.userId, photos))), next: rows.length > PAGE && last ? `${new Date(last.published_at).toISOString()}_${last.id}` : null });
  });

  // The churches I follow or belong to.
  r.get('/me/churches', requireAuth, async (req, res) => {
    const uid = req.auth!.userId;
    const [following, memberships] = await Promise.all([
      deps.db('follows').join('units', 'units.id', 'follows.followed_unit_id').where('follows.follower_id', uid).whereNull('units.deleted_at').select('units.id', 'units.name'),
      deps.db('memberships').join('units', 'units.id', 'memberships.unit_id').where('memberships.user_id', uid).whereIn('memberships.status', ['pending', 'active']).whereNull('units.deleted_at').select('units.id', 'units.name', 'memberships.status'),
    ]);
    res.json({ following, memberships });
  });

  return r;
}
