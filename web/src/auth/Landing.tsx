import { useEffect, useState } from 'react'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/router'
import { Icon, LangSwitch, Logo } from './kit'

/** Drawn beach at sunrise: sky, sun, palm leaves and sea. No photo, so nothing loads from outside. */
function Beach() {
  return (
    <svg className="beach" viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#cfe9f3" />
          <stop offset=".45" stopColor="#f3f1e6" />
          <stop offset=".62" stopColor="#fbe7c8" />
        </linearGradient>
        <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3fb3bf" />
          <stop offset="1" stopColor="#0f7d89" />
        </linearGradient>
      </defs>
      <rect width="400" height="800" fill="url(#sky)" />
      <circle cx="300" cy="470" r="70" fill="#fff6dd" opacity=".9" />
      <path d="M0 600c80-14 150-8 220-2s130 4 180-6v208H0z" fill="url(#sea)" />
      <path d="M0 640c70-20 140-10 200 6s140 12 200-8v162H0z" fill="#58c4cc" opacity=".55" />
      <path d="M0 690c60-16 150-18 220 2s130 10 180-4v112H0z" fill="#e9f7f6" opacity=".85" />
      <path d="M0 720c80-10 160-6 240 6s110 6 160 0v74H0z" fill="#f4ead6" />
      <g stroke="#2f6b3a" strokeWidth="3" fill="none" strokeLinecap="round" opacity=".85">
        <path d="M-10 -10c40 30 70 70 90 130" />
        <path d="M20 10c30 10 55 25 75 50M30 30c25 0 50 10 70 25M40 55c20 5 40 15 55 30M50 80c15 5 30 15 40 30" />
        <path d="M5 20c0 30 10 55 25 80M15 45c-5 25 0 50 10 75M25 70c-5 20-2 40 5 60" />
      </g>
    </svg>
  )
}

export function Landing() {
  const { t } = useT()
  const [photo, setPhoto] = useState(false)
  useEffect(() => {
    const img = new Image()
    img.onload = () => setPhoto(true)
    img.src = '/welcome-beach.jpg'
  }, [])
  return (
    <div className="landing">
      <Beach />
      {/* Real photo goes in web/public/welcome-beach.jpg. If it is missing, the drawing above shows. */}
      {photo ? <div className="beach-photo" aria-hidden="true" /> : null}
      <div className="landing-col">
        <div className="landing-top">
          <LangSwitch />
        </div>
        <Logo big />
        <h1 className="display">{t.tagline}</h1>
        <p className="lead">{t.intro}</p>
        <figure className="verse">
          <blockquote>{t.verse}</blockquote>
          <figcaption>{t.verseRef}</figcaption>
        </figure>
        <div className="landing-actions">
          <button type="button" className="cta" onClick={() => navigate('/signin')}>
            {t.signIn}
            <Icon name="arrow" />
          </button>
          <button type="button" className="cta outline" onClick={() => navigate('/signup')}>
            {t.createAccount}
          </button>
        </div>
      </div>
    </div>
  )
}
