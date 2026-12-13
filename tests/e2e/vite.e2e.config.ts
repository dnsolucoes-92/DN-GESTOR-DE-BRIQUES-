// Vite para E2E: o app aponta para o próprio dev server, que repassa
// /auth/v1 -> GoTrue (9999) e /rest/v1 -> PostgREST (3000), como o gateway do Supabase.
import { createHmac } from 'node:crypto'
import { defineConfig, mergeConfig } from 'vite'
import base from '../../vite.config'

const SECRET = 'e2e-local-jwt-secret-with-at-least-32-chars'
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role: 'anon', iss: 'e2e', exp: 4102444800 })}`
const anonKey = `${unsigned}.${createHmac('sha256', SECRET).update(unsigned).digest('base64url')}`

export default mergeConfig(base, defineConfig({
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('http://localhost:5173'),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(anonKey),
    'import.meta.env.VITE_LEGAL_NAME': JSON.stringify('Responsável E2E'),
    'import.meta.env.VITE_LEGAL_EMAIL': JSON.stringify('contato-e2e@exemplo.com'),
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/auth/v1': { target: 'http://127.0.0.1:9999', rewrite: (p) => p.replace(/^\/auth\/v1/, '') },
      '/rest/v1': { target: 'http://127.0.0.1:3000', rewrite: (p) => p.replace(/^\/rest\/v1/, '') },
      // Edge Functions locais (tests/e2e/functions.sh)
      '/functions/v1/billing': { target: 'http://127.0.0.1:8001', rewrite: () => '/' },
      '/functions/v1/asaas-webhook': { target: 'http://127.0.0.1:8002', rewrite: () => '/' },
    },
  },
}))
