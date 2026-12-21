import fs from 'node:fs/promises';
import type { Deps } from '../lib/deps.js';
import { MAX_BYTES, inspectUpload, type Kind } from './inspect.js';
import { paths, sha256, unlinkQuiet } from './service.js';

export type Outcome = 'ready' | 'rejected' | 'quarantined';

/** R2 keys. quarantine/ is never served, and the bucket deletes anything left there after 1 day. */
export const quarantineKey = (id: string) => `quarantine/${id}`;
export const readyKey = (kind: Kind, id: string, ext: string) => `${kind}s/${id}.${ext}`;

/**
 * Scan one quarantined file. Clean: it moves to the "ready" folder. Infected: it is deleted and marked rejected.
 * Scanner not reachable: the file STAYS in quarantine and is never served (fail closed). A later run tries again.
 */
export async function scanQuarantined(deps: Deps, id: string): Promise<Outcome> {
  const row = await deps.db('media_assets').where({ id, status: 'quarantined' }).first('id', 'mime_type', 'storage_key', 'storage');
  if (!row) return 'rejected';
  if (row.storage === 'r2') return scanR2(deps, id);
  const ext = (row.storage_key as string).split('.').pop() ?? 'bin';
  const p = paths(deps.config, id, ext);
  let bytes: Buffer;
  try {
    bytes = await fs.readFile(p.quarantine);
  } catch {
    await deps.db('media_assets').where({ id }).update({ status: 'failed', reject_reason: 'file_missing' });
    return 'rejected';
  }
  const r = await deps.scanner(bytes);
  if (r.status === 'unavailable') {
    await deps.db('media_assets').where({ id }).update({ scan_engine: r.engine, scan_detail: r.detail ?? null });
    return 'quarantined';
  }
  if (r.status === 'infected') {
    await unlinkQuiet(p.quarantine);
    await deps.db('media_assets').where({ id }).update({ status: 'rejected', reject_reason: 'virus', scan_engine: r.engine, scan_detail: r.detail ?? null, scanned_at: new Date() });
    return 'rejected';
  }
  await fs.rename(p.quarantine, p.ready);
  await deps.db('media_assets').where({ id }).update({ status: 'ready', url: `/v1/media/${id}`, scan_engine: r.engine, scanned_at: new Date() });
  return 'ready';
}

/**
 * The same steps for a file the app sent straight to R2. The bytes in quarantine/ came from the phone, so nothing
 * about them is trusted: they go through the same checks as a local upload (real type, size, hidden code, damaged
 * structure, picture clean-up), then the antivirus. Only the cleaned, scanned copy is saved under a new key.
 */
async function scanR2(deps: Deps, id: string): Promise<Outcome> {
  const store = deps.objectStore;
  if (!store) return 'quarantined'; // R2 is not set up on this server: wait, never serve.
  const row = await deps.db('media_assets').where({ id, status: 'quarantined' }).first('id', 'kind', 'size_bytes');
  if (!row) return 'rejected';
  const qKey = quarantineKey(id);
  // Check the size again right before reading, so a file swapped after "done" can never be a huge one.
  const head = await store.head(qKey);
  if (head && (head.size !== Number(row.size_bytes) || head.size > MAX_BYTES[row.kind as Kind])) {
    await store.delete(qKey);
    await deps.db('media_assets').where({ id }).update({ status: 'rejected', reject_reason: 'size_mismatch' });
    return 'rejected';
  }
  const raw = head ? await store.get(qKey) : null;
  if (!raw || raw.length !== Number(row.size_bytes)) {
    if (raw) {
      await store.delete(qKey);
      await deps.db('media_assets').where({ id }).update({ status: 'rejected', reject_reason: 'size_mismatch' });
      return 'rejected';
    }
    await deps.db('media_assets').where({ id }).update({ status: 'failed', reject_reason: 'file_missing' });
    return 'rejected';
  }
  const found = inspectUpload(raw, row.kind as Kind);
  if (!found.ok) {
    await store.delete(qKey);
    await deps.db('media_assets').where({ id }).update({ status: 'rejected', reject_reason: found.reason.slice(0, 200), sha256: sha256(raw) });
    return 'rejected';
  }
  const clean = found.bytes;
  const r = await deps.scanner(clean);
  if (r.status === 'unavailable') {
    await deps.db('media_assets').where({ id }).update({ scan_engine: r.engine, scan_detail: r.detail ?? null });
    return 'quarantined';
  }
  if (r.status === 'infected') {
    await store.delete(qKey);
    await deps.db('media_assets').where({ id }).update({ status: 'rejected', reject_reason: 'virus', scan_engine: r.engine, scan_detail: r.detail ?? null, scanned_at: new Date() });
    return 'rejected';
  }
  const key = readyKey(found.kind, id, found.ext);
  await store.put(key, clean, found.mime);
  await store.delete(qKey);
  await deps.db('media_assets').where({ id }).update({
    status: 'ready', url: `/v1/media/${id}`, storage_key: key, mime_type: found.mime, size_bytes: clean.length,
    sha256: sha256(clean), scan_engine: r.engine, scanned_at: new Date(),
  });
  return 'ready';
}

