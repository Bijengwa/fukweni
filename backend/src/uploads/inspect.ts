// Built-in checks for every uploaded file. They work from the file's own bytes and never trust the
// file name or the type the sender claims. Anything not on the allow list is refused.
// This is the first layer. The second layer is the antivirus scan (see scanner.ts).

export type Kind = 'image' | 'document' | 'audio' | 'video';
export type Detected = { kind: Kind; mime: string; ext: string };
export type Inspection = { ok: true; kind: Kind; mime: string; ext: string; bytes: Buffer; notes: string[] } | { ok: false; reason: string };

export const MAX_BYTES: Record<Kind, number> = {
  image: 8 * 1024 * 1024,
  document: 15 * 1024 * 1024,
  audio: 25 * 1024 * 1024,
  video: 50 * 1024 * 1024,
};

const ascii = (b: Buffer, from: number, to: number) => b.subarray(from, to).toString('latin1');
const byte = (b: Buffer, i: number): number => b[i] ?? 0;

/** Work out what the file really is from its first bytes. null = not an allowed type. */
export function detect(b: Buffer): Detected | null {
  if (b.length < 12) return null;
  if (byte(b, 0) === 0xff && byte(b, 1) === 0xd8 && byte(b, 2) === 0xff) return { kind: 'image', mime: 'image/jpeg', ext: 'jpg' };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: 'image', mime: 'image/png', ext: 'png' };
  const head6 = ascii(b, 0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return { kind: 'image', mime: 'image/gif', ext: 'gif' };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return { kind: 'image', mime: 'image/webp', ext: 'webp' };
  if (ascii(b, 0, 5) === '%PDF-') return { kind: 'document', mime: 'application/pdf', ext: 'pdf' };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE') return { kind: 'audio', mime: 'audio/wav', ext: 'wav' };
  if (ascii(b, 0, 4) === 'OggS') return { kind: 'audio', mime: 'audio/ogg', ext: 'ogg' };
  if (ascii(b, 0, 3) === 'ID3' || (byte(b, 0) === 0xff && (byte(b, 1) & 0xe0) === 0xe0)) return { kind: 'audio', mime: 'audio/mpeg', ext: 'mp3' };
  if (ascii(b, 4, 8) === 'ftyp') {
    const brand = ascii(b, 8, 12);
    if (brand === 'M4A ' || brand === 'M4B ') return { kind: 'audio', mime: 'audio/mp4', ext: 'm4a' };
    if (brand === 'qt  ') return { kind: 'video', mime: 'video/quicktime', ext: 'mov' };
    return { kind: 'video', mime: 'video/mp4', ext: 'mp4' };
  }
  if (byte(b, 0) === 0x1a && byte(b, 1) === 0x45 && byte(b, 2) === 0xdf && byte(b, 3) === 0xa3) return { kind: 'video', mime: 'video/webm', ext: 'webm' };
  return null;
}

/** Why a file that did not match any allowed type is refused (to give a clear message). */
export function whyUnknown(b: Buffer): string {
  const head = ascii(b, 0, Math.min(b.length, 512)).toLowerCase();
  if (byte(b, 0) === 0x4d && byte(b, 1) === 0x5a) return 'Program files are not allowed.';
  if (byte(b, 0) === 0x7f && ascii(b, 1, 4) === 'ELF') return 'Program files are not allowed.';
  if (head.startsWith('#!')) return 'Script files are not allowed.';
  if (byte(b, 0) === 0x50 && byte(b, 1) === 0x4b) return 'Zip and Office files are not allowed.';
  if (ascii(b, 0, 4) === 'Rar!' || (byte(b, 0) === 0x37 && byte(b, 1) === 0x7a) || (byte(b, 0) === 0x1f && byte(b, 1) === 0x8b)) return 'Archive files are not allowed.';
  if (/<\s*(script|html|svg|\?php|iframe)/.test(head)) return 'Web page and script files are not allowed.';
  return 'This file type is not allowed. Use a JPEG, PNG, GIF, WebP, PDF, MP3, M4A, WAV, OGG, MP4 or WebM file.';
}

