import { useState, type FormEvent } from 'react'
import { api, errorText } from '../lib/api'
import { Alert, Button, Field } from './ui'

/**
 * Confirms a sensitive action with a new code sent to the account's own phone.
 * The number is never typed here; the server uses the one on the account.
 */
export function StepUp({ reason, onDone, onCancel }: { reason: string; onDone: () => void; onCancel?: () => void }) {
  const [requestId, setRequestId] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function send() {
    setBusy(true)
    setError('')
    try {
      const r = await api<{ requestId: string }>('/v1/auth/step-up/request', { body: {} })
      setRequestId(r.requestId)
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
      await api('/v1/auth/step-up/verify', { body: { requestId, code } })
      onDone()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <div className="card" role="dialog" aria-label="Confirm with a code">
      <h3>Confirm it is you</h3>
      <p className="muted small">{reason}</p>
      <Alert>{error}</Alert>
      {!requestId ? (
        <div className="row">
          <Button onClick={send} busy={busy}>
            Send me a code
          </Button>
          {onCancel ? (
            <Button variant="secondary" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
        </div>
      ) : (
        <form className="stack" onSubmit={verify}>
          <Field label="Code from SMS" className="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="\d{6}" required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <div className="row">
            <Button type="submit" busy={busy} disabled={code.length !== 6}>
              Confirm
            </Button>
            {onCancel ? (
              <Button type="button" variant="secondary" onClick={onCancel}>
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </div>
  )
}
