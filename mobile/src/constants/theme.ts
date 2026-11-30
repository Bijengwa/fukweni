/**
 * Fukweni colours, taken from the prototype (prototype/Main.dc.html).
 * Calm beach in the day, deep ocean at night. The app follows the phone's
 * light or dark mode automatically.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#0F2A33',
    textSecondary: '#4E6369',
    background: '#F6F4EE',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#E6F4F7',
    line: '#E4E7E2',
    accent: '#0E7490',
    onAccent: '#FFFFFF',
    accentLine: '#BFE3EC',
    sand: '#EFE7D6',
    wave1: '#BFE6EE',
    wave2: '#D6EFF4',
    wave3: '#E8F5F7',
  },
  dark: {
    text: '#E3F1F4',
    textSecondary: '#97B3BA',
    background: '#07171D',
    backgroundElement: '#0F2730',
    backgroundSelected: '#123A46',
    line: '#1E3B45',
    accent: '#5CC8DE',
    onAccent: '#04202A',
    accentLine: '#24576A',
    sand: '#2B2A22',
    wave1: '#0F3A47',
    wave2: '#0C2F3A',
    wave3: '#0A2530',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;
export type Palette = (typeof Colors)['light'] | (typeof Colors)['dark'];

export const Fonts = Platform.select({
  ios: { sans: 'system-ui', serif: 'ui-serif', rounded: 'ui-rounded', mono: 'ui-monospace' },
  default: { sans: 'normal', serif: 'serif', rounded: 'normal', mono: 'monospace' },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
