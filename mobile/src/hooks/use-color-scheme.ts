import { useColorScheme as useSystemColorScheme } from 'react-native';
import { usePrefs } from '@/prefs/store';

/** The colour scheme to show: the person's choice in Settings, or the phone's own setting by default. */
export function useColorScheme(): 'light' | 'dark' {
  const system = useSystemColorScheme();
  const { prefs } = usePrefs();
  if (prefs.theme === 'light' || prefs.theme === 'dark') return prefs.theme;
  return system === 'dark' ? 'dark' : 'light';
}
