// Checks that this server can reach its R2 bucket: sends one tiny test file through an upload link (the same way
// the app will), reads it back, then deletes it. Prints no keys or secrets. Run: npm run r2:check
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../src/config.js';
import { createR2Store, UPLOAD_CONTENT_TYPE } from '../src/uploads/objectStore.js';

const config = loadConfig();
if (config.STORAGE_DRIVER !== 'r2') {
  console.error('STORAGE_DRIVER is not r2 in .env, so there is nothing to check.');
  process.exit(1);
}
const store = createR2Store(config);
const key = `quarantine/r2-check-${randomUUID()}`;
const body = Buffer.from(`fukweni r2 check ${new Date().toISOString()}`);
const step = (s: string) => console.log(`- ${s}`);
try {
  const url = await store.presignPut(key, { contentLength: body.length, expiresIn: 60 });
  step('made a 60-second upload link');
  const put = await fetch(url, { method: 'PUT', body, headers: { 'Content-Type': UPLOAD_CONTENT_TYPE } });
  if (!put.ok) throw new Error(`upload through the link failed: HTTP ${put.status}`);
  step('sent a test file through the link');
  const wrong = await fetch(url, { method: 'PUT', body: Buffer.concat([body, Buffer.from('x')]), headers: { 'Content-Type': UPLOAD_CONTENT_TYPE } }).catch(() => null);
  step(wrong && wrong.ok ? 'WARNING: the link accepted a file of a different size' : 'the link refused a file of a different size');
  const head = await store.head(key);
  if (!head || head.size !== body.length) throw new Error('the file is not in the bucket, or has the wrong size');
  const back = await store.get(key);
  if (!back?.equals(body)) throw new Error('the file read back is different');
  step('read it back');
  await store.delete(key);
  if (await store.head(key)) throw new Error('the file was not deleted');
  step('deleted it');
  console.log(`R2 works with bucket "${config.R2_BUCKET}".`);
} catch (e) {
  await store.delete(key).catch(() => undefined);
  console.error(`R2 check failed: ${(e as Error).message}`);
  process.exit(1);
}
