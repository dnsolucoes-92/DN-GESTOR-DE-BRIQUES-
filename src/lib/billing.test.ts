import { describe, expect, it } from 'vitest'
import { billingState } from './billing'
import type { Subscription } from './types'

const now = new Date('2026-12-11T12:00:00Z')
const sub = (s: Partial<Subscription>): Subscription => ({
  business_id: 'b', status: 'trialing', trial_ends_at: '2026-12-20T12:00:00Z', paid_until: null,
  asaas_subscription_id: null, updated_at: now.toISOString(), ...s,
})

describe('billingState', () => {
  it('teste vigente', () => {
    expect(billingState(sub({}), now)).toEqual({ phase: 'trial', hasAccess: true, daysLeft: 9, subscribed: false })
  })
  it('teste acabou sem pagamento: bloqueado', () => {
    expect(billingState(sub({ trial_ends_at: '2026-12-10T12:00:00Z', status: 'past_due' }), now))
      .toMatchObject({ phase: 'locked', hasAccess: false })
  })
  it('pago: ativo com dias restantes', () => {
    expect(billingState(sub({ status: 'active', paid_until: '2027-01-10T12:00:00Z', asaas_subscription_id: 's' }), now))
      .toEqual({ phase: 'active', hasAccess: true, daysLeft: 30, subscribed: true })
  })
  it('carência de 3 dias após o vencimento', () => {
    expect(billingState(sub({ trial_ends_at: '2026-11-01T00:00:00Z', paid_until: '2026-12-09T12:00:00Z' }), now))
      .toMatchObject({ phase: 'grace', hasAccess: true, daysLeft: 1 })
    expect(billingState(sub({ trial_ends_at: '2026-11-01T00:00:00Z', paid_until: '2026-12-07T12:00:00Z' }), now))
      .toMatchObject({ phase: 'locked', hasAccess: false })
  })
  it('assinatura cancelada não conta como assinada', () => {
    expect(billingState(sub({ status: 'canceled', asaas_subscription_id: 's' }), now).subscribed).toBe(false)
  })
  it('sem linha: não bloqueia a interface', () => {
    expect(billingState(null, now).hasAccess).toBe(true)
  })
})
