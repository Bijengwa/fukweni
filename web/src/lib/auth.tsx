import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { api, ApiError } from './api'

import { AuthContext, type Me } from './authContext'

let refreshedOnce = false

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    try {
      const r = await api<{ user: Me }>('/v1/me')
      setMe(r.user)
      return r.user
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setMe(null)
        return null
      }
      throw err
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // On each visit, swap the session cookie for a new one (old ones stop working; a stolen copy is detected).
    const first = refreshedOnce ? Promise.resolve() : api('/v1/auth/refresh', { body: {} }).catch(() => undefined)
    refreshedOnce = true
    first.then(reload).catch(() => setLoading(false))
  }, [reload])

  const signOut = useCallback(async (all = false) => {
    await api(all ? '/v1/auth/logout-all' : '/v1/auth/logout', { body: {} }).catch(() => undefined)
    setMe(null)
  }, [])

  return <AuthContext.Provider value={{ me, loading, reload, signOut }}>{children}</AuthContext.Provider>
}
