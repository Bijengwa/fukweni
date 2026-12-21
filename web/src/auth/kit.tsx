import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { navigate } from '../lib/router'
import { COUNTRIES } from '../lib/countries'
import { setLang, useT, type Lang } from '../lib/i18n'

/* Small stroke icons, drawn inline so nothing loads from outside. */
const paths = {
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 8c.6-3 3-4.8 6-4.8s5.4 1.8 6 4.8M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.6c1.6.6 2.6 2 3 4.4',
  mail: 'M3.5 6.5h17v11h-17zM4 7l8 6 8-6',
  phone: 'M7 3h10v18H7zM11 18h2',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  eyeOff: 'M3 3l18 18M10.6 5.6c.5-.1.9-.1 1.4-.1 6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3.1 3.9M6.4 6.5C3.9 8.2 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.6 0 3-.4 4.2-1',
  back: 'M15 5l-7 7 7 7',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  chevron: 'M6 9l6 6 6-6',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-11v6m0-9h.01',
  check: 'M5 12.5l4.5 4.5L19 7.5',
}
export type IconName = keyof typeof paths
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  )
}

export function Logo({ big }: { big?: boolean }) {
  return (
    <div className={big ? 'logo big' : 'logo'}>
      <img src="/favicon.svg" alt="" />
      <span>Fukweni</span>
    </div>
  )
}

/** Soft sea waves for the top and bottom of the sign-in screens. */
export function SeaWaves({ position }: { position: 'top' | 'bottom' }) {
  return (
    <svg className={`sea sea-${position}`} viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 60c60-30 120-30 200 0s140 30 200 0v60H0z" fill="var(--sea-3)" />
      <path d="M0 80c70-24 130-20 200 4s130 20 200-4v40H0z" fill="var(--sea-2)" />
      <path d="M0 100c60-14 140-14 200 2s140 12 200-2v20H0z" fill="var(--sea-1)" />
    </svg>
  )
}

export function LangSwitch() {
  const { lang } = useT()
  const next: Lang = lang === 'en' ? 'sw' : 'en'
  return (
    <button type="button" className="lang" onClick={() => setLang(next)} aria-label={next === 'sw' ? 'Badilisha lugha kuwa Kiswahili' : 'Change language to English'}>
      {lang.toUpperCase()}
      <Icon name="chevron" size={16} />
    </button>
  )
}

/** White sheet with a soft wave along its top edge. */
function SheetEdge() {
  return (
    <svg className="sheet-edge" viewBox="0 0 400 40" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 22C70 4 130 2 200 14s140 18 200 0v26H0z" fill="var(--card)" />
    </svg>
  )
}

/** The frame every sign-in screen sits in: sky and waves at the top, a white sheet, sea at the bottom. */
export function AuthShell({ children, backTo, art }: { children: ReactNode; backTo?: string; art?: ReactNode }) {
  const { t } = useT()
  return (
    <div className="auth">
      <SeaWaves position="top" />
      <div className="auth-col">
        <header className="auth-head">
          {backTo ? (
            <button type="button" className="round" onClick={() => (history.length > 1 ? history.back() : navigate(backTo))} aria-label={t.back}>
              <Icon name="back" />
            </button>
          ) : (
            <span className="round-spacer" />
          )}
          <Logo />
          <span className="round-spacer" />
        </header>
        <div className="sheet">
          <SheetEdge />
          <main className="sheet-body">
            {art}
            {children}
          </main>
          <SeaWaves position="bottom" />
        </div>
      </div>
    </div>
  )
}

export function Primary({ children, busy, arrow, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; arrow?: boolean }) {
  return (
    <button className="cta" disabled={rest.disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <span className="spinner light" aria-hidden="true" /> : null}
      {children}
      {arrow && !busy ? <Icon name="arrow" /> : null}
    </button>
  )
}

type BoxProps = InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; icon: IconName; hint?: ReactNode; error?: string; end?: ReactNode; outside?: boolean }

/** Input with the icon on the left. The label sits inside the box, or above it with `outside`. */
export function Box({ label, icon, hint, error, end, className, outside, ...input }: BoxProps) {
  const id = useId()
  const describedBy = [hint ? `${id}-h` : '', error ? `${id}-e` : ''].filter(Boolean).join(' ') || undefined
  return (
    <div className="field">
      {outside ? (
        <label className="out-label" htmlFor={id}>
          {label}
        </label>
      ) : null}
      <div className={['box', outside ? 'slim' : '', error ? 'bad' : '', className].filter(Boolean).join(' ')}>
        <Icon name={icon} />
        <div className="box-main">
          {outside ? null : <label htmlFor={id}>{label}</label>}
          <input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...input} />
        </div>
        {end}
      </div>
      {error ? (
        <span className="field-error" id={`${id}-e`}>
          {error}
        </span>
      ) : hint ? (
        <span className="field-hint" id={`${id}-h`}>
          {hint}
        </span>
      ) : null}
    </div>
  )
}

export function PasswordBox(props: Omit<BoxProps, 'icon' | 'type' | 'end'>) {
  const { t } = useT()
  const [show, setShow] = useState(false)
  return (
    <Box
      {...props}
      icon="lock"
      type={show ? 'text' : 'password'}
      end={
        <button type="button" className="eye" onClick={() => setShow((s) => !s)} aria-label={show ? t.hide : t.show} aria-pressed={show}>
          <Icon name={show ? 'eyeOff' : 'eye'} />
        </button>
      }
    />
  )
}

/** Country picker plus the local number. */
export function PhoneBox({ label, dial, onDial, value, onChange, error, hint, outside }: {
  label: ReactNode
  outside?: boolean
  dial: string
  onDial: (d: string) => void
  value: string
  onChange: (v: string) => void
  error?: string
  hint?: ReactNode
}) {
  const { t } = useT()
  const id = useId()
  const country = COUNTRIES.find((c) => c.dial === dial) ?? COUNTRIES[0]!
  const picker = (
    <span className="cc">
      <span aria-hidden="true">{country.flag}</span>
      <select aria-label={t.country} value={dial} onChange={(e) => onDial(e.target.value)} disabled={COUNTRIES.length < 2}>
        {COUNTRIES.map((c) => (
          <option key={c.code} value={c.dial}>
            {c.name} {c.dial}
          </option>
        ))}
      </select>
      <span className="cc-dial">{country.dial}</span>
      <Icon name="chevron" size={14} />
    </span>
  )
  const input = <input id={id} type="tel" inputMode="tel" autoComplete="tel-national" placeholder={country.example} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} />
  const below = error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null
  if (outside) {
    return (
      <div className="field">
        <label className="out-label" htmlFor={id}>
          {label}
        </label>
        <div className={error ? 'box slim split bad' : 'box slim split'}>
          {picker}
          {input}
        </div>
        {below}
      </div>
    )
  }
  return (
    <div className="field">
      <div className={error ? 'box bad' : 'box'}>
        <Icon name="phone" />
        <div className="box-main">
          <label htmlFor={id}>{label}</label>
          <div className="phone-row">
            {picker}
            {input}
          </div>
        </div>
      </div>
      {below}
    </div>
  )
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  const id = useId()
  return (
    <div className="check">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>{children}</label>
    </div>
  )
}

export function Note({ kind = 'error', children }: { kind?: 'error' | 'info' | 'success'; children: ReactNode }) {
  if (!children) return null
  return (
    <div className={`note ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {kind === 'info' ? <Icon name="info" /> : null}
      <span>{children}</span>
    </div>
  )
}
