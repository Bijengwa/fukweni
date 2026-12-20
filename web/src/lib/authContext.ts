import { createContext, useContext } from 'react'

export type Stage = 'needs_profile' | 'needs_verification' | 'waiting_parent' | 'active'
export interface Me {
  id: string
  name: string | null
  language: string | null
  birth_date: string | null
  account_stage: Stage
}

export interface AuthState {
  me: Me | null
  loading: boolean
  reload: () => Promise<Me | null>
  signOut: (all?: boolean) => Promise<void>
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}
