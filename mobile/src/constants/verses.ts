/**
 * Verses shown on the splash screen. One is picked at random on each launch.
 * Text is from the King James Version (public domain).
 */

export type Verse = { text: string; reference: string };

export const SplashVerses: Verse[] = [
  { text: 'He maketh the storm a calm, so that the waves thereof are still.', reference: 'Psalm 107:29' },
  { text: 'Be still, and know that I am God.', reference: 'Psalm 46:10' },
  { text: 'The LORD is my shepherd; I shall not want.', reference: 'Psalm 23:1' },
  { text: 'Come unto me, all ye that labour and are heavy laden, and I will give you rest.', reference: 'Matthew 11:28' },
  { text: 'I can do all things through Christ which strengtheneth me.', reference: 'Philippians 4:13' },
  { text: 'Thy word is a lamp unto my feet, and a light unto my path.', reference: 'Psalm 119:105' },
  { text: 'When thou passest through the waters, I will be with thee.', reference: 'Isaiah 43:2' },
  { text: 'Peace I leave with you, my peace I give unto you.', reference: 'John 14:27' },
];

export function randomVerse(): Verse {
  return SplashVerses[Math.floor(Math.random() * SplashVerses.length)];
}

/** Same verse for the whole day (UTC). Used on web, where the server and browser must agree. */
export function verseOfTheDay(date = new Date()): Verse {
  const day = Math.floor(date.getTime() / 86400_000);
  return SplashVerses[day % SplashVerses.length];
}
