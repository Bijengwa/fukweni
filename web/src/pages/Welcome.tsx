import { useEffect, useState, type FormEvent } from 'react'
import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { navigate } from '../lib/router'
import { CONSENTS, PRIVACY_URL, TERMS_URL, ageFrom, type ConsentKey } from '../lib/policy'
import { Alert, Brand, Button, Field, Page, Switch } from '../components/ui'

/** First-time setup: name and date of birth, then each consent on its own switch. */
export function Welcome() {
  const { me, reload } = useAuth()
  const [name, setName] = useState(me?.name ?? '')
  const [birthDate, setBirthDate] = useState(me?.birth_date ?? '')
  const [step, setStep] = useState<'profile' | 'consents'>(me?.name && me?.birth_date ? 'consents' : 'profile')
  const [choices, setChoices] = useState<Record<string, boolean>>({})
  const [policyVersion, setPolicyVersion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ policyVersion: string; consents: Record<string, boolean> }>('/v1/me/consents')
      .then((r) => {
        setPolicyVersion(r.policyVersion)
        setChoices(r.consents)
      })
      .catch(() => undefined)
  }, [])

  const age = me?.birth_date ? ageFrom(me.birth_date) : birthDate ? ageFrom(birthDate) : null
  const isTeen = age !== null && age < 18
  const today = new Date().toISOString().slice(0, 10)

  async function saveProfile(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body: Record<string, string> = { name: name.trim() }
      if (!me?.birth_date) body.birthDate = birthDate
      await api('/v1/me/profile', { method: 'PATCH', body })
      await reload()
      setStep('consents')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function saveConsents(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const allowed = CONSENTS.filter((c) => !isTeen || c.teen)
      const consents = Object.fromEntries(allowed.map((c) => [c.key, Boolean(choices[c.key])]))
      const r = await api<{ stage: string }>('/v1/me/consents', { body: { policyVersion, consents } })
      await reload()
      navigate(r.stage === 'active' ? '/account' : r.stage === 'waiting_parent' ? '/waiting' : '/welcome', true)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  const set = (k: ConsentKey) => (v: boolean) => setChoices((c) => ({ ...c, [k]: v }))
  return (
    <Page>
      <Brand />
      {step === 'profile' ? (
        <form className="card" onSubmit={saveProfile}>
          <div className="stack">
            <span className="tiny muted">Step 1 of 2</span>
            <h1>About you</h1>
          </div>
          <Field label="Your name" autoComplete="name" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          {me?.birth_date ? null : (
            <Field label="Date of birth" type="date" required max={today} value={birthDate} onChange={(e) => setBirthDate(e.target.value)} hint="You must be 13 or older. Under 18 needs a parent or guardian to approve. You cannot change this later." />
          )}
          {age !== null && age < 13 ? <Alert kind="warning">Sorry, Fukweni is for people aged 13 and older.</Alert> : null}
          <Alert>{error}</Alert>
          <Button type="submit" block busy={busy} disabled={name.trim().length < 2 || (!me?.birth_date && !birthDate) || (age !== null && age < 13)}>
            Continue
          </Button>
        </form>
      ) : (
        <form className="card" onSubmit={saveConsents}>
          <div className="stack">
            <span className="tiny muted">Step 2 of 2</span>
            <h1>Your choices</h1>
            <p className="muted small">
              Each switch is a separate choice. You can change them later. Read the <a href={TERMS_URL} target="_blank" rel="noreferrer">Terms</a> and the{' '}
              <a href={PRIVACY_URL} target="_blank" rel="noreferrer">Privacy Policy</a>.
            </p>
          </div>
          {isTeen ? <Alert kind="info">Because you are under 18, your parent or guardian will choose the other settings when they approve your account.</Alert> : null}
          <div>
            {CONSENTS.filter((c) => !isTeen || c.teen).map((c) => (
              <Switch key={c.key} label={c.label + (c.required ? ' (required)' : '')} description={c.description} checked={Boolean(choices[c.key])} onChange={set(c.key)} />
            ))}
          </div>
          <Alert>{error}</Alert>
          <Button type="submit" block busy={busy} disabled={!choices.terms || !choices.privacy || !policyVersion}>
            Finish
          </Button>
        </form>
      )}
    </Page>
  )
}
