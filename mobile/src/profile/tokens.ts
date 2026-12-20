import { useColorScheme } from '@/hooks/use-color-scheme';

/** The colours of the Fukweni prototype (index.html), light and dark. */
export const TOKENS = {
  light: { bg: '#F6F4EE', surface: '#FFFFFF', ink: '#0F2A33', muted: '#4E6369', line: '#E4E7E2', accent: '#0E7490', onAccent: '#FFFFFF', accentLine: '#BFE3EC', soft: '#E6F4F7', sand: '#EFE7D6', night: '#0B3440', warn: '#8A4300', warnBg: '#FCEFDD', good: '#15803D', goodBg: '#DCFCE7', danger: '#DC2626' },
  dark: { bg: '#07171D', surface: '#0F2730', ink: '#E3F1F4', muted: '#97B3BA', line: '#1E3B45', accent: '#5CC8DE', onAccent: '#04202A', accentLine: '#24576A', soft: '#123A46', sand: '#2B2A22', night: '#123A46', warn: '#F6B26B', warnBg: '#3A2A15', good: '#4ADE80', goodBg: '#12361F', danger: '#F87171' },
} as const;
export type Tokens = (typeof TOKENS)['light'] | (typeof TOKENS)['dark'];
export function useTokens(): Tokens {
  return TOKENS[useColorScheme() === 'dark' ? 'dark' : 'light'];
}
export const SERIF = 'Literata, Georgia, serif';

export function initialsOf(name?: string | null, username?: string | null): string {
  const base = (name || username || '?').replace(/[^\p{L}\p{N} ._-]/gu, '');
  const parts = base.split(/[ ._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
}
