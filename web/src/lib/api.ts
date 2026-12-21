import { deviceId } from './device'

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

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

type Options = { method?: string; body?: unknown; botToken?: string }

/**
 * Calls the Fukweni API. The session lives in an HttpOnly cookie that this code can never read;
 * the browser sends it because of credentials: 'include'.
 */
export async function api<T = unknown>(path: string, opts: Options = {}): Promise<T> {
  const headers: Record<string, string> = { 'X-Client': 'web', 'X-Device-Id': deviceId() }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.botToken) headers['X-Bot-Token'] = opts.botToken
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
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
  if (!res.ok) {
    const retry = Number(res.headers.get('retry-after') ?? data.retryAfter) || undefined
    throw new ApiError(res.status, data.error ?? 'error', data.message ?? 'Something went wrong. Try again.', retry)
  }
  return data as T
}

export function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 429 && err.retryAfter) return `${err.message} (wait ${Math.ceil(err.retryAfter / 60)} min)`
    return err.message
  }
  return 'Something went wrong. Try again.'
}
