import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import { AuthProvider } from './lib/auth'
import { PrivacyProvider } from './lib/privacy'
import '@fontsource-variable/inter'
import './index.css'
import { registerServiceWorker } from './lib/pwa'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true },
    // Mutações nunca são repetidas automaticamente (evita operações duplicadas).
    mutations: { retry: false },
  },
})

registerServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <PrivacyProvider>
          <App />
        </PrivacyProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
