import { usePath } from './lib/router'
import { useSession } from './lib/sessionContext'
import { Brand, Loading, Page } from './components/ui'
import { SignIn } from './pages/SignIn'
import { Invite } from './pages/Invite'
import { Dashboard } from './pages/Dashboard'

export function App() {
  const { me, loading } = useSession()
  const path = usePath()
  if (path === '/invite') return <Invite />
  if (loading) return <Page><Brand /><div className="card"><Loading /></div></Page>
  return me ? <Dashboard /> : <SignIn />
}
