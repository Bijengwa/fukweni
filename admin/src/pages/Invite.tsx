import { useEffect, useState, type FormEvent } from 'react'
import QRCode from 'qrcode'
import { api, ApiError, errorText } from '../lib/api'
import { createPasskey } from '../lib/passkey'
import { useSession } from '../lib/sessionContext'
import { navigate } from '../lib/router'
import { Alert, Brand, Button, Field, Loading, Page } from '../components/ui'

type Step = 'loading' | 'invalid' | 'waiting' | 'start' | 'code' | 'passkey' | 'secrets'

/** Staff invite: link (token in the #fragment) + code to the invited phone + new passkey. */
export function Invite() {
  const { reload } = useSession()
  const [token] = useState(() => location.hash.slice(1))
  const [step, setStep] = useState<Step>(() => (location.hash.length > 1 ? 'loading' : 'invalid'))
  const [info, setInfo] = useState<{ role: string; phone: string; usableAfter: string } | null>(null)
  const [requestId, setRequestId] = useState('')
  const [code, setCode] = useState('')
  const [reg, setReg] = useState<{ challengeId: string; options: Parameters<typeof createPasskey>[1] } | null>(null)
  const [secrets, setSecrets] = useState<{ qr: string; recoveryCodes: string[] } | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    // Remove the secret from the address bar and history as soon as we have read it.
    history.replaceState(null, '', '/invite')
    if (!token) return
    api<{ role: string; phone: string; usableAfter: string }>('/invites/lookup', { body: { token } })
      .then((r) => {
        setInfo(r)
        setStep(new Date(r.usableAfter) > new Date() ? 'waiting' : 'start')
      })
      .catch(() => setStep('invalid'))
  }, [token])

  async function sendCode() {
    setBusy(true)
    setError('')
    try {
      const r = await api<{ requestId: string }>('/invites/otp/request', { body: { token } })
      setRequestId(r.requestId)
      setStep('code')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      setReg(await api('/invites/otp/verify', { body: { token, requestId, code } }))
      setStep('passkey')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function makePasskey() {
    if (!reg) return
    setBusy(true)
    setError('')
    try {
      const { challengeId, response } = await createPasskey(reg.challengeId, reg.options)
      const r = await api<{ totpUri: string; recoveryCodes: string[] }>('/invites/passkey', { body: { token, challengeId, response, name: 'First passkey' } })
      setSecrets({ qr: await QRCode.toDataURL(r.totpUri, { margin: 1, width: 200 }), recoveryCodes: r.recoveryCodes })
      setStep('secrets')
    } catch (err) {
      setError(errorText(err))
      if (err instanceof ApiError && err.status === 404) setStep('invalid')
    } finally {
      setBusy(false)
    }
  }

  async function finish() {
    await reload()
    navigate('/', true)
  }

  return (
    <Page>
      <Brand />
      <div className="card">
        {step === 'loading' ? <Loading /> : null}
        {step === 'invalid' ? (
          <>
            <h1>Invite not valid</h1>
            <p className="muted">This link is wrong, already used, or expired. Ask an owner for a new invite.</p>
          </>
        ) : null}
        {step === 'waiting' && info ? (
          <>
            <h1>Almost ready</h1>
            <p className="muted">For safety, new invites open after a waiting period. This one opens {new Date(info.usableAfter).toLocaleString()}. Come back to this same link then.</p>
          </>
        ) : null}
        {step === 'start' && info ? (
          <>
            <h1>Join the Fukweni team</h1>
            <p className="muted">
              You are invited as <strong>{info.role.replace('_', ' ')}</strong>. We will send a code to <strong>{info.phone}</strong>, then you make a passkey on this device.
            </p>
            <Alert>{error}</Alert>
            <Button block busy={busy} onClick={sendCode}>Send code</Button>
          </>
        ) : null}
        {step === 'code' ? (
          <form className="stack" onSubmit={verify}>
            <h1>Enter the code</h1>
            <Field label="Code from SMS" className="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            <Alert>{error}</Alert>
            <Button type="submit" block busy={busy} disabled={code.length !== 6}>Continue</Button>
          </form>
        ) : null}
        {step === 'passkey' ? (
          <>
            <h1>Make your passkey</h1>
            <p className="muted">Your device will ask for your fingerprint, face or screen lock. This is how you sign in from now on.</p>
            <Alert>{error}</Alert>
            <Button block busy={busy} onClick={makePasskey}>Create passkey</Button>
          </>
        ) : null}
        {step === 'secrets' && secrets ? (
          <>
            <h1>Save your backup</h1>
            <Alert kind="warning">This is shown once. If you lose your passkey, these are the only way back in.</Alert>
            <div className="stack">
              <h3>1. Authenticator app</h3>
              <p className="small muted">Scan with Google Authenticator or similar.</p>
              <img src={secrets.qr} width={200} height={200} alt="QR code for your authenticator app" />
            </div>
            <div className="stack">
              <h3>2. Recovery codes (each works once)</h3>
              <pre className="codes">{secrets.recoveryCodes.join('\n')}</pre>
            </div>
            <label className="row small">
              <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I saved these somewhere safe
            </label>
            <Button block disabled={!saved} onClick={finish}>Open admin</Button>
          </>
        ) : null}
      </div>
    </Page>
  )
}
