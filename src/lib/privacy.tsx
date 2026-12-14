import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

const KEY = 'briques.ocultar-valores'
const Ctx = createContext<{ hidden: boolean; toggle: () => void }>({ hidden: false, toggle: () => {} })

/** "Esconder valores" (olho), como nos apps de banco. Fica salvo neste aparelho. */
export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) === '1')
  const toggle = useCallback(() => setHidden((h) => {
    localStorage.setItem(KEY, h ? '0' : '1')
    return !h
  }), [])
  return <Ctx.Provider value={{ hidden, toggle }}>{children}</Ctx.Provider>
}

export const usePrivacy = () => useContext(Ctx)

/** Mostra o valor ou "R$ ••••" quando a pessoa escondeu os valores. */
export function Secret({ children }: { children: ReactNode }) {
  const { hidden } = usePrivacy()
  return hidden ? <span aria-label="Valor oculto">R$ ••••</span> : <>{children}</>
}
