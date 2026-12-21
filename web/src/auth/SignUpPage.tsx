import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, errorText } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/router'
import { COUNTRIES, toE164 } from '../lib/countries'
import { PRIVACY_URL, TERMS_URL, ageFrom, botCheckNeeded } from '../lib/policy'
import { Turnstile } from '../components/Turnstile'
import { Link } from '../components/Link'
import { AuthShell, Box, Check, Icon, Note, PasswordBox, PhoneBox, Primary, type IconName } from './kit'

type Errors = Partial<Record<'name' | 'email' | 'phone' | 'password' | 'confirm' | 'birthDate' | 'terms', string>>
export type PendingVerify = { requestId: string; channel: 'sms' | 'email'; sentTo: string; resendAfter: number }

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function SignUpPage() {
  const { t } = useT()
  const { reload } = useAuth()
  const [step, setStep] = useState<'form' | 'age'>('form')
  const [picked, setPicked] = useState<'adult' | 'teen' | 'child' | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [dial, setDial] = useState(COUNTRIES[0]!.dial)
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [terms, setTerms] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [botToken, setBotToken] = useState<string | null>(null)
  const onToken = useCallback((tok: string | null) => setBotToken(tok), [])
  const [policyVersion, setPolicyVersion] = useState('')

  useEffect(() => {
    api<{ policyVersion: string }>('/v1/auth/policy').then((r) => setPolicyVersion(r.policyVersion)).catch(() => undefined)
  }, [])

  function check(): Errors {
    const e: Errors = {}
    if (name.trim().length < 2) e.name = t.fullNamePh
    if (!email.trim() && !phone.trim()) e.phone = t.contactRule
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = t.email
    if (password.length < 10) e.password = t.passwordRule
    if (confirm !== password) e.confirm = t.mismatch
    if (!birthDate) e.birthDate = t.dob
    if (!terms) e.terms = `${t.agree1} ${t.terms} ${t.and} ${t.privacy}`
    return e
  }

  function next(ev: FormEvent) {
    ev.preventDefault()
    const e = check()
    setErrors(e)
    if (Object.keys(e).length === 0) { setPicked(null); setStep('age') }
  }

  const age = birthDate ? ageFrom(birthDate) : null
  const group: 'adult' | 'teen' | 'child' | null = age === null ? null : age >= 18 ? 'adult' : age >= 13 ? 'teen' : 'child'

  async function create() {
    setBusy(true)
    setError('')
    try {
      // If the Terms version did not load when the page opened, get it now (a network error shows below).
      const pv = policyVersion || (await api<{ policyVersion: string }>('/v1/auth/policy')).policyVersion
      const r = await api<{ verify: PendingVerify | null }>('/v1/auth/signup', {
        body: {
          name: name.trim(),
          email: email.trim() || undefined,
          phone: toE164(dial, phone) || undefined,
          password,
          birthDate,
          acceptTerms: true,
          policyVersion: pv,
        },
        botToken: botToken ?? undefined,
      })
      if (r.verify) sessionStorage.setItem('fukweni.verify', JSON.stringify(r.verify))
      setPassword('')
      setConfirm('')
      await reload()
      navigate('/verify', true)
    } catch (err) {
      setBusy(false)
      if (err instanceof ApiError && (err.code === 'contact_taken' || err.code === 'weak_password' || err.code === 'invalid_phone' || err.code === 'phone_required')) {
        setStep('form')
        const field = err.code === 'weak_password' ? 'password' : 'phone'
        setErrors({ [field]: err.message })
        return
      }
      if (err instanceof ApiError && err.code === 'policy_changed') {
        setError(err.message)
        return
      }
      setError(errorText(err))
    }
  }

  if (step === 'age') {
    const options: { key: 'adult' | 'teen' | 'child'; icon: IconName; title: string; sub: string }[] = [
      { key: 'adult', icon: 'user', title: t.adult, sub: t.adultSub },
      { key: 'teen', icon: 'users', title: t.teen, sub: t.teenSub },
      { key: 'child', icon: 'lock', title: t.child, sub: t.childSub },
    ]
    return (
      <AuthShell backTo="/signup">
        <button type="button" className="sr-back" onClick={() => setStep('form')}>
          {t.back}
        </button>
        <h1>{t.ageTitle}</h1>
        <p className="sub">{t.ageSub}</p>
        <div className="choices" role="radiogroup" aria-label={t.ageTitle}>
          {options.map((o) => {
            const on = (picked ?? group) === o.key
            return (
              <button
                key={o.key}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setPicked(o.key)}
                className={['choice', on ? 'on' : '', o.key === 'child' ? 'muted-choice' : ''].join(' ')}
              >
                <Icon name={o.icon} size={26} />
                <span className="choice-text">
                  <strong>{o.title}</strong>
                  <span>{o.sub}</span>
                </span>
                {o.key !== 'child' ? <span className="radio" aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>
        {picked && picked !== group ? (
          <Note kind="info">
            {t.ageMismatch}{' '}
            <button type="button" className="link-btn inline" onClick={() => setStep('form')}>
              {t.changeDob}
            </button>
          </Note>
        ) : null}
        <Turnstile onToken={onToken} />
        <Note>{group === 'child' ? t.childStop : error}</Note>
        <Primary type="button" arrow busy={busy} disabled={group === 'child' || (picked !== null && picked !== group) || (botCheckNeeded && !botToken)} onClick={create}>
          {t.continue}
        </Primary>
      </AuthShell>
    )
  }

  return (
    <AuthShell backTo="/">
      <h1>{t.createTitle}</h1>
      <p className="sub">{t.createSub}</p>
      <form className="form tight" onSubmit={next} noValidate>
        <Box label={t.fullName} icon="user" placeholder={t.fullNamePh} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
        <Box label={<>{t.email} <span className="opt">{t.optional}</span></>} icon="mail" type="email" inputMode="email" placeholder="you@example.com" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} />
        <PhoneBox label={<>{t.phone} <span className="opt">{t.optional}</span></>} dial={dial} onDial={setDial} value={phone} onChange={setPhone} error={errors.phone} hint={t.contactRule} />
        <PasswordBox label={t.password} placeholder={t.newPasswordPh} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} hint={t.passwordRule} />
        <PasswordBox label={t.confirm} placeholder={t.confirmPh} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
        <Box label={t.dob} icon="calendar" type="date" max={today()} min="1900-01-01" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} error={errors.birthDate} />
        <Check checked={terms} onChange={setTerms}>
          {t.agree1}{' '}
          <a href={TERMS_URL} target="_blank" rel="noreferrer" className="link">{t.terms}</a> {t.and}{' '}
          <a href={PRIVACY_URL} target="_blank" rel="noreferrer" className="link">{t.privacy}</a>
        </Check>
        {errors.terms ? <span className="field-error">{errors.terms}</span> : null}
        <Primary type="submit" arrow>
          {t.continue}
        </Primary>
      </form>
      <p className="foot">
        {t.haveAccount} <Link href="/signin" className="link">{t.signIn}</Link>
      </p>
    </AuthShell>
  )
}
