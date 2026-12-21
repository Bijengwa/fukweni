import express, { Router, type Response } from 'express';
import fs from 'node:fs/promises';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { hit } from '../auth/rateLimit.js';
import { requireActive, requireAuth } from '../auth/middleware.js';
import { ADULT_AGE, ageInYears } from '../me/age.js';
import { toIsoDate } from '../me/dates.js';
import { MAX_BYTES, inspectUpload, type Kind } from './inspect.js';
import { randomUUID } from 'node:crypto';
import { abandonAfterMs, quarantineKey, scanQuarantined } from './process.js';
import { UPLOAD_CONTENT_TYPE } from './objectStore.js';
import { ensureDirs, paths, sha256, unlinkQuiet } from './service.js';

const uuid = z.string().uuid();
const kindOf = z.enum(['image', 'document', 'audio', 'video']);
const biggest = Math.max(...Object.values(MAX_BYTES));

/**
 * Uploads. Every file goes through the same steps, whatever its type:
 *  1. our own checks on the file's real bytes (type, size, hidden code, damaged or unsafe structure),
 *  2. a copy is kept in quarantine, where nothing can read it,
 *  3. an antivirus scan,
 *  4. only then does it become "ready". If the scanner cannot be reached the file waits and is never served.
 * Only people aged 18 and over can upload for now.
 */
