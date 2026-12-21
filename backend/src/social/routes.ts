import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { hit } from '../auth/rateLimit.js';
import { requireActive, requireAuth } from '../auth/middleware.js';
import { ADULT_AGE, ageInYears } from '../me/age.js';
import { toIsoDate } from '../me/dates.js';
import { notify } from '../notifications/notify.js';
import { audit } from '../lib/audit.js';

// What an ordinary adult can post. Church-only kinds (sermon, announcement, event) come with the church tools.
const PERSON_KINDS = ['text', 'photo', 'testimony', 'prayer_request', 'devotion'] as const;
// What an officer with posting rights can post as their church from the same composer (events keep their own tool).
const CHURCH_KINDS = ['text', 'devotion', 'announcement', 'celebration', 'condolence'] as const;
const MAX_TAGS = 10;
const MAX_MENTIONS = 10;

/** "#Neema" and "#imani_yetu" become "neema" and "imani_yetu". Letters in any language, digits and _ only. */
export function hashtagsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/(^|[^\p{L}\p{N}_&#])#([\p{L}\p{N}_]{2,40})(?![\p{L}\p{N}_])/gu)) out.add(m[2]!.toLowerCase());
  return [...out].slice(0, MAX_TAGS);
}

/** "@amani" and "@amani.m" (a dot at the end of a sentence is not part of the name). Same shape as usernames. */
export function mentionsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/(^|[^\p{L}\p{N}_@.])@([a-zA-Z0-9_.-]{3,30})/gu)) {
    const name = m[2]!.replace(/[.-]+$/, '').toLowerCase();
    if (name.length >= 3) out.add(name);
  }
  return [...out].slice(0, MAX_MENTIONS);
}

/**
 * People who can be mentioned: active adult accounts with a username, not blocked either way.
 * Under-18s never appear in suggestions, are never linked, and are never told (their profiles are not public).
 */
function mentionable(deps: Deps, viewerId: string) {
  return deps.db('handles').join('users', 'users.id', 'handles.user_id')
    .where('users.status', 'active').where('users.account_stage', 'active')
    .whereNotNull('users.birth_date').whereRaw(`users.birth_date <= (now() - interval '${ADULT_AGE} years')::date`)
    .whereNotExists(deps.db('blocks').whereRaw('(blocks.blocker_id = users.id AND blocks.blocked_id = ?) OR (blocks.blocker_id = ? AND blocks.blocked_id = users.id)', [viewerId, viewerId]));
}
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
    // Posts of suspended or deleted accounts are hidden until the account is active again.
    .where('users.status', 'active');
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

type MediaItem = { id: string; kind: 'image' | 'video' | 'audio'; mime: string; url: string };

type Extras = { media: Map<string, MediaItem[]>; mentions: Map<string, string[]> };

