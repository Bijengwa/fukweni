import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { makeCtx, newDeviceId, lastEmailCode, type TestCtx } from './helpers.js';
import { EICAR } from '../src/uploads/inspect.js';
import { rescanAll } from '../src/uploads/process.js';
import { createMemoryStore } from '../src/uploads/objectStore.js';
import { loadConfig } from '../src/config.js';

// Direct uploads to R2, tested against an in-memory stand-in for the bucket (no Cloudflare account needed).
// "The app sends the file" is simulated by putting the bytes at the quarantine key, as the upload link would.

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const seg = (m: number, body: Buffer) => Buffer.concat([Buffer.from([0xff, m]), Buffer.from([(body.length + 2) >> 8, (body.length + 2) & 255]), body]);
const jpeg = (exif = false) => Buffer.concat([
  Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
  exif ? seg(0xe1, Buffer.from('Exif\0\0GPS-SECRET-LOCATION')) : Buffer.alloc(0),
  seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), Buffer.from([0xaa, 0xbb, 0xcc]), Buffer.from([0xff, 0xd9]),
]);
const chunk = (type: string, data: Buffer) => Buffer.concat([u32(data.length), Buffer.from(type), data, u32(0)]);
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.alloc(13, 1)), chunk('IDAT', Buffer.from([1, 2, 3, 4])), chunk('IEND', Buffer.alloc(0))]);
const box = (type: string, body = Buffer.alloc(0)) => Buffer.concat([u32(8 + body.length), Buffer.from(type), body]);
const mp4 = () => Buffer.concat([box('ftyp', Buffer.from('isom\0\0\0\0isom')), box('moov'), box('mdat', Buffer.from([1, 2, 3]))]);
const mp3 = () => Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0, 0, 0, 0, 0]), Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(64, 0)]);

let ctx: TestCtx;
let store: ReturnType<typeof createMemoryStore>;
beforeEach(async () => {
  ctx?.close && (await ctx.close());
  ctx = await makeCtx({ UPLOADS_ENABLED: 'on' });
  store = createMemoryStore();
  ctx.deps.objectStore = store;
});
afterAll(async () => ctx?.close());

async function newUser(email: string, phone: string, birthDate = '1990-03-10') {
  const r = await request(ctx.app).post('/v1/auth/signup').set('X-Device-Id', newDeviceId()).send({ email, phone, password: 'mvua inanyesha leo 7', birthDate, acceptTerms: true, policyVersion: ctx.deps.config.POLICY_VERSION });
  await request(ctx.app).post('/v1/auth/verify-contact/confirm').set('Authorization', `Bearer ${r.body.accessToken}`).send({ requestId: r.body.verify.requestId, code: lastEmailCode(ctx) });
  const s = await request(ctx.app).post('/v1/auth/password/sign-in').set('X-Device-Id', newDeviceId()).send({ identifier: email, password: 'mvua inanyesha leo 7' });
  return { token: s.body.accessToken as string, id: r.body.user.id as string };
}
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const intent = (t: string, kind: string, size: number) => request(ctx.app).post('/v1/media/upload-intents').set(auth(t)).send({ kind, size });
const complete = (t: string, id: string) => request(ctx.app).post(`/v1/media/${id}/complete`).set(auth(t)).send({});
/** Ask for a link, "send" the bytes, say done. */
async function upload(t: string, kind: string, bytes: Buffer) {
  const i = await intent(t, kind, bytes.length);
  expect(i.status).toBe(201);
  store.files.set(`quarantine/${i.body.id}`, bytes);
  return complete(t, i.body.id);
}

