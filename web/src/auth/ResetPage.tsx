import { useState, type FormEvent } from 'react'
import { api, errorText } from '../lib/api'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/router'
import { AuthShell, Note, PasswordBox, Primary } from './kit'

/** Opened from the reset link. The token is in the #fragment, so it never reaches server logs. */
export function ResetPage() {
  const { t } = useT()
  const [token] = useState(() => {
    const tok = location.hash.slice(1)
    history.replaceState(null, '', '/reset') // take the token out of the address bar
    return tok
  })
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password !== confirm) return setError(t.mismatch)
    setBusy(true)
    setError('')
    try {
      const r = await api<{ message: string }>('/v1/auth/password/reset', { body: { token, password } })
      setDone(r.message)
      setPassword('')
      setConfirm('')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell>
      <h1>{t.resetTitle}</h1>
      {done ? (
        <>
          <Note kind="success">{done}</Note>
          <Primary type="button" onClick={() => navigate('/signin', true)}>
            {t.signIn}
          </Primary>
        </>
      ) : (
        <form className="form" onSubmit={submit} noValidate>
          <PasswordBox label={t.newPassword} placeholder={t.newPasswordPh} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint={t.passwordRule} />
          <PasswordBox label={t.confirm} placeholder={t.confirmPh} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <Note>{token ? error : 'This link is not complete. Ask for a new one.'}</Note>
          <Primary type="submit" busy={busy} disabled={!token || password.length < 10 || !confirm}>
            {t.savePassword}
          </Primary>
        </form>
      )}
    </AuthShell>
  )
}