// Text that must never sit inside a picture, sound or video: a sign someone hid a script in it.
const HIDDEN_CODE = [/<script/i, /<\?php/i, /<html/i, /<iframe/i, /javascript:/i, /\beval\s*\(/i, /powershell/i, /cmd\.exe/i, /\/bin\/(ba)?sh/i];
function hasHiddenCode(b: Buffer): boolean {
  const s = b.toString('latin1');
  return HIDDEN_CODE.some((re) => re.test(s));
}

// EICAR is the standard harmless test file every antivirus must catch. We catch it here too, so tests work without an engine.
export const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

/** JPEG: keep only the picture. Removes EXIF (including GPS place), comments and anything after the end marker. */
function cleanJpeg(b: Buffer): Buffer | string {
  const out: Buffer[] = [Buffer.from([0xff, 0xd8])];
  let i = 2;
  while (i < b.length) {
    if (byte(b, i) !== 0xff) return 'The picture is damaged.';
    while (byte(b, i) === 0xff) i += 1;
    const m = byte(b, i);
    i += 1;
    if (m === 0xd9) return Buffer.concat([...out, Buffer.from([0xff, 0xd9])]);
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { out.push(Buffer.from([0xff, m])); continue; }
    if (i + 2 > b.length) return 'The picture is damaged.';
    const len = b.readUInt16BE(i);
    if (len < 2 || i + len > b.length) return 'The picture is damaged.';
    const seg = b.subarray(i - 2, i + len);
    if (m === 0xda) {
      // Start of scan: the picture data follows until the end marker (an 0xFF followed by a non-zero, non-restart byte).
      let j = i + len;
      while (j < b.length - 1) {
        if (byte(b, j) === 0xff && byte(b, j + 1) !== 0x00 && !(byte(b, j + 1) >= 0xd0 && byte(b, j + 1) <= 0xd7) && byte(b, j + 1) !== 0xff) break;
        j += 1;
      }
      if (j >= b.length - 1 || byte(b, j + 1) !== 0xd9) return 'The picture is damaged.';
      return Buffer.concat([...out, seg, b.subarray(i + len, j), Buffer.from([0xff, 0xd9])]);
    }
    const keep = !(m === 0xe1 || m === 0xe2 || (m >= 0xe3 && m <= 0xef) || m === 0xfe); // drop APP1..APP15 and comments; keep APP0 (JFIF)
    if (keep) out.push(seg);
    i += len;
  }
  return 'The picture is damaged.';
}

/** PNG: check every block, drop text and EXIF blocks, cut anything after the end block. */
function cleanPng(b: Buffer): Buffer | string {
  const out: Buffer[] = [b.subarray(0, 8)];
  let i = 8;
  let first = true;
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i);
    const type = ascii(b, i + 4, i + 8);
    if (len > 0x7fffffff || i + 12 + len > b.length) return 'The picture is damaged.';
    if (first && type !== 'IHDR') return 'The picture is damaged.';
    first = false;
    if (!['tEXt', 'zTXt', 'iTXt', 'eXIf'].includes(type)) out.push(b.subarray(i, i + 12 + len));
    i += 12 + len;
    if (type === 'IEND') return Buffer.concat(out);
  }
  return 'The picture is damaged.';
}

function checkWebp(b: Buffer): Buffer | string {
  const size = b.readUInt32LE(4) + 8;
  if (size > b.length || size < 20) return 'The picture is damaged.';
  return b.subarray(0, size); // cut anything after the real end
}

function checkGif(b: Buffer): Buffer | string {
  return byte(b, b.length - 1) === 0x3b ? b : 'The picture is damaged.';
}

