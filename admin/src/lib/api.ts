const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')
const KEY = 'fukweni.admin.device'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly retryAfter?: number
  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message)
    this.status = status
    this.code = code
    this.retryAfter = retryAfter
  }
}

function deviceId(): string {
  let id = localStorage.getItem(KEY)
  if (!id) {
    const b = crypto.getRandomValues(new Uint8Array(24))
    id = 'a' + btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    localStorage.setItem(KEY, id)
  }
  return id
}

/** Admin API call. The admin session is an HttpOnly, SameSite=Strict cookie this code cannot read. */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { 'X-Device-Id': deviceId() }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  let res: Response
  try {
    res = await fetch(`${BASE}/v1/admin${path}`, {
      method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: 'include',
      cache: 'no-store',
    })
  } catch {
    throw new ApiError(0, 'network', 'No connection. Check your internet and try again.')
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.message ?? 'Something went wrong.', Number(res.headers.get('retry-after')) || undefined)
  return data as T
}

export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.')
