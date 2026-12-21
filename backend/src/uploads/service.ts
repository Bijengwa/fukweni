import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Config } from '../config.js';
import { scanWithClamd, type ScanResult } from './scanner.js';
import { EICAR } from './inspect.js';

export type Scanner = (bytes: Buffer) => Promise<ScanResult>;

/**
 * Pick the antivirus engine. "clamd" talks to a ClamAV server. "builtin" only catches the EICAR test file:
 * it is for development and tests, and production refuses to turn uploads on with it (see config.ts).
 */
export function createScanner(config: Config): Scanner {
  if (config.MALWARE_SCAN === 'clamd' && config.CLAMD_HOST) {
    return (bytes) => scanWithClamd(bytes, { host: config.CLAMD_HOST!, port: config.CLAMD_PORT });
  }
  return async (bytes) => (bytes.toString('latin1').includes(EICAR) ? { status: 'infected', engine: 'builtin', detail: 'EICAR-Test-File' } : { status: 'clean', engine: 'builtin' });
}

// Where files live. Two folders: "quarantine" (not yet checked, never served) and "ready" (checked, served only by the API).
// File names are the asset id only. The sender's file name is never used or stored.
const UUID = /^[0-9a-f-]{36}$/;
export function paths(config: Config, id: string, ext?: string) {
  if (!UUID.test(id)) throw new Error('bad id');
  const root = path.resolve(config.UPLOAD_DIR);
  return { quarantine: path.join(root, 'quarantine', id), ready: path.join(root, 'ready', `${id}.${ext ?? 'bin'}`), root };
}

export async function ensureDirs(config: Config) {
  const root = path.resolve(config.UPLOAD_DIR);
  await fs.mkdir(path.join(root, 'quarantine'), { recursive: true, mode: 0o700 });
  await fs.mkdir(path.join(root, 'ready'), { recursive: true, mode: 0o700 });
}

export const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');
export const unlinkQuiet = (p: string) => fs.unlink(p).catch(() => undefined);
