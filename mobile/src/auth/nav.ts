import { useRouter, type Href } from 'expo-router';
import { useCallback } from 'react';

import type { Me } from './context';

/** Where an account in this stage should be: finish the code check, wait for a parent, or back to the app. */
export function routeForStage(me: Me | null): Href {
  if (me?.account_stage === 'needs_verification') return '/verify';
  if (me?.account_stage === 'waiting_parent') return '/ask-parent';
  return '/';
}

/** After sign in, sign up, a code check or sign out: close the sign-in screens and go where the account needs. */
export function useFinishAuth() {
  const router = useRouter();
  return useCallback(
    (me: Me | null) => {
      const to = routeForStage(me);
      if (to === '/') {
        if (router.canDismiss()) router.dismissAll();
        router.navigate('/');
      } else {
        router.replace(to);
      }
    },
    [router],
  );
}

/** Go back, or to a fallback screen when there is nothing to go back to. */
export function useBack(fallback: '/profile' | '/sign-in') {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace(fallback));
}