/** How long an R2 upload link plus a little slack may stay unfinished before it is given up. */
export const abandonAfterMs = (deps: Deps) => (deps.config.UPLOAD_URL_TTL_S + 15 * 60) * 1000;

/**
 * For the scheduled job: give up uploads that never arrived, retry everything still waiting, and delete files that
 * waited more than 7 days (R2: 1 day, the bucket's own clean-up rule).
 */
export async function rescanAll(deps: Deps): Promise<{ ready: number; rejected: number; waiting: number; expired: number; abandoned: number; removed: number }> {
  const out = { ready: 0, rejected: 0, waiting: 0, expired: 0, abandoned: 0, removed: await removeDeletedFiles(deps) };
  const now = Date.now();
  const unfinished = await deps.db('media_assets').where({ status: 'uploading', storage: 'r2' }).where('created_at', '<', new Date(now - abandonAfterMs(deps))).select('id');
  for (const u of unfinished) {
    await deps.objectStore?.delete(quarantineKey(u.id)).catch(() => undefined);
    await deps.db('media_assets').where({ id: u.id, status: 'uploading' }).update({ status: 'failed', reject_reason: 'upload_not_finished' });
    out.abandoned += 1;
  }
  const old = await deps.db('media_assets').where({ status: 'quarantined' })
    .where((q) => q.where({ storage: 'local' }).where('created_at', '<', new Date(now - 7 * 86400_000))
      .orWhere((r) => r.where({ storage: 'r2' }).where('created_at', '<', new Date(now - 86400_000))))
    .select('id', 'storage');
  for (const o of old) {
    if (o.storage === 'r2') await deps.objectStore?.delete(quarantineKey(o.id)).catch(() => undefined);
    else await unlinkQuiet(paths(deps.config, o.id, 'bin').quarantine);
    await deps.db('media_assets').where({ id: o.id }).update({ status: 'failed', reject_reason: 'not_scanned_in_time' });
    out.expired += 1;
  }
  const rows = await deps.db('media_assets').where({ status: 'quarantined' }).orderBy('created_at').limit(200).select('id');
  for (const r of rows) {
    const o = await scanQuarantined(deps, r.id);
    if (o === 'ready') out.ready += 1;
    else if (o === 'rejected') out.rejected += 1;
    else out.waiting += 1;
  }
  return out;
}

/**
 * Files nobody should keep any more, deleted from storage (R2 or disk) and marked "removed":
 *  - files on posts deleted more than 10 minutes ago (after the undo window),
 *  - files of accounts whose deletion is 29+ days old, one day before the daily clean-up removes the account itself
 *    (the account's rows go then, so the files must go first).
 * Returns how many files were removed. A file that cannot be deleted now is left for the next run.
 */
export async function removeDeletedFiles(deps: Deps): Promise<number> {
  const onDeletedPosts = deps.db('post_media').join('posts', 'posts.id', 'post_media.post_id')
    .whereNotNull('posts.deleted_at').whereRaw("posts.deleted_at < now() - interval '10 minutes'").select('post_media.media_id');
  const ofDeletedAccounts = deps.db('users').where({ status: 'deleted' })
    .whereRaw("deletion_requested_at < now() - interval '29 days'").select('id');
  const rows = await deps.db('media_assets').whereNot('status', 'removed')
    .where((q) => q.whereIn('id', onDeletedPosts).orWhereIn('uploader_id', ofDeletedAccounts))
    .limit(500).select('id', 'storage', 'storage_key');
  let n = 0;
  for (const m of rows) {
    try {
      if (m.storage === 'r2') {
        if (!deps.objectStore) continue;
        if (m.storage_key) await deps.objectStore.delete(m.storage_key as string);
        await deps.objectStore.delete(quarantineKey(m.id));
      } else {
        const ext = String(m.storage_key ?? '').split('.').pop() || 'bin';
        const p = paths(deps.config, m.id, ext);
        await unlinkQuiet(p.ready);
        await unlinkQuiet(p.quarantine);
      }
      await deps.db('media_assets').where({ id: m.id }).update({ status: 'removed' });
      n += 1;
    } catch {
      // storage unreachable: try again next run
    }
  }
  return n;
}
