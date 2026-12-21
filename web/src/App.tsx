import { useEffect } from 'react'
import { useAuth } from './lib/authContext'
import { navigate, usePath } from './lib/router'
import { Brand, Loading, Page } from './components/ui'
import { Welcome } from './pages/Welcome'
import { Account } from './pages/Account'
import { Parent } from './pages/Parent'
import { Landing } from './auth/Landing'
import { SignInPage } from './auth/SignInPage'
import { SignUpPage } from './auth/SignUpPage'
import { VerifyPage } from './auth/VerifyPage'
import { ParentRequestPage } from './auth/ParentRequestPage'
import { ForgotPage } from './auth/ForgotPage'
import { ResetPage } from './auth/ResetPage'
import { Home } from './pages/Home'

const SIGNED_OUT = new Set(['/', '/signin', '/signup', '/forgot', '/reset'])

/** Where a signed-in person belongs, by account stage. */
function homeFor(stage: string): string {
  switch (stage) {
    case 'active':
      return '/account'
    case 'waiting_parent':
      return '/waiting'
    case 'needs_verification':
      return '/verify'
    default:
      return '/welcome' // older phone-code accounts finishing their profile
  }
}

export function App() {
  const { me, loading } = useAuth()
  const path = usePath()

  useEffect(() => {
    if (loading) return
    if (!me) {
      // A parent who opened the SMS link signs in first, then comes back to /parent.
      if (path === '/parent') {
        sessionStorage.setItem('fukweni.after', '/parent')
        navigate('/signin', true)
      } else if (!SIGNED_OUT.has(path)) navigate('/', true)
      return
    }
    const home = homeFor(me.account_stage)
    const allowed = me.account_stage === 'active' ? path === '/account' || path === '/parent' : path === home
    if (!allowed) navigate(home, true)
  }, [me, loading, path])

  if (loading) {
    return (
      <Page>
        <Brand />
        <div className="card">
          <Loading />
        </div>
      </Page>
    )
  }
  if (!me) {
    switch (path) {
      case '/signin':
        return <SignInPage />
      case '/signup':
        return <SignUpPage />
      case '/forgot':
        return <ForgotPage />
      case '/reset':
        return <ResetPage />
      default:
        return new URLSearchParams(location.search).get('deleted') ? <Home /> : <Landing />
    }
  }
  switch (path) {
    case '/verify':
      return <VerifyPage />
    case '/welcome':
      return <Welcome />
    case '/waiting':
      return <ParentRequestPage />
    case '/parent':
      return <Parent />
    default:
      return <Account />
  }
}