function shape(row: Row, mine: Set<string>, userId?: string, extras: Extras = { media: new Map(), mentions: new Map() }) {
  const items = extras.media.get(row.id) ?? [];
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    verses: row.scripture_refs,
    // Everything on the post, in order. "photos" (pictures only) stays for older app versions.
    media: items,
    photos: items.filter((m) => m.kind === 'image').map((m) => ({ id: m.id, url: m.url })),
    // Usernames in the text that are real, linkable adults. Anything else stays plain text.
    mentions: extras.mentions.get(row.id) ?? [],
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

/** Files and linked mentions for a page of posts. */
async function photosFor(deps: Deps, ids: string[]): Promise<Extras> {
  const [media, mentions] = await Promise.all([mediaFor(deps, ids), mentionsFor(deps, ids)]);
  return { media, mentions };
}

/** Mentions saved with each post, still limited to active adults (someone who left or was suspended is no longer linked). */
async function mentionsFor(deps: Deps, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (ids.length === 0) return out;
  const rows = await deps.db('post_mentions').join('users', 'users.id', 'post_mentions.user_id').join('handles', 'handles.user_id', 'users.id')
    .whereIn('post_mentions.post_id', ids).where('users.status', 'active')
    .whereRaw(`users.birth_date <= (now() - interval '${ADULT_AGE} years')::date`)
    .select('post_mentions.post_id', 'handles.handle');
  for (const r of rows) out.set(r.post_id, [...(out.get(r.post_id) ?? []), String(r.handle).toLowerCase()]);
  return out;
}

/** Pictures, videos and sound on posts, in order: only files that passed every check ("ready"). */
async function mediaFor(deps: Deps, ids: string[]): Promise<Map<string, MediaItem[]>> {
  const out = new Map<string, MediaItem[]>();
  if (ids.length === 0) return out;
  const rows = await deps.db('post_media').join('media_assets', 'media_assets.id', 'post_media.media_id')
    .whereIn('post_media.post_id', ids).where('media_assets.status', 'ready').orderBy('post_media.position')
    .select('post_media.post_id', 'media_assets.id', 'media_assets.kind', 'media_assets.mime_type');
  for (const r of rows) out.set(r.post_id, [...(out.get(r.post_id) ?? []), { id: r.id, kind: r.kind, mime: r.mime_type, url: `/v1/media/${r.id}` }]);
  return out;
}

/** The most files one post can hold, of any mix of pictures, videos and sound. */
export const MAX_POST_MEDIA = 10;

async function amenedBy(deps: Deps, userId: string | undefined, ids: string[]): Promise<Set<string>> {
  if (!userId || ids.length === 0) return new Set();
  const rows = await deps.db('post_reactions').where({ user_id: userId }).whereIn('post_id', ids).select('post_id');
  return new Set(rows.map((r) => r.post_id as string));
}

export function socialRoutes(deps: Deps): Router {
  const r = Router();

  // The Mwanzo feed. Open to everyone, newest first. cursor = "<iso time>_<id>" of the last post seen.
  r.get('/feed', async (req, res) => {
    const q = z.object({
      cursor: z.string().max(80).optional(),
      kind: z.enum(['text', 'photo', 'video', 'testimony', 'prayer_request', 'devotion', 'sermon', 'announcement', 'event']).optional(),
      tag: z.string().trim().regex(/^#?[\p{L}\p{N}_]{2,40}$/u).optional(),
    }).parse(req.query);
    const query = visiblePosts(deps).select(COLUMNS).orderBy([{ column: 'posts.published_at', order: 'desc' }, { column: 'posts.id', order: 'desc' }]).limit(PAGE + 1);
    if (q.kind) query.where('posts.kind', q.kind);
    if (q.tag) {
      query.whereExists(deps.db('post_hashtags').join('hashtags', 'hashtags.id', 'post_hashtags.hashtag_id')
        .whereRaw('post_hashtags.post_id = posts.id').where('hashtags.tag', q.tag.replace(/^#/, '').toLowerCase()));
    }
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
      kind: z.enum([...new Set([...PERSON_KINDS, ...CHURCH_KINDS])] as [string, ...string[]]).default('text'),
      // Post as a church you have posting rights in. Left out: post as yourself.
      asUnitId: uuid.optional(),
      title: z.string().trim().max(120).optional(),
      body: z.string().trim().max(2000).default(''),
      verses: z.array(z.string().regex(/^[A-Z0-9]{3}\.\d{1,3}\.\d{1,3}(-[A-Z0-9]{3}\.\d{1,3}\.\d{1,3})?$/)).max(5).default([]),
      mediaIds: z.array(uuid).max(MAX_POST_MEDIA).default([]),
    }).refine((b) => b.body.length >= 2 || b.mediaIds.length > 0, { message: 'Write a few words or add a photo, video or sound.', path: ['body'] }).parse(req.body);
    const user = await deps.db('users').where({ id: req.auth!.userId }).first('birth_date');
    if (!user?.birth_date || ageInYears(toIsoDate(user.birth_date)) < ADULT_AGE) {
      throw new HttpError(403, 'adults_only', 'Posting is for people aged 18 and over for now. You can read, say Amen and comment.');
    }
    const asUnit = body.asUnitId ?? null;
    if (asUnit) {
      const ok = (await deps.db.raw('SELECT has_permission(?, ?, ?) AS ok', [req.auth!.userId, asUnit, 'post.as_unit'])).rows[0]?.ok;
      if (!ok) throw new HttpError(403, 'forbidden', 'You cannot post for this church.');
      if (!(CHURCH_KINDS as readonly string[]).includes(body.kind)) throw new HttpError(422, 'bad_kind', 'A church cannot post this kind of post.');
      await limit(deps, `church:post:${asUnit}`, 30, 86400);
    } else if (!(PERSON_KINDS as readonly string[]).includes(body.kind)) {
      throw new HttpError(422, 'bad_kind', 'Only a church can post this kind of post.');
    }
    await limit(deps, `post:day:${req.auth!.userId}`, 20, 86400);
    const ids = [...new Set(body.mediaIds)];
    const text = `${body.title ?? ''}\n${body.body}`;
    const tags = hashtagsIn(text);
    const wanted = mentionsIn(text);
    const mentioned: { id: string }[] = wanted.length
      ? await mentionable(deps, req.auth!.userId).whereIn('handles.handle', wanted).whereNot('users.id', req.auth!.userId).select('users.id')
      : [];
    let kinds: string[] = [];
    const id = await deps.db.transaction(async (trx) => {
      if (ids.length) {
        // Only your own pictures, videos and sound that passed every check (including the virus scan),
        // and not already used by another post. PDFs are not post media.
        const ok = await trx('media_assets').whereIn('id', ids).where({ uploader_id: req.auth!.userId, status: 'ready' }).whereIn('kind', ['image', 'video', 'audio'])
          .whereNotIn('id', trx('post_media').select('media_id')).forUpdate().select('id', 'kind');
        if (ok.length !== ids.length) throw new HttpError(422, 'bad_media', 'One of the files is not ready yet or is not yours.');
        kinds = ok.map((m: { kind: string }) => m.kind);
      }
      const [post] = await trx('posts').insert({
        author_user_id: req.auth!.userId,
        as_unit_id: asUnit,
        // A plain post with files is shown as a video post when it has a video, else a photo post when it has pictures.
        kind: body.kind !== 'text' ? body.kind : kinds.includes('video') ? 'video' : kinds.includes('image') ? 'photo' : 'text',
        title: body.title || null,
        body: body.body || null,
        scripture_refs: body.verses,
        visibility: 'public',
        status: 'published',
        published_at: new Date(),
      }).returning('id');
      if (ids.length) await trx('post_media').insert(ids.map((mediaId, position) => ({ post_id: post.id, media_id: mediaId, position })));
      if (tags.length) {
        await trx('hashtags').insert(tags.map((tag) => ({ tag }))).onConflict('tag').ignore();
        const found = await trx('hashtags').whereIn('tag', tags).select('id');
        await trx('post_hashtags').insert(found.map((h: { id: string }) => ({ post_id: post.id, hashtag_id: h.id })));
      }
      if (mentioned.length) await trx('post_mentions').insert(mentioned.map((m) => ({ post_id: post.id, user_id: m.id })));
      return post.id as string;
    });
    for (const m of mentioned) {
      await notify(deps.db, { userId: m.id, kind: 'mention', actorUserId: req.auth!.userId, actorUnitId: asUnit, targetType: 'post', targetId: id });
    }
    if (asUnit) await audit(deps.db, req, { actorUserId: req.auth!.userId, action: 'church.post', targetType: 'post', targetId: id, details: { unit: asUnit, kind: body.kind } });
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
      .where('users.status', 'active')
      .select('comments.id', 'comments.body', 'comments.created_at', 'comments.author_user_id', 'users.name as author_name', 'handles.handle as author_username', 'users.birth_date as author_birth');
    // Under-18s may comment, but their name and username are never shown to others.
    const isTeen = (b: unknown) => !b || ageInYears(toIsoDate(b as string)) < ADULT_AGE;
    res.json({ comments: rows.map((c) => {
      const mine = c.author_user_id === req.auth?.userId;
      const hide = !mine && isTeen(c.author_birth);
      return { id: c.id, body: c.body, at: c.created_at, mine, author: hide ? { name: 'Fukweni member', username: null } : { name: c.author_name, username: c.author_username } };
    }) });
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

  // Churches I can post as (I am a member with posting rights). Feeds the "Post as" choice in the composer.
  r.get('/me/post-as', requireActive, async (req, res) => {
    const uid = req.auth!.userId;
    // Churches where I hold an office or am a member; has_permission decides (it also knows roles given higher up).
    const mine = deps.db('offices').join('office_holders', 'office_holders.office_id', 'offices.id').where('office_holders.user_id', uid).select('offices.unit_id')
      .union(deps.db('memberships').where({ user_id: uid, status: 'active' }).select('unit_id'));
    const rows = await deps.db('units').whereIn('units.id', mine).whereNull('units.deleted_at')
      .whereRaw('has_permission(?, units.id, ?)', [uid, 'post.as_unit']).orderBy('units.name').select('units.id', 'units.name');
    res.json({ churches: rows });
  });

  // While typing "@ama": adults whose username or name starts with it. Never under-18s, never people blocked either way.
  r.get('/mentions/suggest', requireActive, async (req, res) => {
    const q = z.object({ q: z.string().trim().regex(/^@?[\p{L}\p{N}_.\- ]{1,30}$/u) }).parse(req.query).q.replace(/^@/, '').toLowerCase();
    await limit(deps, `suggest:${req.auth!.userId}`, 120, 60);
    const like = `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await mentionable(deps, req.auth!.userId).whereNot('users.id', req.auth!.userId)
      .where((w) => w.whereRaw('handles.handle::text ILIKE ?', [like]).orWhereRaw('users.name ILIKE ?', [like]))
      .orderByRaw('handles.handle::text ILIKE ? DESC, handles.handle', [like]).limit(8)
      .select('handles.handle as username', 'users.name', 'users.image');
    res.json({ people: rows.map((r) => ({ username: String(r.username).toLowerCase(), name: r.name, image: r.image })) });
  });

  // While typing "#nee": tags already used on public posts, most used first.
  r.get('/hashtags/suggest', async (req, res) => {
    const q = z.object({ q: z.string().trim().regex(/^#?[\p{L}\p{N}_]{1,40}$/u) }).parse(req.query).q.replace(/^#/, '').toLowerCase();
    await limit(deps, `tags:${req.ip}`, 120, 60);
    const rows = await deps.db('post_hashtags').join('hashtags', 'hashtags.id', 'post_hashtags.hashtag_id').join('posts', 'posts.id', 'post_hashtags.post_id')
      .where('posts.status', 'published').where('posts.visibility', 'public').whereNull('posts.deleted_at')
      .whereRaw('lower(hashtags.tag::text) LIKE ?', [`${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`])
      .groupBy('hashtags.tag').orderByRaw('count(*) DESC, hashtags.tag').limit(8)
      .select('hashtags.tag').count<{ tag: string; count: string }[]>('* as count');
    res.json({ tags: rows.map((r) => ({ tag: String(r.tag), posts: Number(r.count) })) });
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
