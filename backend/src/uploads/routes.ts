import express, { Router } from 'express';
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
import { scanQuarantined } from './process.js';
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
      const rl = await hit(deps.redis, `upload:${userId}`, 20, 3600);
      if (!rl.allowed) throw new HttpError(429, 'too_many_requests', 'Too many uploads. Try again later.', { retryAfter: rl.retryAfter });
      const u = await deps.db('users').where({ id: userId }).first('birth_date');
      if (!u?.birth_date || ageInYears(toIsoDate(u.birth_date)) < ADULT_AGE) throw new HttpError(403, 'adults_only', 'Uploading files is for people aged 18 and over for now.');
      const wanted = req.query.kind ? kindOf.parse(req.query.kind) : undefined;
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

      const used = await deps.db('media_assets').where({ uploader_id: userId }).whereIn('status', ['ready', 'quarantined']).sum<{ sum: string | null }>('size_bytes as sum').first();
      if (Number(used?.sum ?? 0) + body.length > deps.config.UPLOAD_QUOTA_MB * 1048576) throw new HttpError(413, 'quota_full', 'Your upload space is full. Delete some files first.');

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
    res.json({ enabled: deps.config.UPLOADS_ENABLED === 'on', kinds: ['image'], maxMb: { image: 8 } });
  });

  // Where a file is, so the app can poll after a "checking" answer.
  r.get('/uploads/:id', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const m = await deps.db('media_assets').where({ id, uploader_id: req.auth!.userId }).whereNot({ status: 'removed' }).first('id', 'kind', 'mime_type', 'status', 'reject_reason', 'url');
    if (!m) throw new HttpError(404, 'not_found', 'This file is not available.');
    res.json({ id: m.id, kind: m.kind, mime: m.mime_type, status: m.status === 'quarantined' ? 'checking' : m.status === 'ready' ? 'ready' : 'refused', url: m.status === 'ready' ? m.url : null, reason: m.status === 'rejected' ? m.reject_reason : null });
  });

  // Serve a checked file. The person who uploaded it can always open it. Anyone can open a picture that is
  // on a public, published post (that is what posting it means). Everything else is a plain "not found".
  r.get('/media/:id', async (req, res) => {
    const id = uuid.parse(req.params.id);
    const m = await deps.db('media_assets').where({ id, status: 'ready' }).first('id', 'uploader_id', 'mime_type', 'storage_key', 'kind');
    if (!m) throw new HttpError(404, 'not_found', 'This file is not available.');
    const mine = !!req.auth && req.auth.userId === m.uploader_id;
    let isPublic = false;
    if (!mine) {
      const onPost = await deps.db('post_media').join('posts', 'posts.id', 'post_media.post_id')
        .where('post_media.media_id', id).where({ 'posts.status': 'published', 'posts.visibility': 'public' }).whereNull('posts.deleted_at').first('posts.id');
      // A profile photo is public too: anyone can open a profile.
      const asPhoto = onPost ? null : await deps.db('users').where({ image: `/v1/media/${id}`, id: m.uploader_id, status: 'active' }).first('id');
      isPublic = !!onPost || !!asPhoto;
      if (!isPublic) throw new HttpError(404, 'not_found', 'This file is not available.');
    }
    const ext = (m.storage_key as string).split('.').pop() ?? 'bin';
    let bytes: Buffer;
    try {
      bytes = await fs.readFile(paths(deps.config, id, ext).ready);
    } catch {
      throw new HttpError(404, 'not_found', 'This file is not available.');
    }
    res.setHeader('Content-Type', m.mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cross-Origin-Resource-Policy', isPublic ? 'cross-origin' : 'same-site');
    res.setHeader('Cache-Control', isPublic ? 'public, max-age=3600' : 'private, max-age=3600');
    res.setHeader('Content-Disposition', m.kind === 'document' ? `attachment; filename="file-${id}.pdf"` : 'inline');
    res.send(bytes);
  });

  r.delete('/media/:id', requireAuth, async (req, res) => {
    const id = uuid.parse(req.params.id);
    const m = await deps.db('media_assets').where({ id, uploader_id: req.auth!.userId }).whereIn('status', ['ready', 'quarantined']).first('id', 'storage_key');
    if (!m) throw new HttpError(404, 'not_found', 'This file is not available.');
    const ext = (m.storage_key as string).split('.').pop() ?? 'bin';
    const p = paths(deps.config, id, ext);
    await unlinkQuiet(p.ready);
    await unlinkQuiet(p.quarantine);
    await deps.db('media_assets').where({ id }).update({ status: 'removed' });
    res.status(204).end();
  });

  return r;
}
