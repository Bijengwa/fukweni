import { useSyncExternalStore } from 'react';

const noopSubscribe = () => () => {};

/**
 * False during web server rendering and the first browser render, true after.
 * Use it for things that depend on the screen size or the browser, so the
 * server HTML and the first browser render match. Always true on phones.
 */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}
