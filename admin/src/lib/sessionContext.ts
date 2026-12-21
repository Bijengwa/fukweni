import { createContext, useContext } from 'react'

export interface AdminMe {
  user: { id: string; name: string | null; phone: string | null }
  role: string
  permissions: string[]
  passkeys: { id: string; name: string; device_type: string; backed_up: boolean; created_at: string; last_used_at: string | null }[]
  recoveryCodesLeft: number
  session: { expires_at: string; absolute_expires_at: string }
}
export interface SessionState {
  me: AdminMe | null
  loading: boolean
  reload: () => Promise<void>
  signOut: () => Promise<void>
}
export const SessionContext = createContext<SessionState | null>(null)
export function useSession(): SessionState {
  const c = useContext(SessionContext)
  if (!c) throw new Error('useSession outside provider')
  return c
}
export const can = (me: AdminMe | null, p: string) => !!me && (me.permissions.includes('*') || me.permissions.includes(p))
