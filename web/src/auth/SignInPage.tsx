import { useCallback, useState, type FormEvent } from 'react'
import { api, ApiError, errorText } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/router'
import { Turnstile } from '../components/Turnstile'
import { Link } from '../components/Link'
import { botCheckNeeded } from '../lib/policy'
import { AuthShell, Box, Check, Note, PasswordBox, Primary } from './kit'

export function SignInPage() {
  const { t } = useT()
  const { reload } = useAuth()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [botToken, setBotToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const onToken = useCallback((tok: string | null) => setBotToken(tok), [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (identifier.trim().length < 3 || !password) {
      setError(t.fillBoth)
      return
    }
    setBusy(true)
    setError('')
    try {
      await api('/v1/auth/password/sign-in', { body: { identifier: identifier.trim(), password, remember }, botToken: botToken ?? undefined })
      setPassword('')
      const me = await reload()
      // A parent who came from the SMS link goes back to /parent.
      const back = sessionStorage.getItem('fukweni.after') ?? ''
      sessionStorage.removeItem('fukweni.after')
      navigate(back === '/parent' && me?.account_stage === 'active' ? '/parent' : '/', true)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'confirmation_required') setError('This account needs a check first. Contact support at fukweni.com/help.')
      else setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <AuthShell backTo="/">
      <h1>{t.signIn}</h1>
      <p className="sub">{t.signInSub}</p>
      <form className="form" onSubmit={submit} noValidate>
        <Box outside label={t.identifier} icon="user" placeholder={t.identifierPh} autoComplete="username" autoCapitalize="none" spellCheck={false} value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
        <PasswordBox outside label={t.password} placeholder={t.passwordPh} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <div className="between">
          <Check checked={remember} onChange={setRemember}>
            {t.remember}
          </Check>
          <Link href="/forgot" className="link">
            {t.forgot}
          </Link>
        </div>
        <Turnstile onToken={onToken} />
        <Note>{error}</Note>
        <Primary type="submit" busy={busy} disabled={botCheckNeeded && !botToken}>
          {t.signIn}
        </Primary>
      </form>
      <p className="foot">
        {t.noAccount} <Link href="/signup" className="link">{t.createOne}</Link>
      </p>
    </AuthShell>
  )
}
