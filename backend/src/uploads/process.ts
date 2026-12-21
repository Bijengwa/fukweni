import fs from 'node:fs/promises';
import type { Deps } from '../lib/deps.js';
import { paths, unlinkQuiet } from './service.js';

export type Outcome = 'ready' | 'rejected' | 'quarantined';

/**
 * Scan one quarantined file. Clean: it moves to the "ready" folder. Infected: it is deleted and marked rejected.
 * Scanner not reachable: the file STAYS in quarantine and is never served (fail closed). A later run tries again.
 */
export async function scanQuarantined(deps: Deps, id: string): Promise<Outcome> {
  const row = await deps.db('media_assets').where({ id, status: 'quarantined' }).first('id', 'mime_type', 'storage_key');
  if (!row) return 'rejected';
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

/** For the scheduled job: retry everything still waiting, and delete files that waited more than 7 days. */
export async function rescanAll(deps: Deps): Promise<{ ready: number; rejected: number; waiting: number; expired: number }> {
  const out = { ready: 0, rejected: 0, waiting: 0, expired: 0 };
  const old = await deps.db('media_assets').where({ status: 'quarantined' }).where('created_at', '<', new Date(Date.now() - 7 * 86400_000)).select('id', 'storage_key');
  for (const o of old) {
    await unlinkQuiet(paths(deps.config, o.id, 'bin').quarantine);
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
