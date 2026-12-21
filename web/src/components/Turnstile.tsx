import { useEffect, useRef } from 'react'

import { TURNSTILE_SITE_KEY as SITE_KEY } from '../lib/policy'

declare global {
  interface Window {
    turnstile?: { render: (el: HTMLElement, opts: Record<string, unknown>) => string; remove: (id: string) => void }
  }
}

/** Cloudflare Turnstile bot check. Shows nothing when no site key is set (development). */
export function Turnstile({ onToken }: { onToken: (token: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!SITE_KEY || !box.current) return
    let widget: string | undefined
    const mount = () => {
      if (box.current && window.turnstile) {
        widget = window.turnstile.render(box.current, {
          sitekey: SITE_KEY,
          callback: (t: string) => onToken(t),
          'expired-callback': () => onToken(null),
          'error-callback': () => onToken(null),
        })
      }
    }
    if (window.turnstile) mount()
    else {
      const s = document.createElement('script')
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      s.async = true
      s.onload = mount
      document.head.appendChild(s)
    }
    return () => {
      if (widget && window.turnstile) window.turnstile.remove(widget)
    }
  }, [onToken])
  return SITE_KEY ? <div ref={box} /> : null
}

