import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, errorText } from '../lib/api'
import { createPasskey, withStepUp } from '../lib/passkey'
import { can, useSession } from '../lib/sessionContext'
import { Alert, Brand, Button, Field, Loading, Page } from '../components/ui'

type Tab = 'staff' | 'users' | 'audit' | 'security'
const ROLES = ['admin', 'verifier', 'moderator', 'support', 'finance_viewer', 'auditor']
const nice = (s: string) => s.replace('_', ' ')
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'never')
const local9 = (v: string) => `+255${v.replace(/\D/g, '').replace(/^0/, '')}`

export function Dashboard() {
  const { me, signOut } = useSession()
  const tabs = ([
    can(me, 'staff.view') && ['staff', 'Staff'],
    can(me, 'users.view') && ['users', 'Users'],
    can(me, 'audit.view') && ['audit', 'Audit log'],
    ['security', 'My security'],
  ] as ([Tab, string] | false)[]).filter((x): x is [Tab, string] => !!x)
  const [tab, setTab] = useState<Tab>(tabs[0]![0])
  return (
    <Page wide>
      <div className="topbar">
        <Brand />
        <div className="row">
          <span className="muted small">
            {me?.user.name ?? 'Staff'} · <span className="badge">{nice(me?.role ?? '')}</span>
          </span>
          <Button variant="secondary" onClick={() => void signOut()}>Sign out</Button>
        </div>
      </div>
      <nav className="tabs" aria-label="Sections">
        {tabs.map(([k, label]) => (
          <button key={k} className="tab" aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>{label}</button>
        ))}
      </nav>
      {tab === 'staff' ? <StaffTab /> : tab === 'users' ? <UsersTab /> : tab === 'audit' ? <AuditTab /> : <SecurityTab />}
    </Page>
  )
}

type Staff = { id: string; name: string | null; phone_number: string; role: string; status: string; last_admin_login_at: string | null }

