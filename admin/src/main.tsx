import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { SessionProvider } from './lib/session'
import { App } from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider>
      <App />
    </SessionProvider>
  </StrictMode>,
)
