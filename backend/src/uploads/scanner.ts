import net from 'node:net';

export type ScanResult = { status: 'clean' | 'infected' | 'unavailable'; engine: string; detail?: string };

/**
 * Antivirus scan through ClamAV (clamd) over its INSTREAM command. The file is streamed; nothing is written to disk by the scanner.
 * "unavailable" means the engine could not be reached. The caller must treat that as NOT clean (fail closed).
 */
export function scanWithClamd(bytes: Buffer, opts: { host: string; port: number; timeoutMs?: number }): Promise<ScanResult> {
  return new Promise((resolve) => {
    const engine = 'clamd';
    let reply = '';
    let settled = false;
    const done = (r: ScanResult) => {
      if (settled) return;
      settled = true;
      sock.destroy();
      resolve(r);
    };
    const sock = net.createConnection({ host: opts.host, port: opts.port });
    sock.setTimeout(opts.timeoutMs ?? 30_000, () => done({ status: 'unavailable', engine, detail: 'timeout' }));
    sock.on('error', (e) => done({ status: 'unavailable', engine, detail: e.message }));
    sock.on('data', (d) => { reply += d.toString('utf8'); });
    sock.on('end', () => {
      const text = reply.replace(/\0/g, '').trim();
      if (/\bOK$/.test(text)) return done({ status: 'clean', engine });
      const m = /:\s*(.+)\s+FOUND$/.exec(text);
      if (m) return done({ status: 'infected', engine, detail: (m[1] ?? '').slice(0, 100) });
      return done({ status: 'unavailable', engine, detail: text.slice(0, 100) || 'no reply' });
    });
    sock.on('connect', () => {
      sock.write('zINSTREAM\0');
      const CHUNK = 64 * 1024;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        const part = bytes.subarray(i, i + CHUNK);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(part.length);
        sock.write(len);
        sock.write(part);
      }
      sock.write(Buffer.alloc(4)); // end of stream
    });
  });
}
