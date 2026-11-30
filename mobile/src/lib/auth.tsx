import { useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, ApiError, refreshSession, tokenStore, type ProfileUnit, type Tokens, type User } from './api';

type AuthState =
  | { status: 'loading' }
  | { status: 'guest' }
  | { status: 'signed_in'; user: User; profiles: ProfileUnit[]; pendingInvites: number };

type AuthContextValue = {
  state: AuthState;
  /** Who the person is acting as: null = themselves, or a church / organization id. */
  actingAs: string | null;
  setActingAs: (unitId: string | null) => void;
  /** Save tokens from a successful login, then load the profile. */
  signIn: (tokens: Tokens) => Promise<void>;
  /** Reload user, profiles and invite count. */
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [actingAs, setActingAs] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const me = await api.me();
      setState({ status: 'signed_in', ...me });
      setActingAs((cur) => (cur && me.profiles.some((p) => p.id === cur) ? cur : null));
    } catch (e) {
      // Offline: keep whatever we had rather than logging the person out.
      if (e instanceof ApiError && e.status === 0) {
        setState((s) => (s.status === 'loading' ? { status: 'guest' } : s));
        return;
      }
      setState({ status: 'guest' });
    }
  }, []);

  useEffect(() => {
    tokenStore.onSignedOut(() => {
      setState({ status: 'guest' });
      setActingAs(null);
    });
    (async () => {
      if ((await tokenStore.hasRefreshToken()) && (await refreshSession())) await load();
      else setState({ status: 'guest' });
    })();
  }, [load]);

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      actingAs,
      setActingAs,
      signIn: async (tokens) => {
        await tokenStore.save(tokens);
        await load();
      },
      reload: load,
      signOut: async () => {
        try {
          await api.logout();
        } catch {
          // Already logged out on the server, or offline. Forget the tokens either way.
        }
        await tokenStore.clear();
        setActingAs(null);
        setState({ status: 'guest' });
      },
    }),
    [state, actingAs, load],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/**
 * Browsing is open to everyone. Call this before an action that needs an account
 * (post, ask, follow, join, give, check in). Returns true if the person is logged in;
 * otherwise opens the login screen and returns false.
 */
export function useRequireLogin() {
  const { state } = useAuth();
  const router = useRouter();
  return useCallback(() => {
    if (state.status === 'signed_in') return true;
    router.push('/login');
    return false;
  }, [state.status, router]);
}
