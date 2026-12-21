import { BOOKS } from './books';

// King James Version, public domain. Bundled in the app so it reads offline. Loaded the first time it is needed.
// Swahili: Biblica(R) Open Kiswahili Contemporary Scriptures (Toleo Wazi Neno), CC BY-SA 4.0. See assets/bible/OPEN-NENO-LICENSE.txt.
export type Version = 'kjv' | 'onmm';
type Text = Record<string, string[][]>;
const loaded: Partial<Record<Version, Text>> = {};
function text(version: Version = 'kjv'): Text {
  loaded[version] ??= (version === 'onmm' ? require('../../assets/bible/swhonmm.json') : require('../../assets/bible/kjv.json')) as Text;
  return loaded[version]!;
}

export function chapterVerses(code: string, chapter: number, version: Version = 'kjv'): string[] {
  return text(version)[code]?.[chapter - 1] ?? [];
}

export type Hit = { code: string; chapter: number; verse: number; text: string };

/** Words search: every word must appear in the verse. At most 60 results, in Bible order. */
export function searchBible(query: string, limit = 60, version: Version = 'kjv'): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  const out: Hit[] = [];
  for (const b of BOOKS) {
    const chapters = text(version)[b.code] ?? [];
    for (let c = 0; c < chapters.length; c++) {
      const verses = chapters[c]!;
      for (let v = 0; v < verses.length; v++) {
        const t = verses[v]!;
        const low = t.toLowerCase();
        if (words.every((w) => low.includes(w))) {
          out.push({ code: b.code, chapter: c + 1, verse: v + 1, text: t });
          if (out.length >= limit) return out;
        }
      }
    }
  }
  return out;
}

/** "PSA.23.1" or "PSA.23" or "PSA.23.1-PSA.23.6" to where the reader should open. */
export function parseRef(ref: string | undefined): { code: string; chapter: number; verse?: number; verseEnd?: number } | null {
  if (!ref) return null;
  const [a, b] = ref.split('-');
  const [code, ch, vs] = (a ?? '').split('.');
  if (!code || !BOOKS.some((x) => x.code === code)) return null;
  const chapter = Math.max(1, Number(ch) || 1);
  const verse = vs ? Number(vs) : undefined;
  const verseEnd = b ? Number(b.split('.')[2]) || undefined : undefined;
  return { code, chapter, verse, verseEnd };
}
