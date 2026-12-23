import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getSubscription, listMemberships } from './api'
import { billingState, usePlan, type BillingState } from './billing'
import { useAuth } from './auth'
import { canAtLeast, type Business, type Role } from './types'

interface BusinessState {
  business: Business
  role: Role
  /** Papel permite operar E a assinatura está em dia. O servidor valida de novo. */
  canOperate: boolean
  canAdmin: boolean
  billing: BillingState
  /** Módulos opcionais ligados para este negócio (só afetam a interface). */
  modules: { expenses: boolean; contacts: boolean }
  businesses: { business: Business; role: Role }[]
  select: (id: string) => void
}

const Ctx = createContext<BusinessState | null>(null)
const STORAGE_KEY = 'briques.business'

export function useMemberships() {
  const { session } = useAuth()
  const userId = session?.user.id
  return useQuery({
    queryKey: ['memberships', userId],
    queryFn: () => listMemberships(userId!),
    enabled: Boolean(userId),
  })
}

export function BusinessProvider({ memberships, children }: {
  memberships: { business_id: string; role: Role; businesses: Business }[]
  children: ReactNode
}) {
  const [selected, setSelected] = useState(() => localStorage.getItem(STORAGE_KEY))
  const select = useCallback((id: string) => {
    localStorage.setItem(STORAGE_KEY, id)
    setSelected(id)
  }, [])

  const current = memberships.find((m) => m.business_id === selected) ?? memberships[0]
  const sub = useQuery({
    queryKey: ['subscription', current.business_id],
    queryFn: () => getSubscription(current.business_id),
    refetchInterval: 10 * 60_000,
  })

  const { plan } = usePlan()
  const value = useMemo<BusinessState>(() => {
    const billing = billingState(sub.data, undefined, plan.grace_days)
    return {
      business: current.businesses,
      role: current.role,
      canOperate: canAtLeast(current.role, 'operator') && billing.hasAccess,
      canAdmin: canAtLeast(current.role, 'admin'),
      billing,
      modules: { expenses: current.businesses.module_expenses, contacts: current.businesses.module_contacts },
      businesses: memberships.map((m) => ({ business: m.businesses, role: m.role })),
      select,
    }
  }, [memberships, current, sub.data, select, plan.grace_days])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useBusiness(): BusinessState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useBusiness fora do BusinessProvider')
  return v
}
