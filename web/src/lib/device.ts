const KEY = 'fukweni.device'

/** A random id for this browser. It is not secret; it ties a sign-in code to the browser that asked for it. */
export function deviceId(): string {
  let id = localStorage.getItem(KEY)
  if (!id || !/^[A-Za-z0-9_-]{16,128}$/.test(id)) {
    const bytes = crypto.getRandomValues(new Uint8Array(24))
    id = 'w' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    localStorage.setItem(KEY, id)
  }
  return id
}
