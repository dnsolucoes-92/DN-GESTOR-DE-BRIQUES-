import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * Sem VITE_SUPABASE_URL/ANON_KEY o app só mostra "configure o .env" e o
 * resto do código é eliminado do pacote. Um deploy assim publicaria um app
 * inutilizável, então o build de produção falha cedo.
 */
function requireSupabaseEnv(): Plugin {
  return {
    name: 'require-supabase-env',
    config(_, { command, mode }) {
      if (command !== 'build') return
      const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
      const missing = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'].filter((k) => !env[k])
      if (missing.length) {
        throw new Error(`Build cancelado: defina ${missing.join(' e ')} (veja .env.example).`)
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), requireSupabaseEnv()],
})
