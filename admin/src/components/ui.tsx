import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'

export function Waves() {
  return (
    <div className="waves" aria-hidden="true">
      <svg viewBox="0 0 1440 48" preserveAspectRatio="none">
        <path d="M0 24c240-32 480-32 720 0s480 32 720 0v24H0z" fill="var(--bg)" />
      </svg>
    </div>
  )
}

export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="page">
      <Waves />
      <main className={wide ? 'container wide' : 'container'}>{children}</main>
    </div>
  )
}

export function Brand() {
  return (
    <div className="brand">
      <img src="/favicon.svg" alt="" />
      <span>Fukweni</span>
    </div>
  )
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'secondary' | 'ghost' | 'danger'; block?: boolean; busy?: boolean }
export function Button({ variant, block, busy, children, disabled, className, ...rest }: BtnProps) {
  const cls = ['btn', variant, block ? 'block' : '', className].filter(Boolean).join(' ')
  return (
    <button className={cls} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <span className="spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  )
}

export function Field({ label, hint, error, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  const id = useId()
  return (
    <div className="stack">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input id={id} className={['input', input.className].filter(Boolean).join(' ')} aria-invalid={error ? true : undefined} aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint ? (
        <span className="hint" id={`${id}-hint`}>
          {hint}
        </span>
      ) : null}
    </div>
  )
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'success' | 'warning' | 'info'; children: ReactNode }) {
  if (!children) return null
  return (
    <div className={`alert ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  )
}

export function Switch({ label, description, checked, onChange, disabled }: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="switch">
      <label htmlFor={id} className="stack" style={{ gap: 2 }}>
        <span className="label">{label}</span>
        {description ? <span className="hint">{description}</span> : null}
      </label>
      <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </div>
  )
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="stack" aria-label={label} role="status">
      <div className="skeleton" style={{ width: '60%' }} />
      <div className="skeleton" />
      <div className="skeleton" style={{ width: '80%' }} />
    </div>
  )
}
