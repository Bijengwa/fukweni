import { useCallback, useEffect, useState } from 'react'
import { api, errorText } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { navigate } from '../lib/router'
import { Link } from '../components/Link'
import { CONSENTS, ageFrom, type ConsentKey } from '../lib/policy'
import { Alert, Brand, Button, Loading, Page, Switch } from '../components/ui'
import { StepUp } from '../components/StepUp'

type Session = { id: string; client: string; user_agent: string | null; ip_address: string | null; created_at: string; last_used_at: string; current: boolean }

function deviceName(s: Session): string {
  if (s.client === 'mobile') return 'Fukweni app'
  const ua = s.user_agent ?? ''
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : ''
  return os ? `${browser} on ${os}` : browser
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function Account() {
  const { me, signOut } = useAuth()
  const [sessions, setSessions] = useState<Session[] | null>(null)
  const [consents, setConsents] = useState<Record<string, boolean> | null>(null)
  const [policyVersion, setPolicyVersion] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [deleting, setDeleting] = useState<'no' | 'confirm' | 'stepup'>('no')

  const load = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([
        api<{ sessions: Session[] }>('/v1/auth/sessions'),
        api<{ policyVersion: string; consents: Record<string, boolean> }>('/v1/me/consents'),
      ])
      setSessions(s.sessions)
      setConsents(c.consents)
      setPolicyVersion(c.policyVersion)
    } catch (err) {
      setError(errorText(err))
    }
  }, [])
  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  const isTeen = me?.birth_date ? ageFrom(me.birth_date) < 18 : true

  async function toggle(key: ConsentKey, value: boolean) {
    setError('')
    try {
      const r = await api<{ consents: Record<string, boolean> }>('/v1/me/consents', { body: { policyVersion, consents: { [key]: value } } })
      setConsents(r.consents)
    } catch (err) {
      setError(errorText(err))
    }
  }

  async function endSession(id: string) {
    try {
      await api(`/v1/auth/sessions/${id}`, { method: 'DELETE' })
      setSessions((s) => s?.filter((x) => x.id !== id) ?? null)
      setNotice('That device is signed out.')
    } catch (err) {
      setError(errorText(err))
    }
  }

  async function deleteAccount() {
    try {
      const r = await api<{ message: string }>('/v1/me/delete', { body: {} })
      await signOut()
      navigate(`/?deleted=1&m=${encodeURIComponent(r.message)}`, true)
    } catch (err) {
      setError(errorText(err))
      setDeleting('no')
    }
  }

  return (
    <Page wide>
      <div className="topbar">
        <Brand />
        <Button variant="secondary" onClick={() => signOut().then(() => navigate('/', true))}>
          Sign out
        </Button>
      </div>

      <section className="card">
        <div className="spread">
          <div className="stack" style={{ gap: 2 }}>
            <h1>{me?.name}</h1>
            <span className="muted small">Born {me?.birth_date}</span>
          </div>
          <span className="badge ok">Active</span>
        </div>
        {!isTeen ? (
          <Link href="/parent" className="small">
            Parent or guardian? Approve your child’s account →
          </Link>
        ) : null}
      </section>

      <Alert>{error}</Alert>
      <Alert kind="success">{notice}</Alert>

      <section className="card">
        <h2>Privacy choices</h2>
        {isTeen ? <p className="muted small">Your parent or guardian manages these settings.</p> : null}
        {!consents ? (
          <Loading />
        ) : (
          <div>
            {CONSENTS.filter((c) => !c.required).map((c) => (
              <Switch key={c.key} label={c.label} description={c.description} checked={Boolean(consents[c.key])} disabled={isTeen} onChange={(v) => toggle(c.key, v)} />
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="spread">
          <h2>Signed-in devices</h2>
          <Button variant="ghost" onClick={() => signOut(true).then(() => navigate('/', true))}>
            Sign out everywhere
          </Button>
        </div>
        {!sessions ? (
          <Loading />
        ) : sessions.length === 0 ? (
          <p className="muted">No devices.</p>
        ) : (
          <div className="list">
            {sessions.map((s) => (
              <div key={s.id} className="spread">
                <div className="stack" style={{ gap: 2 }}>
                  <span className="label">
                    {deviceName(s)} {s.current ? <span className="badge">This device</span> : null}
                  </span>
                  <span className="hint">Last used {when(s.last_used_at)}</span>
                </div>
                {!s.current ? (
                  <Button variant="secondary" onClick={() => endSession(s.id)}>
                    Sign out
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h2>Delete account</h2>
        <p className="muted small">Your account is closed now and deleted for good after 30 days. Sign in before then if you change your mind.</p>
        {deleting === 'no' ? (
          <div>
            <Button variant="danger" onClick={() => setDeleting('confirm')}>
              Delete my account
            </Button>
          </div>
        ) : deleting === 'confirm' ? (
          <div className="row">
            <Button variant="danger" onClick={() => setDeleting('stepup')}>
              Yes, delete it
            </Button>
            <Button variant="secondary" onClick={() => setDeleting('no')}>
              Keep my account
            </Button>
          </div>
        ) : (
          <StepUp reason="Deleting your account needs a new code sent to your phone." onDone={deleteAccount} onCancel={() => setDeleting('no')} />
        )}
      </section>
    </Page>
  )
}
