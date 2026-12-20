import { useCallback, useEffect, useState } from 'react'
import { api, ApiError, errorText } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { Link } from '../components/Link'
import { CONSENTS } from '../lib/policy'
import { Alert, Brand, Button, Loading, Page, Switch } from '../components/ui'
import { StepUp } from '../components/StepUp'

type Request = { id: string; name: string | null; age: number | null; invitedAt: string }
type Child = { id: string; name: string | null; age: number | null; paused: boolean; consents: Record<string, boolean>; churches: { id: string; name: string }[] }

/** What a parent may allow for a teen. Marketing is never offered. */
const TEEN_CHOICES = CONSENTS.filter((c) => c.key !== 'marketing')

export function Parent() {
  const { me } = useAuth()
  const [requests, setRequests] = useState<Request[] | null>(null)
  const [children, setChildren] = useState<Child[] | null>(null)
  const [policyVersion, setPolicyVersion] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [choices, setChoices] = useState<Record<string, boolean>>({ terms: true, privacy: true })
  const [pending, setPending] = useState<{ reason: string; run: () => Promise<void> } | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [r, c, p] = await Promise.all([
        api<{ requests: Request[] }>('/v1/guardian/requests'),
        api<{ children: Child[] }>('/v1/guardian/children'),
        api<{ policyVersion: string }>('/v1/me/consents'),
      ])
      setRequests(r.requests)
      setChildren(c.children)
      setPolicyVersion(p.policyVersion)
    } catch (err) {
      setError(errorText(err))
    }
  }, [])
  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  /** Runs a sensitive action; if the server asks for a fresh code, asks for it, then runs it again. */
  async function sensitive(reason: string, run: () => Promise<void>) {
    setError('')
    setNotice('')
    try {
      await run()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'step_up_required') setPending({ reason, run })
      else setError(errorText(err))
    }
  }

  const approve = (id: string) =>
    sensitive('Approving a child’s account needs a new code sent to your phone.', async () => {
      await api(`/v1/guardian/requests/${id}/approve`, { body: { policyVersion, consents: choices } })
      setOpen(null)
      setNotice('Approved. Their account is open now.')
      await load()
    })

  async function decline(id: string) {
    try {
      await api(`/v1/guardian/requests/${id}/decline`, { body: {} })
      setNotice('Request declined.')
      await load()
    } catch (err) {
      setError(errorText(err))
    }
  }

  const setChildConsent = (child: Child, key: string, value: boolean) =>
    sensitive('Changing your child’s settings needs a new code sent to your phone.', async () => {
      await api(`/v1/guardian/children/${child.id}/consents`, { body: { policyVersion, consents: { [key]: value } } })
      await load()
    })

  const pause = (child: Child) =>
    sensitive('', async () => {
      await api(`/v1/guardian/children/${child.id}/${child.paused ? 'resume' : 'pause'}`, { body: {} })
      setNotice(child.paused ? 'Account opened again.' : 'Account paused. They are signed out everywhere.')
      await load()
    })

  const remove = (child: Child) =>
    sensitive('Deleting your child’s account needs a new code sent to your phone.', async () => {
      await api(`/v1/guardian/children/${child.id}`, { method: 'DELETE' })
      setNotice('The account is closed and will be deleted in 30 days.')
      await load()
    })

  return (
    <Page wide>
      <div className="topbar">
        <Brand />
        <Link href="/account" className="small">
          My account
        </Link>
      </div>
      <div className="stack">
        <h1>Parent and guardian</h1>
        <p className="muted">Approve your child’s account and choose what they can use. You see their settings and churches, never their private messages or prayer journal.</p>
      </div>
      {me?.account_stage !== 'active' ? <Alert kind="warning">Finish setting up your own account first.</Alert> : null}
      <Alert>{error}</Alert>
      <Alert kind="success">{notice}</Alert>
      {pending ? (
        <StepUp
          reason={pending.reason || 'Confirm with a new code.'}
          onCancel={() => setPending(null)}
          onDone={() => {
            const run = pending.run
            setPending(null)
            void sensitive(pending.reason, run)
          }}
        />
      ) : null}

      <section className="card">
        <h2>Requests</h2>
        {!requests ? (
          <Loading />
        ) : requests.length === 0 ? (
          <p className="muted">No requests. When your child asks, you get an SMS and the request shows here.</p>
        ) : (
          <div className="list">
            {requests.map((r) => (
              <div key={r.id} className="stack">
                <div className="spread">
                  <div className="stack" style={{ gap: 2 }}>
                    <span className="label">{r.name ?? 'Your child'}</span>
                    <span className="hint">{r.age !== null ? `${r.age} years old · ` : ''}asked {new Date(r.invitedAt).toLocaleDateString()}</span>
                  </div>
                  {open !== r.id ? (
                    <div className="row">
                      <Button onClick={() => setOpen(r.id)}>Review</Button>
                      <Button variant="secondary" onClick={() => decline(r.id)}>
                        Decline
                      </Button>
                    </div>
                  ) : null}
                </div>
                {open === r.id ? (
                  <div className="card" style={{ boxShadow: 'none' }}>
                    <p className="small muted">Choose what {r.name ?? 'your child'} may use. You can change this later.</p>
                    <div>
                      {TEEN_CHOICES.map((c) => (
                        <Switch key={c.key} label={c.label.replace('I accept', 'Accept').replace('my', 'their') + (c.required ? ' (required)' : '')} description={c.description} checked={Boolean(choices[c.key])} onChange={(v) => setChoices((x) => ({ ...x, [c.key]: v }))} />
                      ))}
                    </div>
                    <div className="row">
                      <Button onClick={() => approve(r.id)} disabled={!choices.terms || !choices.privacy}>
                        Approve
                      </Button>
                      <Button variant="secondary" onClick={() => setOpen(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h2>My children</h2>
        {!children ? (
          <Loading />
        ) : children.length === 0 ? (
          <p className="muted">No approved children yet.</p>
        ) : (
          <div className="list">
            {children.map((c) => (
              <div key={c.id} className="stack">
                <div className="spread">
                  <div className="stack" style={{ gap: 2 }}>
                    <span className="label">
                      {c.name} {c.paused ? <span className="badge warn">Paused</span> : <span className="badge ok">Active</span>}
                    </span>
                    <span className="hint">
                      {c.age !== null ? `${c.age} years old` : ''}
                      {c.churches.length ? ` · ${c.churches.map((x) => x.name).join(', ')}` : ' · no churches yet'}
                    </span>
                  </div>
                  <div className="row">
                    <Button variant="secondary" onClick={() => pause(c)}>
                      {c.paused ? 'Resume' : 'Pause'}
                    </Button>
                    {confirmDelete === c.id ? (
                      <Button variant="danger" onClick={() => { setConfirmDelete(null); void remove(c) }}>
                        Yes, delete
                      </Button>
                    ) : (
                      <Button variant="danger" onClick={() => setConfirmDelete(c.id)}>
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
                <div>
                  {TEEN_CHOICES.filter((x) => !x.required).map((x) => (
                    <Switch key={x.key} label={x.label.replace('my', 'their')} description={x.description} checked={Boolean(c.consents[x.key])} onChange={(v) => setChildConsent(c, x.key, v)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </Page>
  )
}
