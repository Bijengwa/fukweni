import { useEffect, useState, type FormEvent } from 'react'
import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/router'
import { COUNTRIES, toE164 } from '../lib/countries'
import { AuthShell, Note, PhoneBox, Primary } from './kit'

type Link = { status: string } | null

function Envelope() {
  return (
    <svg className="envelope" viewBox="0 0 200 120" aria-hidden="true">
      <ellipse cx="60" cy="100" rx="38" ry="22" fill="#7fcf8a" opacity=".7" />
      <rect x="62" y="30" width="92" height="64" rx="10" fill="#bfe8f0" />
      <path d="M62 38l46 32 46-32" fill="none" stroke="#2aa7b5" strokeWidth="6" strokeLinejoin="round" />
      <circle cx="150" cy="86" r="18" fill="#14909c" />
      <path d="M142 86l6 6 11-12" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M162 22l6-8M172 34l9-3M150 16l1-9" stroke="#2aa7b5" strokeWidth="4" strokeLinecap="round" />
    </svg>
  )
}

/** Teen (13 to 17): ask a parent or guardian to approve the account. */
export function ParentRequestPage() {
  const { t } = useT()
  const { reload, signOut } = useAuth()
  const [link, setLink] = useState<Link>(null)
  const [dial, setDial] = useState(COUNTRIES[0]!.dial)
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  useEffect(() => {
    api<{ link: Link }>('/v1/me/guardian').then((r) => setLink(r.link)).catch(() => undefined)
  }, [])

  async function send(e: FormEvent) {
    e.preventDefault()
    if (phone.replace(/\D/g, '').length < 7) {
      setError(t.phoneNeeded)
      return
    }
    setBusy(true)
    setError('')
    setDone('')
    try {
      await api('/v1/me/guardian', { body: { phone: toE164(dial, phone) } })
      setDone(t.sent)
      setLink({ status: 'invited' })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function check() {
    const me = await reload()
    if (me?.account_stage === 'active') navigate('/', true)
    else setDone(t.notYet)
  }

  return (
    <AuthShell art={<Envelope />}>
      <h1>{t.parentTitle}</h1>
      <p className="sub">{t.parentSub}</p>
      <form className="form" onSubmit={send} noValidate>
        <PhoneBox outside label={t.parentContact} dial={dial} onDial={setDial} value={phone} onChange={setPhone} />
        <Note>{error}</Note>
        <Note kind="success">{done || (link?.status === 'invited' ? t.sent : '')}</Note>
        <Primary type="submit" busy={busy}>
          {link ? t.sendAgain : t.sendApproval}
        </Primary>
      </form>
      <Note kind="info">{t.parentInfo}</Note>
      <div className="between">
        <button type="button" className="link-btn" onClick={check}>
          {t.approvedCheck}
        </button>
        <button type="button" className="link-btn" onClick={() => signOut().then(() => navigate('/', true))}>
          {t.signOut}
        </button>
      </div>
    </AuthShell>
  )
}
