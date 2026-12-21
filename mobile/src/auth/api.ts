import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { deleteItem, deviceId, getItem, setItem } from './storage';

/**
 * Where the API is. Set EXPO_PUBLIC_API_URL to override. In development we use the same computer that serves the app
 * to the phone (Expo knows its address), because "localhost" on a phone means the phone itself.
 */
function apiBase(): string {
  const set = process.env.EXPO_PUBLIC_API_URL;
  // A real (store) build only ever talks to the API over https, so tokens never travel in plain text.
  if (!__DEV__) return set && set.startsWith('https://') ? set : 'https://api.fukweni.com';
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

export type MediaKind = 'image' | 'video' | 'audio';
export type UploadResult = { id: string; status: 'ready' | 'checking' };
export type UploadHandle = { promise: Promise<UploadResult>; cancel: () => void };

/** What the server allows: uploads on or off, and whether files go straight to storage (R2) with an upload link. */
export function uploadStatus(): Promise<{ enabled: boolean; direct?: boolean }> {
  return api('/v1/uploads/status', { auth: false });
}

/** Headers a video or sound player needs to open your own files (files on public posts need none). */
export async function mediaHeaders(): Promise<Record<string, string>> {
  if (!accessToken || Date.now() > accessExpiresAt) await refresh();
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
}

/**
 * Send one picture, video or sound file straight to storage:
 *  1. ask the server for an upload link (it checks you may upload, and the size),
 *  2. send the file to that link, with progress,
 *  3. tell the server it has arrived. The server then checks the real type, removes hidden data from pictures and
 *     scans for viruses. "checking" means the scan is still waiting: the file cannot be used yet.
 * cancel() stops the sending and lets the server forget the file.
 */
export function uploadMedia(file: { uri: string; kind: MediaKind }, onProgress: (fraction: number) => void): UploadHandle {
  let xhr: XMLHttpRequest | null = null;
  let cancelled = false;
  let mediaId: string | null = null;
  const stop = () => new ApiError(0, 'cancelled', 'Cancelled.');
  const promise = (async (): Promise<UploadResult> => {
    let blob: Blob;
    try {
      blob = await (await fetch(file.uri)).blob();
    } catch {
      throw new ApiError(0, 'file_unreadable', 'We could not read this file. Choose another one.');
    }
    if (cancelled) throw stop();
    const intent = await api<{ id: string; upload: { method: string; url: string; headers: Record<string, string> } }>('/v1/media/upload-intents', { body: { kind: file.kind, size: blob.size } });
    mediaId = intent.id;
    if (cancelled) throw stop();
    await new Promise<void>((resolve, reject) => {
      const req = new XMLHttpRequest();
      xhr = req;
      req.open(intent.upload.method, intent.upload.url);
      for (const [k, v] of Object.entries(intent.upload.headers)) req.setRequestHeader(k, v);
      req.upload.onprogress = (e) => { if (e.lengthComputable && e.total > 0) onProgress(Math.min(0.95, (e.loaded / e.total) * 0.95)); };
      req.onload = () => (req.status >= 200 && req.status < 300 ? resolve() : reject(new ApiError(req.status, 'upload_failed', 'The file could not be sent. Try again.')));
      req.onerror = () => reject(new ApiError(0, 'network', 'No connection. Check your internet and try again.'));
      req.onabort = () => reject(stop());
      req.send(blob);
    });
    if (cancelled) throw stop();
    let done: { status: string };
    try {
      done = await api<{ status: string }>(`/v1/media/${intent.id}/complete`, { body: {} });
    } catch (e) {
      // The file can take a moment to show up in storage: ask once more.
      if (!(e instanceof ApiError && e.code === 'not_uploaded')) throw e;
      await new Promise((r) => setTimeout(r, 1500));
      done = await api<{ status: string }>(`/v1/media/${intent.id}/complete`, { body: {} });
    }
    onProgress(1);
    return { id: intent.id, status: done.status === 'ready' ? 'ready' : 'checking' };
  })();
  return {
    promise,
    cancel() {
      cancelled = true;
      (xhr as XMLHttpRequest | null)?.abort();
      if (mediaId) void api(`/v1/media/${mediaId}`, { method: 'DELETE' }).catch(() => undefined);
    },
  };
}

export function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 429 && err.retryAfter) return `${err.message} (wait ${Math.ceil(err.retryAfter / 60)} min)`;
    return err.message;
  }
  return 'Something went wrong. Try again.';
}
