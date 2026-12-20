import { BOOKS, bookOf } from './books';

// Reading plans. Each plan is a list of days, and each day is a list of chapter keys like "PSA.23".
// Progress is worked out from the chapters you have marked as read, so nothing extra is stored but the plan you picked.
export type Plan = { id: string; en: string; sw: string; descEn: string; descSw: string; days: string[][] };

function chaptersOf(codes: string[]): string[] {
  const out: string[] = [];
  for (const code of codes) {
    const b = bookOf(code);
    if (b) for (let c = 1; c <= b.chapters; c++) out.push(`${code}.${c}`);
  }
  return out;
}

function split(chapters: string[], dayCount: number): string[][] {
  const days: string[][] = [];
  for (let d = 0; d < dayCount; d++) {
    const from = Math.floor((d * chapters.length) / dayCount);
    const to = Math.floor(((d + 1) * chapters.length) / dayCount);
    days.push(chapters.slice(from, to));
  }
  return days;
}

const NT = BOOKS.filter((b) => !b.ot).map((b) => b.code);

export const PLANS: Plan[] = [
  { id: 'john21', en: 'John in 21 days', sw: 'Yohana kwa siku 21', descEn: 'One chapter a day. A good start.', descSw: 'Sura moja kila siku. Mwanzo mzuri.', days: split(chaptersOf(['JHN']), 21) },
  { id: 'mark16', en: 'Mark in 16 days', sw: 'Marko kwa siku 16', descEn: 'The shortest Gospel, one chapter a day.', descSw: 'Injili fupi zaidi, sura moja kila siku.', days: split(chaptersOf(['MRK']), 16) },
  { id: 'psalms30', en: 'Psalms in 30 days', sw: 'Zaburi kwa siku 30', descEn: 'Five psalms a day. Prayer and praise.', descSw: 'Zaburi tano kila siku. Maombi na sifa.', days: split(chaptersOf(['PSA']), 30) },
  { id: 'proverbs31', en: 'Proverbs in 31 days', sw: 'Methali kwa siku 31', descEn: 'One chapter a day, for wisdom.', descSw: 'Sura moja kila siku, kwa hekima.', days: split(chaptersOf(['PRO']), 31) },
  { id: 'nt90', en: 'New Testament in 90 days', sw: 'Agano Jipya kwa siku 90', descEn: 'About three chapters a day.', descSw: 'Takriban sura tatu kila siku.', days: split(chaptersOf(NT), 90) },
];

export const planOf = (id: string) => PLANS.find((p) => p.id === id);

/** Whole days since the start date (0 = the first day). */
export function dayIndex(start: string, today = new Date()): number {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${today.toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86400000));
}

export function dayDone(day: string[], read: Record<string, string>): boolean {
  return day.length > 0 && day.every((k) => !!read[k]);
}

export function doneDays(plan: Plan, read: Record<string, string>): number {
  return plan.days.filter((d) => dayDone(d, read)).length;
}

/** The first day that is not finished, or null when the whole plan is done. */
export function nextDay(plan: Plan, read: Record<string, string>): number | null {
  const i = plan.days.findIndex((d) => !dayDone(d, read));
  return i < 0 ? null : i;
}