export function uploadRoutes(deps: Deps): Router {
  const r = Router();

  const on = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    deps.config.UPLOADS_ENABLED === 'on' ? next() : next(new HttpError(403, 'uploads_off', 'Uploading files is not open yet.'));

  r.post(
    '/uploads',
    on,
    requireAuth,
    requireActive,
    express.raw({ type: () => true, limit: biggest }),
    async (req, res) => {
      const userId = req.auth!.userId;
      await checkUploader(deps, userId);
      const wanted = req.query.kind ? kindOf.parse(req.query.kind) : undefined;
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      await checkQuota(deps, userId, body.length);

      const found = inspectUpload(body, wanted as Kind | undefined);
      if (!found.ok) {
        await deps.db('media_assets').insert({ uploader_id: userId, kind: wanted ?? 'document', storage: 'local', url: 'rejected', status: 'rejected', reject_reason: found.reason.slice(0, 200), size_bytes: body.length, sha256: sha256(body) });
        await audit(deps.db, req, { actorUserId: userId, action: 'upload.refused', details: { reason: found.reason } });
        throw new HttpError(422, 'file_refused', found.reason);
      }

      await ensureDirs(deps.config);
      const clean = found.bytes;
      const [row] = await deps.db('media_assets').insert({
        uploader_id: userId, kind: found.kind, storage: 'local', url: 'pending', storage_key: `${found.kind}.${found.ext}`,
        mime_type: found.mime, size_bytes: clean.length, status: 'quarantined', sha256: sha256(clean),
      }).returning('id');
      const p = paths(deps.config, row.id, found.ext);
      await fs.writeFile(p.quarantine, clean, { mode: 0o600, flag: 'wx' });
      const outcome = await scanQuarantined(deps, row.id);
      await audit(deps.db, req, { actorUserId: userId, action: `upload.${outcome}`, targetType: 'media', targetId: row.id });
      if (outcome === 'rejected') throw new HttpError(422, 'file_refused', 'A virus was found in this file, so it was not kept.');
      if (outcome === 'quarantined') return void res.status(202).json({ id: row.id, status: 'checking', message: 'Your file is being checked. Try again soon.' });
      res.status(201).json({ id: row.id, status: 'ready', kind: found.kind, mime: found.mime, url: `/v1/media/${row.id}`, cleaned: found.notes.includes('cleaned') });
    },
  );

  // The app asks this to decide whether to show the photo button.
  r.get('/uploads/status', (_req, res) => {
    // direct = the app sends files straight to storage with an upload link (POST /media/upload-intents).
    const direct = deps.config.UPLOADS_ENABLED === 'on' && !!deps.objectStore;
    const mb = (k: Kind) => Math.floor(MAX_BYTES[k] / 1048576);
    res.json({
      enabled: deps.config.UPLOADS_ENABLED === 'on',
      direct,
      // With direct uploads, posts can also carry video and sound.
      kinds: direct ? ['image', 'video', 'audio'] : ['image'],
      maxMb: direct ? { image: mb('image'), video: mb('video'), audio: mb('audio') } : { image: mb('image') },
    });
  });

  // ---- Direct uploads to R2 ----
  // 1. The app asks for an upload link. Same gates as above: uploads on, signed in, active, 18+, rate limit, quota, size.
  // 2. The app sends the file straight to a private quarantine area in the bucket. Nothing there is ever served.
  // 3. The app says it is done. The API checks the real size, then runs the SAME byte checks and antivirus scan as
  //    a local upload, and only then saves a cleaned copy and marks the file "ready".
  const direct = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    deps.objectStore ? next() : next(new HttpError(404, 'not_found', 'Direct uploads are not set up on this server.'));

  r.post('/media/upload-intents', on, direct, requireAuth, requireActive, async (req, res) => {
    const userId = req.auth!.userId;
    const body = z.object({ kind: kindOf, size: z.number().int().positive() }).parse(req.body);
    if (body.size > MAX_BYTES[body.kind]) {
      throw new HttpError(413, 'too_big', `This ${body.kind} is too big. The limit is ${Math.floor(MAX_BYTES[body.kind] / 1048576)} MB.`);
    }
    await checkUploader(deps, userId);
    await checkQuota(deps, userId, body.size);
    const id = randomUUID();
    const key = quarantineKey(id);
    await deps.db('media_assets').insert({ id, uploader_id: userId, kind: body.kind, storage: 'r2', url: 'pending', storage_key: key, size_bytes: body.size, status: 'uploading' });
    const ttl = deps.config.UPLOAD_URL_TTL_S;
    const url = await deps.objectStore!.presignPut(key, { contentLength: body.size, expiresIn: ttl });
    await audit(deps.db, req, { actorUserId: userId, action: 'upload.intent', targetType: 'media', targetId: id });
    res.status(201).json({
      id,
      upload: { method: 'PUT', url, headers: { 'Content-Type': UPLOAD_CONTENT_TYPE }, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() },
      complete: `/v1/media/${id}/complete`,
    });
  });

  r.post('/media/:id/complete', on, direct, requireAuth, requireActive, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const userId = req.auth!.userId;
    const row = await deps.db('media_assets').where({ id, uploader_id: userId, storage: 'r2' }).first('id', 'kind', 'status', 'size_bytes', 'created_at', 'mime_type', 'reject_reason');
    if (!row) throw new HttpError(404, 'not_found', 'This file is not available.');
    const answer = (status: string) => {
      if (status === 'ready') return void res.status(200).json({ id, status: 'ready', kind: row.kind, mime: row.mime_type, url: `/v1/media/${id}` });
      if (status === 'quarantined') return void res.status(202).json({ id, status: 'checking', message: 'Your file is being checked. Try again soon.' });
      throw new HttpError(422, 'file_refused', 'This file was refused.');
    };
    if (row.status !== 'uploading') return answer(row.status); // asking twice is fine
    const store = deps.objectStore!;
    const qKey = quarantineKey(id);
    if (Date.now() - new Date(row.created_at).getTime() > abandonAfterMs(deps)) {
      await store.delete(qKey).catch(() => undefined);
      await deps.db('media_assets').where({ id, status: 'uploading' }).update({ status: 'failed', reject_reason: 'upload_not_finished' });
      throw new HttpError(410, 'upload_expired', 'This upload took too long. Please try again.');
    }
    const head = await store.head(qKey);
    if (!head) throw new HttpError(409, 'not_uploaded', 'The file has not arrived yet.');
    if (head.size !== Number(row.size_bytes) || head.size > MAX_BYTES[row.kind as Kind]) {
      await store.delete(qKey);
      await deps.db('media_assets').where({ id, status: 'uploading' }).update({ status: 'rejected', reject_reason: 'size_mismatch' });
      await audit(deps.db, req, { actorUserId: userId, action: 'upload.refused', targetType: 'media', targetId: id, details: { reason: 'size_mismatch' } });
      throw new HttpError(422, 'file_refused', 'The file is not the size the app said it would be.');
    }
    // Claim it once, so two "done" calls at the same time cannot both process it.
    const claimed = await deps.db('media_assets').where({ id, status: 'uploading' }).update({ status: 'quarantined' });
    if (!claimed) {
      const now = await deps.db('media_assets').where({ id }).first('status');
      return answer(now?.status ?? 'failed');
    }
    const outcome = await scanQuarantined(deps, id);
    await audit(deps.db, req, { actorUserId: userId, action: `upload.${outcome}`, targetType: 'media', targetId: id });
    if (outcome === 'rejected') {
      const r2 = await deps.db('media_assets').where({ id }).first('reject_reason');
      throw new HttpError(422, 'file_refused', r2?.reject_reason === 'virus' ? 'A virus was found in this file, so it was not kept.' : (r2?.reject_reason ?? 'This file was refused.'));
    }
    if (outcome === 'quarantined') return void res.status(202).json({ id, status: 'checking', message: 'Your file is being checked. Try again soon.' });
    const done = await deps.db('media_assets').where({ id }).first('kind', 'mime_type');
    res.status(201).json({ id, status: 'ready', kind: done.kind, mime: done.mime_type, url: `/v1/media/${id}` });
  });

  // Where a file is, so the app can poll after a "checking" answer.
  r.get('/uploads/:id', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const m = await deps.db('media_assets').where({ id, uploader_id: req.auth!.userId }).whereNot({ status: 'removed' }).first('id', 'kind', 'mime_type', 'status', 'reject_reason', 'url');
    if (!m) throw new HttpError(404, 'not_found', 'This file is not available.');
    res.json({ id: m.id, kind: m.kind, mime: m.mime_type, status: m.status === 'uploading' ? 'waiting_upload' : m.status === 'quarantined' ? 'checking' : m.status === 'ready' ? 'ready' : 'refused', url: m.status === 'ready' ? m.url : null, reason: m.status === 'rejected' ? m.reject_reason : null });
  });

  // Serve a checked file. The person who uploaded it can always open it. Anyone can open a picture that is
  // on a public, published post (that is what posting it means). Everything else is a plain "not found".
  r.get('/media/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const m = await deps.db('media_assets').where({ id, status: 'ready' }).first('id', 'uploader_id', 'mime_type', 'storage_key', 'kind', 'storage', 'size_bytes');
    if (!m) throw new HttpError(404, 'not_found', 'This file is not available.');
    const mine = !!req.auth && req.auth.userId === m.uploader_id;
    let isPublic = false;
    if (!mine) {
      const onPost = await deps.db('post_media').join('posts', 'posts.id', 'post_media.post_id').join('users', 'users.id', 'posts.author_user_id')
        .where('post_media.media_id', id).where({ 'posts.status': 'published', 'posts.visibility': 'public', 'users.status': 'active' }).whereNull('posts.deleted_at').first('posts.id');
      isPublic = !!onPost;
      if (!isPublic) throw new HttpError(404, 'not_found', 'This file is not available.');
    }
    const ext = (m.storage_key as string).split('.').pop() ?? 'bin';
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
    const wantsPart = !!range && !!(range[1] || range[2]);
    // R2 with a known size: fetch only the part asked for (at most 4 MB at a time), never the whole video.
    if (m.storage === 'r2' && wantsPart && deps.objectStore && Number(m.size_bytes) > 0) {
      const size = Number(m.size_bytes);
      let start = range![1] ? Number(range![1]) : size - Number(range![2]);
      let end = range![1] && range![2] ? Number(range![2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1, start + PART_MAX - 1);
      sendHeaders(res, m, id, isPublic);
      if (start > end || start >= size) {
        res.setHeader('Content-Range', `bytes */${size}`);
        return void res.status(416).end();
      }
      const part = await deps.objectStore.getRange(m.storage_key as string, start, end);
      if (!part) throw new HttpError(404, 'not_found', 'This file is not available.');
      res.status(206).setHeader('Content-Range', `bytes ${start}-${start + part.length - 1}/${size}`);
      return void res.send(part);
    }
    let bytes: Buffer | null = null;
    if (m.storage === 'r2') {
      // The bucket is private: the API reads the file and sends it, after the permission check above.
      bytes = deps.objectStore ? await deps.objectStore.get(m.storage_key as string) : null;
    } else {
      bytes = await fs.readFile(paths(deps.config, id, ext).ready).catch(() => null);
    }
    if (!bytes) throw new HttpError(404, 'not_found', 'This file is not available.');
    sendHeaders(res, m, id, isPublic);
    if (range && wantsPart) {
      const size = bytes.length;
      let start = range[1] ? Number(range[1]) : size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end || start >= size) {
        res.setHeader('Content-Range', `bytes */${size}`);
        return void res.status(416).end();
      }
      res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      return void res.send(bytes.subarray(start, end + 1));
    }
    res.send(bytes);
  });

  r.delete('/media/:id', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const m = await deps.db('media_assets').where({ id, uploader_id: req.auth!.userId }).whereIn('status', ['ready', 'quarantined', 'uploading']).first('id', 'storage_key', 'storage');
    if (!m) throw new HttpError(404, 'not_found', 'This file is not available.');
    if (m.storage === 'r2') {
      if (!deps.objectStore) throw new HttpError(503, 'storage_unavailable', 'Files cannot be deleted right now. Try again later.');
      await deps.objectStore.delete(m.storage_key as string);
      await deps.objectStore.delete(quarantineKey(id));
    } else {
      const ext = (m.storage_key as string).split('.').pop() ?? 'bin';
      const p = paths(deps.config, id, ext);
      await unlinkQuiet(p.ready);
      await unlinkQuiet(p.quarantine);
    }
    await deps.db('media_assets').where({ id }).update({ status: 'removed' });
    res.status(204).end();
  });

  return r;
}