describe('R2 settings', () => {
  it('needs every R2 setting before it will start with STORAGE_DRIVER=r2', () => {
    const base = { NODE_ENV: 'test', DB_NAME: 'x_test', DB_USER: 'u', OTP_PEPPER: 'p'.repeat(40), PHONE_HASH_KEY: 'k'.repeat(40), DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64') };
    expect(() => loadConfig({ ...base, STORAGE_DRIVER: 'r2', R2_BUCKET: 'b' })).toThrow(/R2_ACCESS_KEY_ID/);
    expect(loadConfig({ ...base, STORAGE_DRIVER: 'r2', R2_BUCKET: 'b', R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'i', R2_SECRET_ACCESS_KEY: 's' }).STORAGE_DRIVER).toBe('r2');
    expect(loadConfig(base).STORAGE_DRIVER).toBe('local');
  });
});

describe('direct uploads to R2', () => {
  it('are not offered when R2 is not set up, or when uploads are off', async () => {
    const owner = await newUser('r2a@example.com', '+255712000701');
    ctx.deps.objectStore = null;
    expect((await request(ctx.app).get('/v1/uploads/status')).body.direct).toBe(false);
    expect((await intent(owner.token, 'image', 100)).status).toBe(404);
    const off = await makeCtx({ UPLOADS_ENABLED: 'off' });
    off.deps.objectStore = createMemoryStore();
    expect((await request(off.app).post('/v1/media/upload-intents').send({ kind: 'image', size: 10 })).status).toBe(403);
    await off.close();
  });

  it('gives a short-lived link to a private quarantine key, then checks, cleans and scans before the file is ready', async () => {
    const owner = await newUser('r2b@example.com', '+255712000702');
    const other = await newUser('r2c@example.com', '+255712000703');
    expect((await request(ctx.app).get('/v1/uploads/status')).body.direct).toBe(true);
    expect((await request(ctx.app).post('/v1/media/upload-intents').send({ kind: 'image', size: 10 })).status).toBe(401);

    const bytes = jpeg(true);
    const i = await intent(owner.token, 'image', bytes.length);
    expect(i.status).toBe(201);
    expect(i.body.upload).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' } });
    expect(store.presigned.at(-1)).toContain(`quarantine/${i.body.id}?size=${bytes.length}&expires=600`);
    expect(new Date(i.body.upload.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(600_000);

    // While it is being sent: nobody can open it, and its status says so.
    expect((await request(ctx.app).get(`/v1/media/${i.body.id}`).set(auth(owner.token))).status).toBe(404);
    expect((await request(ctx.app).get(`/v1/uploads/${i.body.id}`).set(auth(owner.token))).body.status).toBe('waiting_upload');
    expect((await complete(owner.token, i.body.id)).status).toBe(409); // not arrived yet
    expect((await complete(other.token, i.body.id)).status).toBe(404); // not yours

    store.files.set(`quarantine/${i.body.id}`, bytes);
    const done = await complete(owner.token, i.body.id);
    expect(done.status).toBe(201);
    expect(done.body).toMatchObject({ status: 'ready', kind: 'image', mime: 'image/jpeg' });
    expect(store.files.has(`quarantine/${i.body.id}`)).toBe(false); // quarantine copy removed
    const kept = store.files.get(`images/${i.body.id}.jpg`)!;
    expect(kept.includes('GPS-SECRET')).toBe(false); // EXIF and location stripped before it was saved

    const got = await request(ctx.app).get(`/v1/media/${i.body.id}`).set(auth(owner.token));
    expect(got.status).toBe(200);
    expect(got.headers['content-type']).toBe('image/jpeg');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect(got.headers['content-security-policy']).toContain('sandbox');
    expect((await request(ctx.app).get(`/v1/media/${i.body.id}`).set(auth(other.token))).status).toBe(404); // private until posted
    expect((await complete(owner.token, i.body.id)).status).toBe(200); // asking twice is fine

    const row = await ctx.deps.db('media_assets').where({ id: i.body.id }).first();
    expect(row).toMatchObject({ storage: 'r2', status: 'ready', storage_key: `images/${i.body.id}.jpg`, size_bytes: String(kept.length) });
    expect(row.sha256).toHaveLength(64);
    expect(row.scanned_at).toBeTruthy();
  });

  it('refuses a file of the wrong size, the wrong type, a program, or a virus, and deletes it from the bucket', async () => {
    const owner = await newUser('r2d@example.com', '+255712000704');
    const i = await intent(owner.token, 'image', 100);
    store.files.set(`quarantine/${i.body.id}`, jpeg()); // not 100 bytes
    expect((await complete(owner.token, i.body.id)).status).toBe(422);
    expect(store.files.size).toBe(0);

    expect((await upload(owner.token, 'image', mp4())).status).toBe(422); // said image, is a video
    expect((await upload(owner.token, 'image', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]))).status).toBe(422);
    const virus = await upload(owner.token, 'document', Buffer.from(`%PDF-1.4\n${EICAR}\n%%EOF\n`));
    expect(virus.status).toBe(422);
    ctx.deps.scanner = async () => ({ status: 'infected', engine: 'clamd', detail: 'Some.Virus' });
    const engine = await upload(owner.token, 'image', png());
    expect(engine.status).toBe(422);
    expect(engine.body.error?.message ?? engine.text).toMatch(/virus/i);
    expect(store.files.size).toBe(0); // nothing refused is left behind
    const rows = await ctx.deps.db('media_assets').where({ storage: 'r2' }).select('status');
    expect(rows.every((r: { status: string }) => r.status === 'rejected')).toBe(true);
  });

  it('fails closed: if the scanner is down the file waits in quarantine, is never served, and is scanned later', async () => {
    const owner = await newUser('r2e@example.com', '+255712000705');
    ctx.deps.scanner = async () => ({ status: 'unavailable', engine: 'clamd', detail: 'down' });
    const r = await upload(owner.token, 'image', png());
    expect(r.status).toBe(202);
    expect((await request(ctx.app).get(`/v1/media/${r.body.id}`).set(auth(owner.token))).status).toBe(404);
    expect(store.files.has(`quarantine/${r.body.id}`)).toBe(true);
    expect(await rescanAll(ctx.deps)).toMatchObject({ waiting: 1, ready: 0 });
    ctx.deps.scanner = async () => ({ status: 'clean', engine: 'clamd' });
    expect(await rescanAll(ctx.deps)).toMatchObject({ ready: 1, waiting: 0 });
    expect((await request(ctx.app).get(`/v1/media/${r.body.id}`).set(auth(owner.token))).status).toBe(200);
    expect(store.files.has(`images/${r.body.id}.png`)).toBe(true);

    // Deleting removes it from the bucket too.
    expect((await request(ctx.app).delete(`/v1/media/${r.body.id}`).set(auth(owner.token))).status).toBe(204);
    expect(store.files.size).toBe(0);
    expect((await request(ctx.app).get(`/v1/media/${r.body.id}`).set(auth(owner.token))).status).toBe(404);
  });

  it('gives up on uploads that never finish, and on expired links', async () => {
    const owner = await newUser('r2f@example.com', '+255712000706');
    const late = await intent(owner.token, 'image', jpeg().length);
    const never = await intent(owner.token, 'image', 50);
    const old = new Date(Date.now() - 2 * 3600_000);
    await ctx.deps.db('media_assets').whereIn('id', [late.body.id, never.body.id]).update({ created_at: old });
    store.files.set(`quarantine/${late.body.id}`, jpeg());
    expect((await complete(owner.token, late.body.id)).status).toBe(410);
    expect(store.files.has(`quarantine/${late.body.id}`)).toBe(false);
    expect(await rescanAll(ctx.deps)).toMatchObject({ abandoned: 1 });
    const rows = await ctx.deps.db('media_assets').whereIn('id', [late.body.id, never.body.id]).select('status');
    expect(rows.map((r: { status: string }) => r.status)).toEqual(['failed', 'failed']);
  });

  it('enforces size limits, adults only, and the upload space, counting files still being sent', async () => {
    const owner = await newUser('r2g@example.com', '+255712000707');
    expect((await intent(owner.token, 'image', 9 * 1024 * 1024)).status).toBe(413);
    expect((await intent(owner.token, 'video', 51 * 1024 * 1024)).status).toBe(413);
    expect((await intent(owner.token, 'program', 10)).status).toBe(400);
    expect((await intent(owner.token, 'image', 0)).status).toBe(400);
    // 200 MB space: four 50 MB videos still being sent fill it
    for (let n = 0; n < 4; n += 1) expect((await intent(owner.token, 'video', 50 * 1024 * 1024)).status).toBe(201);
    expect((await intent(owner.token, 'image', 1024)).status).toBe(413);
    const teen = await newUser('r2h@example.com', '+255712000708', `${new Date().getFullYear() - 15}-01-15`).catch(() => null);
    if (teen?.token) expect([401, 403]).toContain((await intent(teen.token, 'image', 100)).status);
  });

  it('keeps several files of different kinds, and puts several checked photos on one post in order', async () => {
    const owner = await newUser('r2i@example.com', '+255712000709');
    const other = await newUser('r2j@example.com', '+255712000710');
    const a = await upload(owner.token, 'image', jpeg());
    const b = await upload(owner.token, 'image', png());
    const v = await upload(owner.token, 'video', mp4());
    const s = await upload(owner.token, 'audio', mp3());
    expect([a.status, b.status, v.status, s.status]).toEqual([201, 201, 201, 201]);
    expect([v.body.mime, s.body.mime]).toEqual(['video/mp4', 'audio/mpeg']);

    const mine = (t: string, ids: string[]) => request(ctx.app).post('/v1/posts').set(auth(t)).send({ body: 'Bwana asifiwe', mediaIds: ids });
    expect((await mine(other.token, [a.body.id])).status).toBe(422); // not their file
    const post = await mine(owner.token, [b.body.id, a.body.id]);
    expect(post.status).toBe(201);
    expect((await mine(owner.token, [a.body.id])).status).toBe(422); // already on a post
    const feed = await request(ctx.app).get('/v1/feed');
    const p = feed.body.posts.find((x: { id: string }) => x.id === post.body.id);
    expect(p.photos.map((x: { id: string }) => x.id)).toEqual([b.body.id, a.body.id]);
    const open = await request(ctx.app).get(p.photos[0].url); // public post: anyone can see its photos
    expect(open.status).toBe(200);
    expect(open.headers['content-type']).toBe('image/png');


    // One post with pictures, a video and sound, in the order chosen.
    const mixed = await mine(owner.token, [v.body.id, s.body.id]);
    expect(mixed.status).toBe(201);
    const feed2 = await request(ctx.app).get('/v1/feed');
    const m = feed2.body.posts.find((x: { id: string }) => x.id === mixed.body.id);
    expect(m.kind).toBe('video');
    expect(m.media.map((x: { id: string; kind: string }) => [x.id, x.kind])).toEqual([[v.body.id, 'video'], [s.body.id, 'audio']]);
    expect(m.photos).toEqual([]);
    const first = feed2.body.posts.find((x: { id: string }) => x.id === post.body.id);
    expect(first.media.map((x: { kind: string }) => x.kind)).toEqual(['image', 'image']);

    // Video players ask for parts of the file.
    const part = await request(ctx.app).get(`/v1/media/${v.body.id}`).set('Range', 'bytes=0-9');
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toMatch(/^bytes 0-9\/\d+$/);
    expect(Buffer.from(part.body).length).toBe(10);
    expect((await request(ctx.app).get(`/v1/media/${v.body.id}`).set('Range', 'bytes=999999-')).status).toBe(416);

    // A PDF is not post media, and a post holds at most 10 files.
    const doc = await upload(owner.token, 'document', Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'));
    expect(doc.status).toBe(201);
    expect((await mine(owner.token, [doc.body.id])).status).toBe(422);
    expect((await mine(owner.token, Array.from({ length: 11 }, () => doc.body.id))).status).toBe(400);
  });

  it('deletes the stored files of a deleted post after the undo window, and of a deleted account before it is removed', async () => {
    const a = await newUser('picha@example.com', '+255712000801');
    const b = await newUser('video@example.com', '+255712000802');
    const pa = await upload(a.token, 'image', png());
    const pb = await upload(b.token, 'video', mp4());
    const keyA = (await ctx.deps.db('media_assets').where({ id: pa.body.id }).first('storage_key')).storage_key;
    const keyB = (await ctx.deps.db('media_assets').where({ id: pb.body.id }).first('storage_key')).storage_key;
    const post = await request(ctx.app).post('/v1/posts').set(auth(a.token)).send({ body: 'Picha ya leo', mediaIds: [pa.body.id] });
    expect(post.status).toBe(201);

    // Within the undo window the file stays.
    expect((await request(ctx.app).delete(`/v1/posts/${post.body.id}`).set(auth(a.token))).status).toBe(204);
    expect((await rescanAll(ctx.deps)).removed).toBe(0);
    expect(store.files.has(keyA)).toBe(true);

    // After it, and for an account deleted 29+ days ago, the files are deleted from storage.
    await ctx.deps.db('posts').where({ id: post.body.id }).update({ deleted_at: new Date(Date.now() - 11 * 60_000) });
    await ctx.deps.db('users').where({ id: b.id }).update({ status: 'deleted', deletion_requested_at: new Date(Date.now() - 29.5 * 86400_000) });
    expect((await rescanAll(ctx.deps)).removed).toBe(2);
    expect(store.files.has(keyA)).toBe(false);
    expect(store.files.has(keyB)).toBe(false);
    expect((await ctx.deps.db('media_assets').whereIn('id', [pa.body.id, pb.body.id]).select('status')).map((r) => r.status)).toEqual(['removed', 'removed']);
    expect((await request(ctx.app).get(`/v1/media/${pa.body.id}`)).status).toBe(404);
  });
});
