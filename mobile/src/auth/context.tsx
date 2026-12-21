import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, clearTokens, hasSession, refreshNow, saveTokens, setSignedOutHandler } from './api';

export type Stage = 'needs_profile' | 'needs_verification' | 'waiting_parent' | 'active';
export interface Me {
  id: string;
  name: string | null;
  birth_date: string | null;
  account_stage: Stage;
  username?: string | null;
  bio?: string | null;
  email?: string | null;
  email_verified?: boolean;
  phone_number?: string | null;
  phone_number_verified?: boolean;
  phone_check_due?: boolean;
  /** The profile photo, a path on the API such as /v1/media/<id>, or null. */
  image?: string | null;
  /** The phone shown to its owner: country (TZ), calling code (+255) and the local part with most digits hidden. */
  phone_country?: string | null;
  phone_dial?: string | null;
  phone_masked?: string | null;
}

interface AuthState {
  me: Me | null;
  loading: boolean;
  reload: () => Promise<Me | null>;
  /** Called after sign-in or sign-up: stores the tokens and loads the profile. */
  completeSignIn: (t: { accessToken: string; accessTokenExpiresIn: number; sessionToken: string }, remember?: boolean) => Promise<Me | null>;
  /** After the account stage changed on the server: new access token, then reload. */
  refreshStage: () => Promise<Me | null>;
  signOut: (all?: boolean) => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const r = await api<{ user: Me }>('/v1/me');
      setMe(r.user);
      return r.user;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setMe(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setSignedOutHandler(() => setMe(null));
    hasSession().then((has) => {
      if (has) void reload();
      else setLoading(false);
    });
  }, [reload]);

  const completeSignIn = useCallback(
    async (t: { accessToken: string; accessTokenExpiresIn: number; sessionToken: string }, remember = true) => {
      await saveTokens(t, remember);
      return reload();
    },
    [reload],
  );

  const refreshStage = useCallback(async () => {
    await refreshNow();
    return reload();
  }, [reload]);

  const signOut = useCallback(async (all = false) => {
    await api(all ? '/v1/auth/logout-all' : '/v1/auth/logout', { body: {} }).catch(() => undefined);
    await clearTokens();
    setMe(null);
  }, []);

  const value = useMemo(() => ({ me, loading, reload, completeSignIn, refreshStage, signOut }), [me, loading, reload, completeSignIn, refreshStage, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
