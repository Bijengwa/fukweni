import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { deleteItem, deviceId, getItem, setItem } from './storage';

/**
 * Where the API is. Set EXPO_PUBLIC_API_URL to override. In development we use the same computer that serves the app
 * to the phone (Expo knows its address), because "localhost" on a phone means the phone itself.
 */
function apiBase(): string {
  const set = process.env.EXPO_PUBLIC_API_URL;
  if (set) return set;
  if (Platform.OS === 'web') return `http://${typeof window !== 'undefined' ? window.location.hostname : 'localhost'}:3201`;
  const host = (Constants.expoConfig?.hostUri ?? '').split(':')[0];
  return `http://${host || 'localhost'}:3201`;
}
const BASE = apiBase().replace(/\/$/, '');
const SESSION_KEY = 'fukweni.session';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter?: number;
  readonly fields?: string[];
  constructor(status: number, code: string, message: string, retryAfter?: number, fields?: string[]) {
    super(message);
    this.fields = fields;
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

let accessToken: string | null = null;
let accessExpiresAt = 0;
let refreshing: Promise<boolean> | null = null;
let onSignedOut: () => void = () => {};
// "Remember me" off: the session token is kept in memory only, so closing the app signs you out.
let memorySession: string | null = null;
let persist = true;

export function setSignedOutHandler(fn: () => void) {
  onSignedOut = fn;
}

export async function hasSession(): Promise<boolean> {
  return !!memorySession || !!(await getItem(SESSION_KEY));
}

async function sessionToken(): Promise<string | null> {
  return memorySession ?? (await getItem(SESSION_KEY));
}

/** Pass remember=false at sign-in to keep this session in memory only. Later refreshes keep the same choice. */
export async function saveTokens(t: { accessToken: string; accessTokenExpiresIn: number; sessionToken: string }, remember?: boolean): Promise<void> {
  if (remember !== undefined) persist = remember;
  accessToken = t.accessToken;
  accessExpiresAt = Date.now() + (t.accessTokenExpiresIn - 30) * 1000;
  if (!persist) {
    memorySession = t.sessionToken;
    await deleteItem(SESSION_KEY);
    return;
  }
  memorySession = null;
  // The new session token is stored BEFORE anything else happens, so a crash cannot leave us with a used-up one.
  await setItem(SESSION_KEY, t.sessionToken);
}

export async function clearTokens(): Promise<void> {
  accessToken = null;
  accessExpiresAt = 0;
  memorySession = null;
  persist = true;
  await deleteItem(SESSION_KEY);
}

/** After the account stage changes (for example a contact was verified), get an access token that says so. */
export function refreshNow(): Promise<boolean> {
  accessExpiresAt = 0;
  return refresh();
}

async function raw(path: string, method: string, body: unknown, bearer: string | null) {
  const headers: Record<string, string> = { 'X-Device-Id': await deviceId() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  try {
    return await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (err) {
    // While developing, say exactly what failed so it is easy to fix. Users never see this.
    const detail = __DEV__ ? ` [${method} ${BASE}${path}: ${err instanceof Error ? err.message : String(err)}]` : '';
    throw new ApiError(0, 'network', `No connection. Check your internet and try again.${detail}`);
  }
}

/**
 * Swaps the stored session token for a new one. Only one swap runs at a time: two at once would look like
 * a stolen token to the server and end the session.
 */
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const token = await sessionToken();
        if (!token) return false;
        const res = await raw('/v1/auth/refresh', 'POST', { sessionToken: token }, null);
        if (res.status === 409) {
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
        if (res.ok) {
          await saveTokens(await res.json());
          return true;
        }
        if (res.status === 401 || res.status === 403 || res.status === 423) {
          await clearTokens();
          onSignedOut();
        }
        return false;
      }
      return false;
    } catch {
      return false; // offline: keep the session, try later
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const needsAuth = opts.auth !== false;
  if (needsAuth && (!accessToken || Date.now() > accessExpiresAt)) {
    if (!(await refresh())) throw new ApiError(401, 'sign_in_required', 'Sign in to continue.');
  }
  const method = opts.method ?? (opts.body === undefined ? 'GET' : 'POST');
  let res = await raw(path, method, opts.body, needsAuth ? accessToken : null);
  if (res.status === 401 && needsAuth && (await refresh())) res = await raw(path, method, opts.body, accessToken);
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error ?? 'error', data.message ?? 'Something went wrong. Try again.', Number(res.headers.get('retry-after')) || undefined, Array.isArray(data.fields) ? data.fields : undefined);
  }
  return data as T;
}

/** Where a file the server keeps (for example a post photo) can be loaded from. */
export function mediaUrl(path: string): string {
  return path.startsWith('http') ? path : `${BASE}${path}`;
}

/**
 * Send one picture. The server checks it (real type, hidden code, size), removes hidden data such as the place the photo was
 * taken, and scans it for viruses. "checking" means the scan is still waiting: the picture cannot be used yet.
 */
export async function uploadImage(uri: string): Promise<{ id: string; status: 'ready' | 'checking'; url?: string }> {
  if (!accessToken || Date.now() > accessExpiresAt) {
    if (!(await refresh())) throw new ApiError(401, 'sign_in_required', 'Sign in to continue.');
  }
  let blob: Blob;
  try {
    blob = await (await fetch(uri)).blob();
  } catch {
    throw new ApiError(0, 'file_unreadable', 'We could not read this photo. Choose another one.');
  }
  const send = async () => {
    try {
      return await fetch(`${BASE}/v1/uploads?kind=image`, {
        method: 'POST',
        headers: { 'X-Device-Id': await deviceId(), 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${accessToken}` },
        body: blob,
      });
    } catch {
      throw new ApiError(0, 'network', 'No connection. Check your internet and try again.');
    }
  };
  let res = await send();
  if (res.status === 401 && (await refresh())) res = await send();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.message ?? 'The photo could not be sent. Try again.', Number(res.headers.get('retry-after')) || undefined);
  return { id: data.id, status: data.status === 'ready' ? 'ready' : 'checking', url: data.url };
}

export function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 429 && err.retryAfter) return `${err.message} (wait ${Math.ceil(err.retryAfter / 60)} min)`;
    return err.message;
  }
  return 'Something went wrong. Try again.';
}
