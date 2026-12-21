import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, errorText } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/router'
import { AuthShell, Box, Note, Primary } from './kit'
import type { PendingVerify } from './SignUpPage'

function load(): PendingVerify | null {
  try {
    return JSON.parse(sessionStorage.getItem('fukweni.verify') ?? 'null')
  } catch {
    return null
  }
}

/** Confirms the phone or email given at sign-up with a 6-digit code. */
export function VerifyPage() {
  const { t } = useT()
  const { reload, signOut } = useAuth()
  const [pending, setPending] = useState<PendingVerify | null>(load)
  const [code, setCode] = useState('')
  const [wait, setWait] = useState(pending?.resendAfter ?? 0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  async function resend() {
    setError('')
    try {
      const r = await api<PendingVerify>('/v1/auth/verify-contact/request', { body: {} })
      sessionStorage.setItem('fukweni.verify', JSON.stringify(r))
      setPending(r)
      setWait(r.resendAfter)
      setCode('')
    } catch (err) {
      if (err instanceof ApiError && err.retryAfter) setWait(err.retryAfter)
      setError(errorText(err))
    }
  }

  // Came back later without a code on screen: send one.
  useEffect(() => {
    if (load()) return
    api<PendingVerify>('/v1/auth/verify-contact/request', { body: {} })
      .then((r) => {
        sessionStorage.setItem('fukweni.verify', JSON.stringify(r))
        setPending(r)
        setWait(r.resendAfter)
      })
      .catch((err) => {
        if (err instanceof ApiError && err.retryAfter) setWait(err.retryAfter)
        setError(errorText(err))
      })
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!pending) return
    if (code.length !== 6) {
      setError(t.codeNeeded)
      return
    }
    setBusy(true)
    setError('')
    try {
      await api('/v1/auth/verify-contact/confirm', { body: { requestId: pending.requestId, code } })
      sessionStorage.removeItem('fukweni.verify')
      await reload()
      navigate('/', true)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <AuthShell>
      <h1>{pending?.channel === 'email' ? t.verifyTitleEmail : t.verifyTitle}</h1>
      <p className="sub">
        {t.verifySub} <strong>{pending?.sentTo ?? '…'}</strong>
      </p>
      <form className="form" onSubmit={submit} noValidate>
        <Box label={t.code} icon="lock" className="code-box" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <Note>{error}</Note>
        <Primary type="submit" busy={busy} disabled={!pending}>
          {t.verify}
        </Primary>
      </form>
      <div className="between">
        <button type="button" className="link-btn" onClick={resend} disabled={wait > 0}>
          {wait > 0 ? `${t.resendIn} ${wait}s` : t.resend}
        </button>
        <button type="button" className="link-btn" onClick={() => signOut().then(() => navigate('/', true))}>
          {t.signOut}
        </button>
      </div>
    </AuthShell>
  )
}