function StaffTab() {
  const { me } = useSession()
  const [rows, setRows] = useState<Staff[] | null>(null)
  const [phone, setPhone] = useState('')
  const [role, setRole] = useState('support')
  const [link, setLink] = useState<{ link: string; usableAfter: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const manage = can(me, 'staff.manage')
  const load = useCallback(async () => {
    try {
      setRows((await api<{ staff: Staff[] }>('/staff')).staff)
    } catch (err) {
      setError(errorText(err))
    }
  }, [])
  useEffect(() => {
    Promise.resolve().then(load)
  }, [load])

  async function invite(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      setLink(await withStepUp(() => api('/staff/invites', { body: { phone: local9(phone), role } })))
      setPhone('')
      await load()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  async function change(id: string, body: object) {
    setError('')
    try {
      await withStepUp(() => api(`/staff/${id}`, { method: 'PATCH', body }))
      await load()
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <>
      <Alert>{error}</Alert>
      {manage ? (
        <form className="card" onSubmit={invite}>
          <h2>Invite staff</h2>
          <p className="muted small">The invite opens after 24 hours and every owner gets an SMS. You will be asked for your passkey.</p>
          <div className="phone">
            <span className="prefix">+255</span>
            <input className="input" aria-label="Mobile number" type="tel" placeholder="7XX XXX XXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <select className="input" aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLES.map((r) => <option key={r} value={r}>{nice(r)}</option>)}
          </select>
          <Button type="submit" busy={busy} disabled={phone.replace(/\D/g, '').replace(/^0/, '').length !== 9}>Create invite link</Button>
          {link ? (
            <Alert kind="info">
              Send this link privately to the person. It is shown only now and works once. Opens {when(link.usableAfter)}.
              <pre className="codes" style={{ columns: 1, wordBreak: 'break-all', whiteSpace: 'pre-wrap' }}>{link.link}</pre>
            </Alert>
          ) : null}
        </form>
      ) : null}
      <section className="card">
        <h2>Team</h2>
        {!rows ? <Loading /> : (
          <div className="scroll">
            <table>
              <thead><tr><th>Name</th><th>Phone</th><th>Role</th><th>Status</th><th>Last sign-in</th>{manage ? <th /> : null}</tr></thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name ?? '—'}</td><td>{s.phone_number}</td><td>{nice(s.role)}</td>
                    <td><span className={`badge ${s.status === 'active' ? 'ok' : 'warn'}`}>{s.status}</span></td>
                    <td>{when(s.last_admin_login_at)}</td>
                    {manage ? (
                      <td>{s.role !== 'owner' && s.id !== me?.user.id ? (
                        <Button variant="secondary" onClick={() => change(s.id, { status: s.status === 'suspended' ? 'active' : 'suspended' })}>
                          {s.status === 'suspended' ? 'Restore' : 'Suspend'}
                        </Button>
                      ) : null}</td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}

type U = { id: string; name: string | null; phone_number: string; account_stage: string; status: string; locked_reason: string | null; last_login_at: string | null }

function UsersTab() {
  const { me } = useSession()
  const [phone, setPhone] = useState('')
  const [users, setUsers] = useState<U[] | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function search(e: FormEvent) {
    e.preventDefault()
    setError('')
    setNotice('')
    try {
      setUsers((await api<{ users: U[] }>(`/users?phone=${encodeURIComponent(local9(phone))}`)).users)
    } catch (err) {
      setError(errorText(err))
    }
  }
  async function act(u: U, kind: 'suspend' | 'unsuspend' | 'unlock') {
    setError('')
    try {
      const body = kind === 'unlock' ? { evidence: reason } : { reason }
      await withStepUp(() => api(`/users/${u.id}/${kind}`, { body }))
      setNotice('Done. This is saved in the audit log.')
      setReason('')
      setUsers((await api<{ users: U[] }>(`/users?phone=${encodeURIComponent(local9(phone))}`)).users)
    } catch (err) {
      setError(errorText(err))
    }
  }
  return (
    <>
      <form className="card" onSubmit={search}>
        <h2>Find a user</h2>
        <p className="muted small">Search is by full phone number. Each search is written to the audit log.</p>
        <div className="phone">
          <span className="prefix">+255</span>
          <input className="input" aria-label="Mobile number" type="tel" placeholder="7XX XXX XXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <Button type="submit" disabled={phone.replace(/\D/g, '').replace(/^0/, '').length !== 9}>Search</Button>
      </form>
      <Alert>{error}</Alert>
      <Alert kind="success">{notice}</Alert>
      {users ? (
        <section className="card">
          {users.length === 0 ? <p className="muted">No user with this number.</p> : (
            <>
              <Field label="Reason or evidence (saved in the audit log)" hint="Needed to suspend, restore or unlock. For unlock, write who confirmed the person (for example the church leader) and how." value={reason} onChange={(e) => setReason(e.target.value)} />
              {users.map((u) => (
                <div key={u.id} className="stack">
                  <div className="spread">
                    <div className="stack" style={{ gap: 2 }}>
                      <span className="label">{u.name ?? 'No name yet'} · {u.phone_number}</span>
                      <span className="hint">{u.account_stage} · {u.status}{u.locked_reason ? ` · locked: ${nice(u.locked_reason)}` : ''} · last sign-in {when(u.last_login_at)}</span>
                    </div>
                  </div>
                  <div className="row">
                    {can(me, 'users.suspend') ? (u.status === 'suspended'
                      ? <Button variant="secondary" disabled={reason.length < 5} onClick={() => act(u, 'unsuspend')}>Restore</Button>
                      : <Button variant="danger" disabled={reason.length < 5 || u.status !== 'active'} onClick={() => act(u, 'suspend')}>Suspend</Button>) : null}
                    {can(me, 'users.unlock') && u.locked_reason ? <Button variant="secondary" disabled={reason.length < 10} onClick={() => act(u, 'unlock')}>Unlock</Button> : null}
                  </div>
                </div>
              ))}
            </>
          )}
        </section>
      ) : null}
    </>
  )
}

type Entry = { id: number; action: string; target_type: string | null; actor_name: string | null; created_at: string; ip_address: string | null }

function AuditTab() {
  const [rows, setRows] = useState<Entry[] | null>(null)
  const [more, setMore] = useState(true)
  const [error, setError] = useState('')
  const load = useCallback(async (before?: number) => {
    try {
      const r = await api<{ entries: Entry[] }>(`/audit${before ? `?before=${before}` : ''}`)
      setRows((old) => (before ? [...(old ?? []), ...r.entries] : r.entries))
      setMore(r.entries.length === 50)
    } catch (err) {
      setError(errorText(err))
    }
  }, [])
  useEffect(() => {
    Promise.resolve().then(() => load())
  }, [load])
  return (
    <section className="card">
      <h2>Audit log</h2>
      <p className="muted small">Every admin action is saved here. Nobody can edit or delete these lines.</p>
      <Alert>{error}</Alert>
      {!rows ? <Loading /> : rows.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <div className="scroll">
          <table>
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>IP</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}><td>{when(r.created_at)}</td><td>{r.actor_name ?? '—'}</td><td>{r.action}</td><td>{r.ip_address ?? ''}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {more && rows?.length ? <Button variant="secondary" onClick={() => load(rows.at(-1)!.id)}>Load older</Button> : null}
    </section>
  )
}

function SecurityTab() {
  const { me, reload } = useSession()
  const [codes, setCodes] = useState<string[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function addPasskey() {
    setError('')
    try {
      await withStepUp(async () => {
        const o = await api<{ challengeId: string; options: Parameters<typeof createPasskey>[1] }>('/me/passkeys/options', { body: {} })
        const { challengeId, response } = await createPasskey(o.challengeId, o.options)
        await api('/me/passkeys', { body: { challengeId, response, name: `Passkey ${new Date().toLocaleDateString()}` } })
      })
      setNotice('New passkey added.')
      await reload()
    } catch (err) {
      setError(errorText(err))
    }
  }
  async function remove(id: string) {
    setError('')
    try {
      await withStepUp(() => api(`/me/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE' }))
      await reload()
    } catch (err) {
      setError(errorText(err))
    }
  }
  async function newCodes() {
    setError('')
    try {
      setCodes((await withStepUp(() => api<{ recoveryCodes: string[] }>('/me/recovery-codes', { body: {} }))).recoveryCodes)
      await reload()
    } catch (err) {
      setError(errorText(err))
    }
  }
  return (
    <>
      <Alert>{error}</Alert>
      <Alert kind="success">{notice}</Alert>
      <section className="card">
        <div className="spread"><h2>My passkeys</h2><Button onClick={addPasskey}>Add passkey</Button></div>
        <p className="muted small">Keep at least two, for example a phone and a laptop.</p>
        <div className="list">
          {me?.passkeys.map((p) => (
            <div key={p.id} className="spread">
              <div className="stack" style={{ gap: 2 }}>
                <span className="label">{p.name}</span>
                <span className="hint">Added {when(p.created_at)} · last used {when(p.last_used_at)}</span>
              </div>
              {me.passkeys.length > 1 ? <Button variant="secondary" onClick={() => remove(p.id)}>Remove</Button> : null}
            </div>
          ))}
        </div>
      </section>
      <section className="card">
        <h2>Recovery codes</h2>
        <p className="muted small">{me?.recoveryCodesLeft} unused codes left. Making new ones cancels the old ones.</p>
        <div><Button variant="secondary" onClick={newCodes}>Make new recovery codes</Button></div>
        {codes ? <><Alert kind="warning">Shown once. Save them now.</Alert><pre className="codes">{codes.join('\n')}</pre></> : null}
      </section>
      <section className="card">
        <h2>This session</h2>
        <p className="muted small">Signs out after 30 minutes without use, and after 8 hours in all. Ends {when(me?.session.absolute_expires_at ?? null)} at the latest.</p>
      </section>
    </>
  )
}
