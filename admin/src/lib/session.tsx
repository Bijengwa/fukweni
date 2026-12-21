import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { api, ApiError } from './api'
import { SessionContext, type AdminMe } from './sessionContext'

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<AdminMe | null>(null)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    try {
      setMe(await api<AdminMe>('/me'))
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setMe(null)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    Promise.resolve().then(reload)
  }, [reload])

  // The server ends the session after 30 minutes without use; keep the screen honest.
  useEffect(() => {
    if (!me) return
    const t = setInterval(() => void reload(), 60_000)
    return () => clearInterval(t)
  }, [me, reload])

  const signOut = useCallback(async () => {
    await api('/auth/logout', { body: {} }).catch(() => undefined)
    setMe(null)
  }, [])

  return <SessionContext.Provider value={{ me, loading, reload, signOut }}>{children}</SessionContext.Provider>
}
