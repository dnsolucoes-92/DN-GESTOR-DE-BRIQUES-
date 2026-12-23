import { useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'

interface AuthState { session: Session | null; loading: boolean; recovering: boolean; finishRecovery: () => void }
const AuthContext = createContext<AuthState>({ session: null, loading: true, recovering: false, finishRecovery: () => {} })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [recovering, setRecovering] = useState(false)
  const queryClient = useQueryClient()
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false) })
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      // Link de recuperação de senha: o usuário precisa definir a nova senha.
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      // Ao sair, nada do assinante anterior fica em memória para a próxima conta.
      if (event === 'SIGNED_OUT') queryClient.clear()
      setSession(s)
      setLoading(false)
    })
    return () => data.subscription.unsubscribe()
  }, [queryClient])
  return (
    <AuthContext.Provider value={{ session, loading, recovering, finishRecovery: () => setRecovering(false) }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
