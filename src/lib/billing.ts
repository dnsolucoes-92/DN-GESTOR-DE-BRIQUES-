import type { Subscription } from './types'

/** Preço exibido; a cobrança real é definida na Edge Function (PLAN.value). */
export const PLAN_PRICE_LABEL = 'R$ 49,90/mês'
export const TRIAL_DAYS = 14
/** Mesma carência de private.billing_grace() no banco. */
const GRACE_MS = 3 * 86_400_000
const DAY_MS = 86_400_000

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

export function billingState(sub: Subscription | null | undefined, now: Date = new Date()): BillingState {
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
