import { useState, type FormEvent } from 'react'
import { api, errorText } from '../lib/api'
import { passkeySignIn } from '../lib/passkey'
import { useSession } from '../lib/sessionContext'
import { Alert, Brand, Button, Field, Page } from '../components/ui'

export function SignIn() {
  const { reload } = useSession()
  const [backup, setBackup] = useState(false)
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function withPasskey() {
    setBusy(true)
    setError('')
    try {
      await passkeySignIn()
      await reload()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  async function withBackup(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const clean = code.trim()
    const isApp = /^\d{6}$/.test(clean)
    try {
      await api('/auth/backup', { body: { phone: `+255${phone.replace(/\D/g, '').replace(/^0/, '')}`, ...(isApp ? { code: clean } : { recoveryCode: clean }) } })
      await reload()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Page>
      <Brand />
      <div className="card">
        <h1>Admin sign in</h1>
        <p className="muted">For Fukweni staff only. Use the passkey on your device. There is no password.</p>
        <Alert>{error}</Alert>
        {!backup ? (
          <>
            <Button block busy={busy} onClick={withPasskey}>
              Sign in with passkey
            </Button>
            <Button variant="ghost" onClick={() => { setBackup(true); setError('') }}>
              I lost my passkey
            </Button>
          </>
        ) : (
          <form className="stack" onSubmit={withBackup}>
            <Alert kind="warning">Backup sign-in tells every owner by SMS. After it, you can only add a new passkey; dangerous actions stay locked until you have one.</Alert>
            <div className="stack">
              <label className="label" htmlFor="p">Your mobile number</label>
              <div className="phone">
                <span className="prefix">+255</span>
                <input id="p" className="input" type="tel" inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} required />
              </div>
            </div>
            <Field label="Authenticator code or recovery code" hint="6 digits from your app, or a code like ABCD-EFGH-IJKL." autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
            <Button type="submit" block busy={busy} disabled={!phone || !code}>
              Sign in with backup
            </Button>
            <Button type="button" variant="ghost" onClick={() => { setBackup(false); setError('') }}>
              Back to passkey
            </Button>
          </form>
        )}
      </div>
    </Page>
  )
}
