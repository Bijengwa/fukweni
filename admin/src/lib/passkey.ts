import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { api, ApiError } from './api'

function friendly(err: unknown): never {
  if (err instanceof ApiError) throw err
  const name = (err as { name?: string })?.name
  if (name === 'NotAllowedError') throw new ApiError(0, 'cancelled', 'The passkey check was cancelled or timed out. Try again.')
  if (name === 'InvalidStateError') throw new ApiError(0, 'exists', 'This device already has a passkey for your account.')
  throw new ApiError(0, 'passkey', 'Your browser could not use a passkey here.')
}

/** Sign in with a discoverable passkey (no name typed). */
export async function passkeySignIn(): Promise<void> {
  const { challengeId, options } = await api<{ challengeId: string; options: Parameters<typeof startAuthentication>[0]['optionsJSON'] }>('/auth/passkey/options', { body: {} })
  const response = await startAuthentication({ optionsJSON: options }).catch(friendly)
  await api('/auth/passkey/verify', { body: { challengeId, response } })
}

/** Passkey touch for dangerous actions (valid 5 minutes). */
export async function stepUp(): Promise<void> {
  const { challengeId, options } = await api<{ challengeId: string; options: Parameters<typeof startAuthentication>[0]['optionsJSON'] }>('/auth/step-up/options', { body: {} })
  const response = await startAuthentication({ optionsJSON: options }).catch(friendly)
  await api('/auth/step-up/verify', { body: { challengeId, response } })
}

export async function createPasskey(challengeId: string, options: Parameters<typeof startRegistration>[0]['optionsJSON']) {
  return { challengeId, response: await startRegistration({ optionsJSON: options }).catch(friendly) }
}

/** Runs an action; if the server wants a fresh passkey touch, asks for it once and retries. */
export async function withStepUp<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (err) {
    if (err instanceof ApiError && err.code === 'step_up_required') {
      await stepUp()
      return run()
    }
    throw err
  }
}
