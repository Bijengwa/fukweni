import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { api } from '@/auth/api';

/** How many notifications are unread. Checked each time the screen comes into view. */
export function useUnread(signedIn: boolean): number {
  const [n, setN] = useState(0);
  useFocusEffect(
    useCallback(() => {
      if (!signedIn) { setN(0); return; }
      let live = true;
      api<{ unread: number }>('/v1/me/notifications/count').then((r) => live && setN(r.unread)).catch(() => undefined);
      return () => { live = false; };
    }, [signedIn]),
  );
  return n;
}
