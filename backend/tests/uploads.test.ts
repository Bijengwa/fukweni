import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeCtx, newDeviceId, lastEmailCode, type TestCtx } from './helpers.js';
import { EICAR, inspectUpload } from '../src/uploads/inspect.js';
import { scanWithClamd } from '../src/uploads/scanner.js';
import { rescanAll } from '../src/uploads/process.js';

// ---- small valid files made by hand ----
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const seg = (m: number, body: Buffer) => Buffer.concat([Buffer.from([0xff, m]), Buffer.from([(body.length + 2) >> 8, (body.length + 2) & 255]), body]);
function jpeg(extra: { exif?: boolean; trailing?: string } = {}) {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
    extra.exif ? seg(0xe1, Buffer.from('Exif\0\0GPS-SECRET-LOCATION')) : Buffer.alloc(0),
    seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), Buffer.from([0xaa, 0xbb, 0xcc]), Buffer.from([0xff, 0xd9]), Buffer.from(extra.trailing ?? ''),
  ]);
}
const chunk = (type: string, data: Buffer) => Buffer.concat([u32(data.length), Buffer.from(type), data, u32(0)]);
function png(extra: { text?: boolean; trailing?: string } = {}) {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.alloc(13, 1)),
    extra.text ? chunk('tEXt', Buffer.from('Comment\0secret note')) : Buffer.alloc(0),
    chunk('IDAT', Buffer.from([1, 2, 3, 4])), chunk('IEND', Buffer.alloc(0)), Buffer.from(extra.trailing ?? ''),
  ]);
}
const pdf = (middle = '') => Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Type /Catalog ${middle} >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`);
const box = (type: string, body = Buffer.alloc(0)) => Buffer.concat([u32(8 + body.length), Buffer.from(type), body]);
const mp4 = (trailing = '') => Buffer.concat([box('ftyp', Buffer.from('isom\0\0\0\0isom')), box('moov'), box('mdat', Buffer.from([1, 2, 3])), Buffer.from(trailing)]);

describe('file checks', () => {
  it('accepts clean files and removes hidden extras from pictures', () => {
    const j = inspectUpload(jpeg({ exif: true, trailing: 'HIDDEN-AFTER-END' }), 'image');
    expect(j.ok && j.bytes.includes('GPS-SECRET-LOCATION')).toBe(false);
    expect(j.ok && j.bytes.includes('HIDDEN-AFTER-END')).toBe(false);
    expect(j.ok && j.mime).toBe('image/jpeg');
    const p = inspectUpload(png({ text: true, trailing: 'APPENDED' }));
    expect(p.ok && p.bytes.includes('secret note')).toBe(false);
    expect(p.ok && p.bytes.includes('APPENDED')).toBe(false);
    expect(inspectUpload(pdf()).ok).toBe(true);
    expect(inspectUpload(mp4()).ok).toBe(true);
  });

  it('refuses programs, archives, scripts, wrong types, hidden code and the EICAR virus', () => {
    const no = (b: Buffer, kind?: 'image' | 'document' | 'audio' | 'video') => { const r = inspectUpload(b, kind); expect(r.ok).toBe(false); return r.ok ? '' : r.reason; };
    expect(no(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)]))).toMatch(/Program/);
    expect(no(Buffer.concat([Buffer.from([0x7f]), Buffer.from('ELF'), Buffer.alloc(100)]))).toMatch(/Program/);
    expect(no(Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(100)]))).toMatch(/Zip/);
    expect(no(Buffer.from('#!/bin/sh\nrm -rf /\n'.padEnd(40, ' ')))).toMatch(/Script/);
    expect(no(Buffer.from('<html><script>alert(1)</script></html>'.padEnd(40, ' ')))).toMatch(/Web page/);
    expect(no(Buffer.from('<svg onload="alert(1)"></svg>'.padEnd(40, ' ')))).toMatch(/Web page/);
    expect(no(pdf(), 'image')).toMatch(/not a image|not an image|not a/);
    expect(no(Buffer.alloc(0))).toMatch(/empty/);
    expect(no(Buffer.from('X'.repeat(50)))).toMatch(/not allowed/);
    expect(no(jpeg().subarray(0, 32).length >= 12 ? jpeg().subarray(0, 32) : jpeg())).toMatch(/damaged/);
    // a picture that hides a script inside a comment-free body
    const evil = Buffer.concat([jpeg().subarray(0, jpeg().length - 2), Buffer.from('<script>alert(1)</script>'), Buffer.from([0xff, 0xd9])]);
    expect(no(evil)).toMatch(/hidden code/);
    expect(no(jpeg({ trailing: '' }).subarray(0, 0))).toMatch(/empty/);
    expect(no(Buffer.concat([png().subarray(0, png().length - 12), Buffer.from(EICAR)]))).toBeTruthy();
    expect(no(Buffer.from(`%PDF-1.4\n${EICAR}\n%%EOF\n`))).toMatch(/virus/);
    expect(no(mp4('TRAILING'))).toMatch(/damaged/);
  });

  it('refuses PDFs that can run code, open things or hide parts, even when the names are disguised', () => {
    for (const bad of ['/OpenAction 2 0 R', '/AA << >>', '/JavaScript (x)', '/JS (app.alert(1))', '/Launch << >>', '/EmbeddedFile', '/AcroForm << >>', '/ObjStm', '/Encrypt 5 0 R', '/J#61vaScript (x)', '/#4aS (x)']) {
      const r = inspectUpload(pdf(bad));
      expect(r.ok, bad).toBe(false);
    }
    expect(inspectUpload(Buffer.from('%PDF-1.4\n1 0 obj\n<< >>\nendobj\n%%EOF\nTRAILING-DATA')).ok).toBe(false);
  });
});

describe('antivirus connection (ClamAV protocol)', () => {
  function fakeClamd(reply: string): Promise<{ port: number; close: () => void; got: () => Buffer }> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      const server = net.createServer((s) => {
        s.on('data', (d) => {
          chunks.push(d);
          if (d.subarray(-4).equals(Buffer.alloc(4))) s.end(reply + '\0');
        });
      });
      server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as net.AddressInfo).port, close: () => server.close(), got: () => Buffer.concat(chunks) }));
    });
  }
  it('reads clean, infected and broken replies, and fails closed when it cannot connect', async () => {
    const a = await fakeClamd('stream: OK');
    expect((await scanWithClamd(Buffer.from('hello'), { host: '127.0.0.1', port: a.port })).status).toBe('clean');
    expect(a.got().toString('latin1')).toContain('zINSTREAM');
    a.close();
    const b = await fakeClamd('stream: Win.Test.EICAR_HDB-1 FOUND');
    const inf = await scanWithClamd(Buffer.from('x'), { host: '127.0.0.1', port: b.port });
    expect(inf).toMatchObject({ status: 'infected', detail: 'Win.Test.EICAR_HDB-1' });
    b.close();
    const c = await fakeClamd('INSTREAM size limit exceeded. ERROR');
    expect((await scanWithClamd(Buffer.from('x'), { host: '127.0.0.1', port: c.port })).status).toBe('unavailable');
    c.close();
    expect((await scanWithClamd(Buffer.from('x'), { host: '127.0.0.1', port: 1, timeoutMs: 500 })).status).toBe('unavailable');
  });
});

let ctx: TestCtx;
let dir: string;
beforeEach(async () => {
  ctx?.close && (await ctx.close());
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-up-'));
  ctx = await makeCtx({ UPLOADS_ENABLED: 'on', UPLOAD_DIR: dir });
});
afterAll(async () => ctx?.close());

async function newUser(email: string, phone: string, birthDate = '1990-03-10') {
  const r = await request(ctx.app).post('/v1/auth/signup').set('X-Device-Id', newDeviceId()).send({ email, phone, password: 'mvua inanyesha leo 7', birthDate, acceptTerms: true, policyVersion: ctx.deps.config.POLICY_VERSION });
  await request(ctx.app).post('/v1/auth/verify-contact/confirm').set('Authorization', `Bearer ${r.body.accessToken}`).send({ requestId: r.body.verify.requestId, code: lastEmailCode(ctx) });
  const s = await request(ctx.app).post('/v1/auth/password/sign-in').set('X-Device-Id', newDeviceId()).send({ identifier: email, password: 'mvua inanyesha leo 7' });
  return { token: s.body.accessToken as string };
}
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const put = (token: string, body: Buffer, q = '') => request(ctx.app).post(`/v1/uploads${q}`).set(auth(token)).set('Content-Type', 'application/octet-stream').send(body);

describe('uploads', () => {
  it('is closed until it is turned on', async () => {
    const off = await makeCtx({ UPLOADS_ENABLED: 'off' });
    const u = await request(off.app).post('/v1/uploads').set('Content-Type', 'application/octet-stream').send(jpeg());
    expect(u.status).toBe(403);
    await off.close();
  });

  it('keeps clean files, serves them only to their owner, and never serves refused ones', async () => {
    const owner = await newUser('mpakiaji@example.com', '+255712000601');
    const other = await newUser('mgeni@example.com', '+255712000602');
    expect((await request(ctx.app).post('/v1/uploads').send(jpeg())).status).toBe(401);
    const ok = await put(owner.token, jpeg({ exif: true, trailing: 'EXTRA' }), '?kind=image');
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ status: 'ready', mime: 'image/jpeg', cleaned: true });
    const got = await request(ctx.app).get(ok.body.url).set(auth(owner.token));
    expect(got.status).toBe(200);
    expect(got.headers['content-type']).toBe('image/jpeg');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect(got.headers['content-security-policy']).toContain('sandbox');
    expect(Buffer.from(got.body).includes('GPS-SECRET')).toBe(false);
    expect((await request(ctx.app).get(ok.body.url).set(auth(other.token))).status).toBe(404);
    expect(fs.readdirSync(path.join(dir, 'quarantine'))).toHaveLength(0); // moved out of quarantine

    const exe = await put(owner.token, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]));
    expect(exe.status).toBe(422);
    const virus = await put(owner.token, Buffer.from(`%PDF-1.4\n${EICAR}\n%%EOF\n`));
    expect(virus.status).toBe(422);
    expect((await put(owner.token, jpeg(), '?kind=video')).status).toBe(422);
    const rows = await ctx.deps.db('media_assets').where({ uploader_id: (await ctx.deps.db('users').where({ email: 'mpakiaji@example.com' }).first('id')).id });
    expect(rows.filter((r: { status: string }) => r.status === 'ready')).toHaveLength(1);
    expect(rows.filter((r: { status: string }) => r.status === 'rejected').length).toBeGreaterThanOrEqual(3);
    expect(fs.readdirSync(path.join(dir, 'ready'))).toHaveLength(1);
  });

  it('catches a virus that only the antivirus engine knows, and deletes the file', async () => {
    const owner = await newUser('mmoja@example.com', '+255712000603');
    ctx.deps.scanner = async () => ({ status: 'infected', engine: 'clamd', detail: 'Some.Virus' });
    const r = await put(owner.token, png());
    expect(r.status).toBe(422);
    expect(fs.readdirSync(path.join(dir, 'quarantine'))).toHaveLength(0);
    expect(fs.readdirSync(path.join(dir, 'ready'))).toHaveLength(0);
    expect(await ctx.deps.db('media_assets').where({ status: 'rejected', reject_reason: 'virus' }).count<{ count: string }[]>('id as count')).toEqual([{ count: '1' }]);
  });

  it('fails closed: if the scanner is down the file waits in quarantine and is not served, then is scanned later', async () => {
    const owner = await newUser('mwili@example.com', '+255712000604');
    ctx.deps.scanner = async () => ({ status: 'unavailable', engine: 'clamd', detail: 'down' });
    const r = await put(owner.token, png());
    expect(r.status).toBe(202);
    expect((await request(ctx.app).get(`/v1/media/${r.body.id}`).set(auth(owner.token))).status).toBe(404);
    expect((await request(ctx.app).get(`/v1/uploads/${r.body.id}`).set(auth(owner.token))).body.status).toBe('checking');
    expect(fs.readdirSync(path.join(dir, 'quarantine'))).toHaveLength(1);
    expect(await rescanAll(ctx.deps)).toMatchObject({ waiting: 1, ready: 0 });
    ctx.deps.scanner = async () => ({ status: 'clean', engine: 'clamd' });
    expect(await rescanAll(ctx.deps)).toMatchObject({ ready: 1, waiting: 0 });
    expect((await request(ctx.app).get(`/v1/media/${r.body.id}`).set(auth(owner.token))).status).toBe(200);
    expect((await request(ctx.app).delete(`/v1/media/${r.body.id}`).set(auth(owner.token))).status).toBe(204);
    expect((await request(ctx.app).get(`/v1/media/${r.body.id}`).set(auth(owner.token))).status).toBe(404);
    expect(fs.readdirSync(path.join(dir, 'ready'))).toHaveLength(0);
  });

  it('only lets adults upload, and refuses files over the size limit', async () => {
    const teen = await newUser('kijana@example.com', '+255712000605', `${new Date().getFullYear() - 15}-01-15`).catch(() => null);
    if (teen) expect([401, 403]).toContain((await put(teen.token, jpeg())).status);
    const owner = await newUser('mkubwa@example.com', '+255712000606');
    const big = Buffer.concat([jpeg().subarray(0, 30), Buffer.alloc(9 * 1024 * 1024, 1)]);
    expect([413, 422]).toContain((await put(owner.token, big, '?kind=image')).status);
  });

  it('puts photos on posts: only your own checked pictures, shown to everyone only while the post is public', async () => {
    const owner = await newUser('mpiga@example.com', '+255712000607');
    const other = await newUser('jirani2@example.com', '+255712000608');
    expect((await request(ctx.app).get('/v1/uploads/status')).body.enabled).toBe(true);
    const a = await put(owner.token, jpeg(), '?kind=image');
    const b = await put(owner.token, png(), '?kind=image');
    const doc = await put(owner.token, pdf(), '?kind=document');
    expect([a.status, b.status, doc.status]).toEqual([201, 201, 201]);
    // not on a post yet: nobody else can see it
    expect((await request(ctx.app).get(a.body.url)).status).toBe(404);
    expect((await request(ctx.app).get(a.body.url).set(auth(other.token))).status).toBe(404);

    const mine = (t: string, extra: object) => request(ctx.app).post('/v1/posts').set(auth(t)).send({ body: 'Asante Mungu kwa siku hii', ...extra });
    expect((await mine(other.token, { mediaIds: [a.body.id] })).status).toBe(422); // not their picture
    expect((await mine(owner.token, { mediaIds: [doc.body.id] })).status).toBe(422); // a PDF is not a photo
    expect((await mine(owner.token, { mediaIds: ['6f2f2f2f-2f2f-4f2f-8f2f-2f2f2f2f2f2f'] })).status).toBe(422);
    expect((await mine(owner.token, { body: '', mediaIds: [] })).status).toBe(400);
    const post = await mine(owner.token, { mediaIds: [a.body.id, b.body.id] });
    expect(post.status).toBe(201);
    expect((await mine(owner.token, { mediaIds: [a.body.id] })).status).toBe(422); // already used

    const feed = await request(ctx.app).get('/v1/feed');
    const p = feed.body.posts.find((x: { id: string }) => x.id === post.body.id);
    expect(p.kind).toBe('photo');
    expect(p.photos.map((x: { id: string }) => x.id)).toEqual([a.body.id, b.body.id]);
    const open = await request(ctx.app).get(p.photos[0].url); // no sign-in needed
    expect(open.status).toBe(200);
    expect(open.headers['x-content-type-options']).toBe('nosniff');
    expect(open.headers['content-security-policy']).toContain('sandbox');
    expect((await request(ctx.app).get(`/v1/media/${doc.body.id}`)).status).toBe(404); // PDF was never on a post

    expect((await request(ctx.app).delete(`/v1/posts/${post.body.id}`).set(auth(owner.token))).status).toBe(204);
    expect((await request(ctx.app).get(p.photos[0].url)).status).toBe(404);
    expect((await request(ctx.app).get(p.photos[0].url).set(auth(owner.token))).status).toBe(200); // still yours
  });
});
