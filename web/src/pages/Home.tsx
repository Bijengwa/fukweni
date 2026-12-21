import { Brand, Page, Alert } from '../components/ui'

/** Shown once after an account was deleted. */
export function Home() {
  const msg = new URLSearchParams(location.search).get('m') ?? ''
  return (
    <Page>
      <Brand />
      <Alert kind="info">{msg.slice(0, 200)}</Alert>
      <a href="/">Back</a>
    </Page>
  )
}
