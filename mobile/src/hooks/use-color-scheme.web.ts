import { useEffect, useState } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';
import { usePrefs } from '@/prefs/store';

/**
 * To support static rendering, this value needs to be re-calculated on the client side for web.
 * The person's choice in Settings wins; by default the phone's own setting is followed.
 */
export function useColorScheme(): 'light' | 'dark' {
  const [hasHydrated, setHasHydrated] = useState(false);
  useEffect(() => {
    setHasHydrated(true);
  }, []);
  const system = useRNColorScheme();
  const { prefs } = usePrefs();
  if (prefs.theme === 'light' || prefs.theme === 'dark') return prefs.theme;
  return hasHydrated && system === 'dark' ? 'dark' : 'light';
}
