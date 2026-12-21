import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { guessLanguage } from '@/prefs/region';

// Highlights, notes and chapters read are kept on this phone. They work without an account and offline.
// (Syncing them to your account comes later.)
export type Highlight = 'gold' | 'sky' | 'rose' | 'green';
export type BibleData = {
  highlights: Record<string, Highlight>; // "PSA.23.1" -> colour
  notes: Record<string, string>;
  read: Record<string, string>; // "PSA.23" -> ISO date
  last?: { code: string; chapter: number };
  version?: 'kjv' | 'onmm'; // the Bible you chose; if not chosen, it follows the app language
  plan?: { id: string; start: string }; // the reading plan you picked, and the day you began
};
const KEY = 'fukweni.bible.v1';
const EMPTY: BibleData = { highlights: {}, notes: {}, read: {} };

let cache: BibleData | null = null;
const listeners = new Set<(d: BibleData) => void>();

async function load(): Promise<BibleData> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    cache = raw ? { ...EMPTY, ...(JSON.parse(raw) as BibleData) } : { ...EMPTY };
  } catch {
    cache = { ...EMPTY };
  }
  return cache;
}

async function save(next: BibleData) {
  cache = next;
  listeners.forEach((fn) => fn(next));
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
}

export function useBibleData() {
  const [data, setData] = useState<BibleData>(cache ?? EMPTY);
  useEffect(() => {
    void load().then(setData);
    listeners.add(setData);
    return () => void listeners.delete(setData);
  }, []);
  const update = useCallback(async (fn: (d: BibleData) => BibleData) => save(fn(await load())), []);
  return {
    data,
    setHighlight: (ref: string, colour: Highlight | null) =>
      update((d) => {
        const highlights = { ...d.highlights };
        if (colour) highlights[ref] = colour;
        else delete highlights[ref];
        return { ...d, highlights };
      }),
    setNote: (ref: string, note: string) =>
      update((d) => {
        const notes = { ...d.notes };
        if (note.trim()) notes[ref] = note.trim();
        else delete notes[ref];
        return { ...d, notes };
      }),
    markRead: (chapterKey: string) => update((d) => ({ ...d, read: { ...d.read, [chapterKey]: new Date().toISOString().slice(0, 10) } })),
    unmarkRead: (chapterKey: string) =>
      update((d) => {
        const read = { ...d.read };
        delete read[chapterKey];
        return { ...d, read };
      }),
    setVersion: (version: 'kjv' | 'onmm' | 'auto') =>
      update((d) => {
        if (version !== 'auto') return { ...d, version };
        const { version: _v, ...rest } = d;
        return rest;
      }),
    startPlan: (id: string) => update((d) => ({ ...d, plan: { id, start: new Date().toISOString().slice(0, 10) } })),
    stopPlan: () =>
      update((d) => {
        const { plan: _plan, ...rest } = d;
        return rest;
      }),
    setLast: (code: string, chapter: number) => update((d) => ({ ...d, last: { code, chapter } })),
  };
}

/** The Bible to read: your choice, or by default Swahili (Open Neno) in East Africa and English (KJV) elsewhere (a rough guess from the phone's region). */
export function effectiveVersion(data: BibleData, _lang?: 'en' | 'sw'): 'kjv' | 'onmm' {
  return data.version ?? (guessLanguage() === 'sw' ? 'onmm' : 'kjv');
}