/** Largest part sent for one Range request (players ask again for the rest). */
const PART_MAX = 4 * 1024 * 1024;

function sendHeaders(res: Response, m: { mime_type: string; kind: string }, id: string, isPublic: boolean) {
  res.setHeader('Content-Type', m.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cross-Origin-Resource-Policy', isPublic ? 'cross-origin' : 'same-site');
  res.setHeader('Cache-Control', isPublic ? 'public, max-age=3600' : 'private, max-age=3600');
  res.setHeader('Content-Disposition', m.kind === 'document' ? `attachment; filename="file-${id}.pdf"` : 'inline');
  // Video and sound players ask for parts of the file ("Range"); iPhones will not play a video without this.
  res.setHeader('Accept-Ranges', 'bytes');
}

/** Who may upload: adults only for now, and at most 20 files an hour. */
async function checkUploader(deps: Deps, userId: string) {
  const rl = await hit(deps.redis, `upload:${userId}`, 20, 3600);
  if (!rl.allowed) throw new HttpError(429, 'too_many_requests', 'Too many uploads. Try again later.', { retryAfter: rl.retryAfter });
  const u = await deps.db('users').where({ id: userId }).first('birth_date');
  if (!u?.birth_date || ageInYears(toIsoDate(u.birth_date)) < ADULT_AGE) throw new HttpError(403, 'adults_only', 'Uploading files is for people aged 18 and over for now.');
}

/** Each person's upload space. Files still being sent or checked count too. */
async function checkQuota(deps: Deps, userId: string, adding: number) {
  const used = await deps.db('media_assets').where({ uploader_id: userId }).whereIn('status', ['ready', 'quarantined', 'uploading']).sum<{ sum: string | null }>('size_bytes as sum').first();
  if (Number(used?.sum ?? 0) + adding > deps.config.UPLOAD_QUOTA_MB * 1048576) throw new HttpError(413, 'quota_full', 'Your upload space is full. Delete some files first.');
}
