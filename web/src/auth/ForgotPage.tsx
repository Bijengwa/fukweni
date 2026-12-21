import { useCallback, useState, type FormEvent } from 'react'
import { api, errorText } from '../lib/api'
import { useT } from '../lib/i18n'
import { botCheckNeeded } from '../lib/policy'
import { Turnstile } from '../components/Turnstile'
import { Link } from '../components/Link'
import { AuthShell, Box, Note, Primary } from './kit'

export function ForgotPage() {
  const { t } = useT()
  const [identifier, setIdentifier] = useState('')
  const [botToken, setBotToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const onToken = useCallback((tok: string | null) => setBotToken(tok), [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = await api<{ message: string }>('/v1/auth/password/forgot', { body: { identifier: identifier.trim() }, botToken: botToken ?? undefined })
      setDone(r.message)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell backTo="/signin">
      <h1>{t.forgotTitle}</h1>
      <p className="sub">{t.forgotSub}</p>
      <form className="form" onSubmit={submit} noValidate>
        <Box label={t.identifier} icon="user" placeholder={t.identifierPh} autoComplete="username" autoCapitalize="none" value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
        <Turnstile onToken={onToken} />
        <Note>{error}</Note>
        <Note kind="success">{done}</Note>
        <Primary type="submit" busy={busy} disabled={identifier.trim().length < 3 || (botCheckNeeded && !botToken)}>
          {t.sendLink}
        </Primary>
      </form>
      <p className="foot">
        <Link href="/signin" className="link">{t.backToSignIn}</Link>
      </p>
    </AuthShell>
  )
}
