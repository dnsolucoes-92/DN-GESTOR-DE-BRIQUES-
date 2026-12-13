import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * Sem VITE_SUPABASE_URL/ANON_KEY o app só mostra "configure o .env" e o
 * resto do código é eliminado do pacote. Sem VITE_LEGAL_NAME/EMAIL os termos
 * sairiam sem responsável e contato (exigência da LGPD). Um deploy assim não
 * pode ir ao ar, então o build de produção falha cedo.
 */
function requireSupabaseEnv(): Plugin {
  return {
    name: 'require-supabase-env',
    config(_, { command, mode }) {
      if (command !== 'build') return
      const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
      // VITE_LEGAL_*: responsável e contato exibidos nos Termos e na Política de Privacidade (LGPD).
      const missing = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_LEGAL_NAME', 'VITE_LEGAL_EMAIL'].filter((k) => !env[k]?.trim())
      if (missing.length) {
        throw new Error(`Build cancelado: defina ${missing.join(', ')} (veja .env.example).`)
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), requireSupabaseEnv()],
})