// PDF names that can run code, open files or hide content. Names can be spelled with #xx codes, so decode before comparing.
const PDF_BANNED = new Set(['JavaScript', 'JS', 'Launch', 'OpenAction', 'AA', 'EmbeddedFile', 'EmbeddedFiles', 'RichMedia', 'XFA', 'SubmitForm', 'ImportData', 'GoToR', 'GoToE', 'ObjStm', 'Encrypt', 'AcroForm', 'Movie', 'Sound', 'Rendition', 'FileAttachment']);
function checkPdf(b: Buffer): string | null {
  const s = b.toString('latin1');
  if (!/%%EOF\s*$/.test(s.slice(-64))) return 'The PDF is damaged or has extra data after its end.';
  for (const m of s.matchAll(/\/([A-Za-z0-9#_.+-]{1,40})/g)) {
    const name = (m[1] ?? '').replace(/#([0-9a-fA-F]{2})/g, (_x, h: string) => String.fromCharCode(parseInt(h, 16)));
    if (PDF_BANNED.has(name)) return 'This PDF has scripts, forms, attachments or hidden parts. Save it as a plain PDF, or send photos of the pages.';
  }
  return null;
}

/** MP4/M4A/MOV: the top-level boxes must add up to exactly the file. */
function checkIsoBoxes(b: Buffer): string | null {
  let i = 0;
  let sawMoov = false;
  while (i < b.length) {
    if (i + 8 > b.length) return 'The file is damaged.';
    let size = b.readUInt32BE(i);
    const type = ascii(b, i + 4, i + 8);
    if (size === 1) {
      if (i + 16 > b.length) return 'The file is damaged.';
      const big = b.readBigUInt64BE(i + 8);
      if (big > BigInt(b.length)) return 'The file is damaged.';
      size = Number(big);
    } else if (size === 0) size = b.length - i;
    if (size < 8 || i + size > b.length) return 'The file is damaged.';
    if (type === 'moov') sawMoov = true;
    i += size;
  }
  return sawMoov ? null : 'The file is damaged.';
}

/**
 * Check one uploaded file. Returns a cleaned copy to store (pictures lose hidden place data and extra bytes),
 * or the reason it was refused.
 */
export function inspectUpload(input: Buffer, wanted?: Kind): Inspection {
  if (input.length === 0) return { ok: false, reason: 'The file is empty.' };
  const d = detect(input);
  if (!d) return { ok: false, reason: whyUnknown(input) };
  if (wanted && wanted !== d.kind) return { ok: false, reason: `This is not a ${wanted} file.` };
  if (input.length > MAX_BYTES[d.kind]) return { ok: false, reason: `This file is too big. The most for a ${d.kind} is ${Math.round(MAX_BYTES[d.kind] / 1048576)} MB.` };
  if (input.toString('latin1').includes(EICAR)) return { ok: false, reason: 'A virus was found in this file.' };
  const notes: string[] = [];
  let bytes: Buffer = input;

  if (d.kind === 'document') {
    const bad = checkPdf(input);
    if (bad) return { ok: false, reason: bad };
  } else {
    if (hasHiddenCode(input)) return { ok: false, reason: 'This file has hidden code inside it.' };
    if (d.mime === 'image/jpeg' || d.mime === 'image/png' || d.mime === 'image/webp' || d.mime === 'image/gif') {
      const r = d.mime === 'image/jpeg' ? cleanJpeg(input) : d.mime === 'image/png' ? cleanPng(input) : d.mime === 'image/webp' ? checkWebp(input) : checkGif(input);
      if (typeof r === 'string') return { ok: false, reason: r };
      if (r.length !== input.length) notes.push('cleaned');
      bytes = r;
    } else if (d.ext === 'mp4' || d.ext === 'm4a' || d.ext === 'mov') {
      const bad = checkIsoBoxes(input);
      if (bad) return { ok: false, reason: bad };
    }
  }
  return { ok: true, kind: d.kind, mime: d.mime, ext: d.ext, bytes, notes };
}
