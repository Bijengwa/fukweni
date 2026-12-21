import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

// Port 3202 is registered for the Fukweni user web app in ../../PROFF-STANDARDS.md.
const PORT = 3202
const API_DEV = 'http://localhost:3201'

/** Adds a strict Content-Security-Policy to the built page (not in dev, where Vite needs inline scripts). */
function csp(apiUrl: string): Plugin {
  const api = apiUrl ? new URL(apiUrl).origin : ''
  const policy = [
    "default-src 'self'",
    "script-src 'self' https://challenges.cloudflare.com",
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src 'self' ${api}`.trim(),
    'frame-src https://challenges.cloudflare.com',
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ')
  return {
    name: 'fukweni-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`),
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    plugins: [react(), csp(env.VITE_API_URL ?? '')],
    server: {
      port: PORT,
      strictPort: true,
      // Same origin in development, so the HttpOnly session cookie just works.
      proxy: { '/v1': { target: API_DEV, changeOrigin: false } },
    },
    preview: { port: PORT, strictPort: true },
    build: { sourcemap: false },
  }
})
