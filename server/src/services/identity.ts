/**
 * Recycled-number check: when a number has not logged in for a long time,
 * the person must also give the account's name.
 */

function words(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

/**
 * True when the typed name matches the stored one well enough:
 * at least two of the stored name's words (or the only word, for one-word names).
 * Order and extra words do not matter, so "Damian Datius" matches "Datius Daniel Damian".
 */
export function nameMatches(stored: string, typed: string): boolean {
  const s = new Set(words(stored));
  const t = new Set(words(typed));
  if (s.size === 0 || t.size === 0) return false;
  let hits = 0;
  for (const w of s) if (t.has(w)) hits++;
  return hits >= Math.min(2, s.size);
}
