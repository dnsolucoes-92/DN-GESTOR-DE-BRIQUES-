import { useQuery } from '@tanstack/react-query'
import { getPlanInfo } from './api'
import { formatCents } from './money'
import type { PlanInfo, Subscription } from './types'

/**
 * Plano vigente: a fonte é public.billing_config (lido por plan_info()). Estes
 * valores só aparecem enquanto a consulta não volta (ou se falhar), para a tela
 * nunca ficar vazia; cobrança e acesso são sempre decididos no servidor.
 */
export const FALLBACK_PLAN: PlanInfo = { name: 'BOM NEGÓCIO — assinatura mensal', price: 49.9, trial_days: 14, grace_days: 3 }
export const TRIAL_DAYS = FALLBACK_PLAN.trial_days
const DAY_MS = 86_400_000

export function planPriceLabel(p: PlanInfo): string {
  return `${formatCents(Math.round(p.price * 100))}/mês`
}

export function usePlan() {
  const q = useQuery({ queryKey: ['plan'], queryFn: getPlanInfo, staleTime: 3_600_000, retry: 1 })
  const plan = q.data ?? FALLBACK_PLAN
  return { plan, PLAN_PRICE_LABEL: planPriceLabel(plan), TRIAL_DAYS: plan.trial_days }
}

export type BillingPhase = 'trial' | 'active' | 'grace' | 'locked'

export interface BillingState {
  phase: BillingPhase
  /** Pode registrar operações (espelha private.business_has_access; o servidor é quem decide). */
  hasAccess: boolean
  /** Dias até o fim do teste/período pago (fase trial/active) ou até o bloqueio (grace). */
  daysLeft: number
  /** Já existe assinatura criada no Asaas. */
  subscribed: boolean
}

export function billingState(sub: Subscription | null | undefined, now: Date = new Date(), graceDays = FALLBACK_PLAN.grace_days): BillingState {
  const GRACE_MS = graceDays * DAY_MS
  // Sem linha de assinatura (não deveria ocorrer): não bloqueia a interface; o servidor decide.
  if (!sub) return { phase: 'trial', hasAccess: true, daysLeft: TRIAL_DAYS, subscribed: false }
  const t = now.getTime()
  const trialEnd = new Date(sub.trial_ends_at).getTime()
  const paidUntil = sub.paid_until ? new Date(sub.paid_until).getTime() : null
  const subscribed = Boolean(sub.asaas_subscription_id) && sub.status !== 'canceled'
  const days = (ms: number) => Math.max(0, Math.ceil(ms / DAY_MS))

  if (paidUntil !== null && paidUntil > t) return { phase: 'active', hasAccess: true, daysLeft: days(paidUntil - t), subscribed }
  if (trialEnd > t) return { phase: 'trial', hasAccess: true, daysLeft: days(trialEnd - t), subscribed }
  if (paidUntil !== null && paidUntil + GRACE_MS > t) return { phase: 'grace', hasAccess: true, daysLeft: days(paidUntil + GRACE_MS - t), subscribed }
  return { phase: 'locked', hasAccess: false, daysLeft: 0, subscribed }
}
