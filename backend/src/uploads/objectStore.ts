import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Config } from '../config.js';

/**
 * Where uploaded files live when they are not on the server's own disk. This is the only file that knows about
 * Cloudflare R2 (it speaks R2's S3-compatible API). The rest of the app only sees this small interface, so another
 * store can be swapped in without touching the upload rules.
 *
 * The bucket is private. Nothing here ever makes a file public: the API reads files and serves them after its own checks.
 */
export interface ObjectStore {
  readonly provider: 'r2' | 'memory';
  /** A short-lived link that lets the app send ONE file to ONE exact key, of an exact size. */
  presignPut(key: string, opts: { contentLength: number; expiresIn: number }): Promise<string>;
  head(key: string): Promise<{ size: number } | null>;
  get(key: string): Promise<Buffer | null>;
  /** Bytes start..end (inclusive) only, so a video player asking for a part never loads the whole file. */
  getRange(key: string, start: number, end: number): Promise<Buffer | null>;
  put(key: string, bytes: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Every direct upload is sent as plain bytes. The real type is worked out later from the bytes themselves. */
export const UPLOAD_CONTENT_TYPE = 'application/octet-stream';

const notFound = (e: unknown) => {
  const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
  return err?.name === 'NotFound' || err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404;
};

export function createR2Store(config: Config): ObjectStore {
  const endpoint = config.R2_ENDPOINT ?? `https://${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const bucket = config.R2_BUCKET!;
  const client = new S3Client({
    region: 'auto',
    endpoint,
    credentials: { accessKeyId: config.R2_ACCESS_KEY_ID!, secretAccessKey: config.R2_SECRET_ACCESS_KEY! },
  });
  return {
    provider: 'r2',
    presignPut: (key, { contentLength, expiresIn }) =>
      getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: UPLOAD_CONTENT_TYPE, ContentLength: contentLength }), {
        expiresIn,
        // Sign these too, so the link cannot be used for a different type or size.
        signableHeaders: new Set(['content-type', 'content-length']),
      }),
    async head(key) {
      try {
        const r = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { size: Number(r.ContentLength ?? 0) };
      } catch (e) {
        if (notFound(e)) return null;
        throw e;
      }
    },
    async get(key) {
      try {
        const r = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return r.Body ? Buffer.from(await r.Body.transformToByteArray()) : null;
      } catch (e) {
        if (notFound(e)) return null;
        throw e;
      }
    },
    async getRange(key, start, end) {
      try {
        const r = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=${start}-${end}` }));
        return r.Body ? Buffer.from(await r.Body.transformToByteArray()) : null;
      } catch (e) {
        if (notFound(e)) return null;
        throw e;
      }
    },
    async put(key, bytes, contentType) {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: contentType, ContentLength: bytes.length }));
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

/** For tests and local runs without Cloudflare: keeps files in memory. */
export function createMemoryStore(): ObjectStore & { files: Map<string, Buffer>; presigned: string[] } {
  const files = new Map<string, Buffer>();
  const presigned: string[] = [];
  return {
    provider: 'memory',
    files,
    presigned,
    async presignPut(key, { contentLength, expiresIn }) {
      const url = `https://memory.invalid/${key}?size=${contentLength}&expires=${expiresIn}`;
      presigned.push(url);
      return url;
    },
    async head(key) {
      const b = files.get(key);
      return b ? { size: b.length } : null;
    },
    async get(key) {
      return files.get(key) ?? null;
    },
    async getRange(key, start, end) {
      return files.get(key)?.subarray(start, end + 1) ?? null;
    },
    async put(key, bytes) {
      files.set(key, Buffer.from(bytes));
    },
    async delete(key) {
      files.delete(key);
    },
  };
}

export function createObjectStore(config: Config): ObjectStore | null {
  return config.STORAGE_DRIVER === 'r2' ? createR2Store(config) : null;
}
