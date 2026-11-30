import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';

import { secureStorage } from './storage';

/** API address. Set EXPO_PUBLIC_API_URL in mobile/.env (see .env.example). */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3201').replace(/\/$/, '');

const REFRESH_KEY = 'fukweni.refreshToken';
const DEVICE_KEY = 'fukweni.deviceId';

// ---------- types (match server/README.md) ----------

export type User = {
  id: string;
  phone: string | null;
  name: string | null;
  language: 'sw' | 'en';
  isPlatformAdmin: boolean;
};

export type ProfileUnit = {
  id: string;
  kind: 'organization' | 'level' | 'church';
  name: string;
  status: 'pending' | 'verified' | 'rejected';
  roles: string[];
};

export type Tokens = { accessToken: string; refreshToken: string; accessTokenExpiresIn: number };

export type VerifyResult =
  | ({ status: 'signed_in'; isNewUser: boolean; user: User } & Tokens)
  | { status: 'verify_identity'; challengeToken: string; hasName: boolean };

export type Invite = {
  id: string;
  role: string;
  expiresAt: string;
  unit: { id: string; name: string; kind: string };
  invitedBy: string | null;
};

export type DeviceSession = { id: string; deviceName: string | null; lastSeenAt: string; current: boolean };

/** An error from the API, with the short code and a message that can be shown to people. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

// ---------- device id ----------

let deviceIdCache: string | null = null;

/** A random id made once per install. Used for per-device sessions and SMS limits. */
export async function getDeviceId(): Promise<string> {
  if (deviceIdCache) return deviceIdCache;
  let id = await secureStorage.get(DEVICE_KEY);
  if (!id) {
    id = Crypto.randomUUID();
    await secureStorage.set(DEVICE_KEY, id);
  }
  deviceIdCache = id;
  return id;
}

export function getDeviceName(): string {
  return [Device.manufacturer, Device.modelName].filter(Boolean).join(' ') || 'Phone';
}

// ---------- tokens ----------

let accessToken: string | null = null;
let onSignedOut: (() => void) | null = null;

export const tokenStore = {
  async save(t: Tokens) {
    accessToken = t.accessToken;
    await secureStorage.set(REFRESH_KEY, t.refreshToken);
  },
  async clear() {
    accessToken = null;
    await secureStorage.remove(REFRESH_KEY);
  },
  async hasRefreshToken() {
    return !!(await secureStorage.get(REFRESH_KEY));
  },
  /** Called when the server ends the session (logged out elsewhere, token reused, etc.). */
  onSignedOut(cb: () => void) {
    onSignedOut = cb;
  },
};

// ---------- requests ----------

async function rawRequest<T>(method: string, path: string, body?: unknown, token?: string | null): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', 'No connection to Fukweni. Check your internet and try again.');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error ?? 'error', data.message ?? 'Something went wrong. Please try again.', data);
  }
  return data as T;
}

let refreshing: Promise<boolean> | null = null;

/** Get a new access token. Only one refresh runs at a time; others wait for it. */
export function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = (async () => {
      const refreshToken = await secureStorage.get(REFRESH_KEY);
      if (!refreshToken) return false;
      try {
        const t = await rawRequest<Tokens>('POST', '/auth/refresh', { refreshToken });
        await tokenStore.save(t);
        return true;
      } catch (e) {
        // Network trouble: keep the refresh token and try later. Anything else: session is over.
        if (e instanceof ApiError && e.status !== 0) {
          await tokenStore.clear();
          onSignedOut?.();
        }
        return false;
      }
    })().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

/** Request that needs login. Refreshes the access token once if it has expired. */
async function authed<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!accessToken && !(await refreshSession())) throw new ApiError(401, 'unauthorized', 'Please log in.');
  try {
    return await rawRequest<T>(method, path, body, accessToken);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && (await refreshSession())) {
      return rawRequest<T>(method, path, body, accessToken);
    }
    throw e;
  }
}

// ---------- endpoints ----------

export const api = {
  async requestCode(phone: string) {
    return rawRequest<{ phone: string; cooldownSeconds: number; expiresInSeconds: number }>('POST', '/auth/otp/request', {
      phone,
      deviceId: await getDeviceId(),
    });
  },
  async verifyCode(phone: string, code: string) {
    return rawRequest<VerifyResult>('POST', '/auth/otp/verify', {
      phone,
      code,
      deviceId: await getDeviceId(),
      deviceName: getDeviceName(),
    });
  },
  confirmIdentity(challengeToken: string, input: { name: string } | { newOwner: true }) {
    return rawRequest<Extract<VerifyResult, { status: 'signed_in' }>>('POST', '/auth/identity', { challengeToken, ...input });
  },
  logout: () => authed<void>('POST', '/auth/logout'),

  me: () => authed<{ user: User; profiles: ProfileUnit[]; pendingInvites: number }>('GET', '/me'),
  updateMe: (patch: { name?: string; language?: 'sw' | 'en' }) => authed<{ user: User }>('PATCH', '/me', patch),
  sessions: () => authed<{ sessions: DeviceSession[] }>('GET', '/me/sessions'),
  endSession: (id: string) => authed<void>('DELETE', `/me/sessions/${id}`),
  invites: () => authed<{ invites: Invite[] }>('GET', '/me/invites'),
  acceptInvite: (id: string) => authed<{ unitId: string; role: string }>('POST', `/invites/${id}/accept`),
};
