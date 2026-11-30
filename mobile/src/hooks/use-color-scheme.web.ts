import { useColorScheme as useRNColorScheme } from 'react-native';

import { useIsClient } from './use-is-client';

/**
 * Web is rendered on the server first, where the colour scheme is unknown.
 * Use 'light' for that first render, then the real value once running in the browser.
 */
export function useColorScheme() {
  const client = useIsClient();
  const colorScheme = useRNColorScheme();
  return client ? colorScheme : 'light';
}
