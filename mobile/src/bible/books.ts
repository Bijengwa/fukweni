// The 66 books with their OSIS codes (the codes the backend stores), English and Swahili names, and chapter counts.
export type Book = { code: string; en: string; sw: string; chapters: number; ot: boolean };

const B: [string, string, string, number][] = [
  ['GEN', 'Genesis', 'Mwanzo', 50], ['EXO', 'Exodus', 'Kutoka', 40], ['LEV', 'Leviticus', 'Walawi', 27], ['NUM', 'Numbers', 'Hesabu', 36],
  ['DEU', 'Deuteronomy', 'Kumbukumbu la Torati', 34], ['JOS', 'Joshua', 'Yoshua', 24], ['JDG', 'Judges', 'Waamuzi', 21], ['RUT', 'Ruth', 'Ruthu', 4],
  ['1SA', '1 Samuel', '1 Samweli', 31], ['2SA', '2 Samuel', '2 Samweli', 24], ['1KI', '1 Kings', '1 Wafalme', 22], ['2KI', '2 Kings', '2 Wafalme', 25],
  ['1CH', '1 Chronicles', '1 Mambo ya Nyakati', 29], ['2CH', '2 Chronicles', '2 Mambo ya Nyakati', 36], ['EZR', 'Ezra', 'Ezra', 10], ['NEH', 'Nehemiah', 'Nehemia', 13],
  ['EST', 'Esther', 'Esta', 10], ['JOB', 'Job', 'Ayubu', 42], ['PSA', 'Psalms', 'Zaburi', 150], ['PRO', 'Proverbs', 'Methali', 31],
  ['ECC', 'Ecclesiastes', 'Mhubiri', 12], ['SNG', 'Song of Solomon', 'Wimbo Ulio Bora', 8], ['ISA', 'Isaiah', 'Isaya', 66], ['JER', 'Jeremiah', 'Yeremia', 52],
  ['LAM', 'Lamentations', 'Maombolezo', 5], ['EZK', 'Ezekiel', 'Ezekieli', 48], ['DAN', 'Daniel', 'Danieli', 12], ['HOS', 'Hosea', 'Hosea', 14],
  ['JOL', 'Joel', 'Yoeli', 3], ['AMO', 'Amos', 'Amosi', 9], ['OBA', 'Obadiah', 'Obadia', 1], ['JON', 'Jonah', 'Yona', 4],
  ['MIC', 'Micah', 'Mika', 7], ['NAM', 'Nahum', 'Nahumu', 3], ['HAB', 'Habakkuk', 'Habakuki', 3], ['ZEP', 'Zephaniah', 'Sefania', 3],
  ['HAG', 'Haggai', 'Hagai', 2], ['ZEC', 'Zechariah', 'Zekaria', 14], ['MAL', 'Malachi', 'Malaki', 4],
  ['MAT', 'Matthew', 'Mathayo', 28], ['MRK', 'Mark', 'Marko', 16], ['LUK', 'Luke', 'Luka', 24], ['JHN', 'John', 'Yohana', 21],
  ['ACT', 'Acts', 'Matendo', 28], ['ROM', 'Romans', 'Warumi', 16], ['1CO', '1 Corinthians', '1 Wakorintho', 16], ['2CO', '2 Corinthians', '2 Wakorintho', 13],
  ['GAL', 'Galatians', 'Wagalatia', 6], ['EPH', 'Ephesians', 'Waefeso', 6], ['PHP', 'Philippians', 'Wafilipi', 4], ['COL', 'Colossians', 'Wakolosai', 4],
  ['1TH', '1 Thessalonians', '1 Wathesalonike', 5], ['2TH', '2 Thessalonians', '2 Wathesalonike', 3], ['1TI', '1 Timothy', '1 Timotheo', 6], ['2TI', '2 Timothy', '2 Timotheo', 4],
  ['TIT', 'Titus', 'Tito', 3], ['PHM', 'Philemon', 'Filemoni', 1], ['HEB', 'Hebrews', 'Waebrania', 13], ['JAS', 'James', 'Yakobo', 5],
  ['1PE', '1 Peter', '1 Petro', 5], ['2PE', '2 Peter', '2 Petro', 3], ['1JN', '1 John', '1 Yohana', 5], ['2JN', '2 John', '2 Yohana', 1],
  ['3JN', '3 John', '3 Yohana', 1], ['JUD', 'Jude', 'Yuda', 1], ['REV', 'Revelation', 'Ufunuo', 22],
];

export const BOOKS: Book[] = B.map(([code, en, sw, chapters], i) => ({ code, en, sw, chapters, ot: i < 39 }));
const BY_CODE = new Map(BOOKS.map((b) => [b.code, b]));
export const bookOf = (code: string) => BY_CODE.get(code);

/** "PSA.23.1" becomes "Psalms 23:1", and "PSA.23.1-PSA.23.6" becomes "Psalms 23:1-6". */
export function verseLabel(osis: string, lang: 'en' | 'sw' = 'en'): string {
  const [a, b] = osis.split('-');
  const [bk, ch, vs] = (a ?? '').split('.');
  const name = bookOf(bk ?? '')?.[lang] ?? bk ?? '';
  if (!b) return `${name} ${ch}:${vs}`;
  const [bk2, ch2, vs2] = b.split('.');
  if (bk2 === bk && ch2 === ch) return `${name} ${ch}:${vs}-${vs2}`;
  return `${name} ${ch}:${vs}-${bookOf(bk2 ?? '')?.[lang] ?? bk2} ${ch2}:${vs2}`;
}

const squash = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

/**
 * What a person types, in English or Swahili: "John 3:16", "Yohana 3:16-18", "ps 23 1", "1 Kor 13:4".
 * Becomes the stored form ("JHN.3.16", "JHN.3.16-JHN.3.18"), or null if it is not a real verse place.
 */
export function parseVerse(text: string): string | null {
  const m = /^\s*(.+?)\s*(\d{1,3})\s*[:. ]\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\s*$/.exec(text);
  if (!m) return null;
  const want = squash(m[1]!);
  if (want.length < 2) return null;
  const book =
    BOOKS.find((b) => squash(b.en) === want || squash(b.sw) === want || squash(b.code) === want) ??
    BOOKS.find((b) => squash(b.en).startsWith(want) || squash(b.sw).startsWith(want));
  if (!book) return null;
  const ch = Number(m[2]);
  const vs = Number(m[3]);
  const to = m[4] ? Number(m[4]) : null;
  if (ch < 1 || ch > book.chapters || vs < 1 || vs > 176 || (to !== null && (to <= vs || to > 176))) return null;
  return to ? `${book.code}.${ch}.${vs}-${book.code}.${ch}.${to}` : `${book.code}.${ch}.${vs}`;
}
