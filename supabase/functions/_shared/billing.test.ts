import { describe, expect, it, vi } from 'vitest'
import {
  asaasBaseUrl, BillingError, createAsaasClient, firstDueDate, isValidCpfCnpj, parseWebhook,
  cancelSubscription, safeEqual, startCheckout, type CheckoutDeps, type SubscriptionRow,
} from './billing.ts'

const BIZ = '11111111-1111-4111-8111-111111111111'

describe('isValidCpfCnpj', () => {
  it('aceita CPF e CNPJ válidos, com ou sem máscara', () => {
    expect(isValidCpfCnpj('529.982.247-25')).toBe(true)
    expect(isValidCpfCnpj('52998224725')).toBe(true)
    expect(isValidCpfCnpj('11.222.333/0001-81')).toBe(true)
  })
  it('rejeita dígito errado, repetidos e tamanhos inválidos', () => {
    expect(isValidCpfCnpj('529.982.247-24')).toBe(false)
    expect(isValidCpfCnpj('111.111.111-11')).toBe(false)
    expect(isValidCpfCnpj('11.222.333/0001-80')).toBe(false)
    expect(isValidCpfCnpj('123')).toBe(false)
    expect(isValidCpfCnpj('')).toBe(false)
  })
})

describe('asaasBaseUrl', () => {
  it('escolhe sandbox pela chave e respeita override', () => {
    expect(asaasBaseUrl('$aact_hmlg_abc')).toBe('https://api-sandbox.asaas.com/v3')
    expect(asaasBaseUrl('$aact_prod_abc')).toBe('https://api.asaas.com/v3')
    expect(asaasBaseUrl('$aact_prod_abc', 'https://x.test/v3/')).toBe('https://x.test/v3')
  })
})

describe('firstDueDate', () => {
  const now = new Date('2026-12-11T15:00:00Z')
  it('usa o fim do teste quando ainda vigente', () => {
    expect(firstDueDate(new Date('2026-12-25T15:00:00Z'), now)).toBe('2026-12-25')
  })
  it('usa hoje (fuso de São Paulo) quando o teste acabou', () => {
    expect(firstDueDate(new Date('2026-12-01T00:00:00Z'), now)).toBe('2026-12-11')
    // 01:00 UTC ainda é o dia anterior em São Paulo
    expect(firstDueDate(new Date('2026-01-01T00:00:00Z'), new Date('2026-12-12T01:00:00Z'))).toBe('2026-12-11')
  })
})

const PLAN = { name: 'BOM NEGÓCIO — assinatura mensal', price: 49.9 }

describe('parseWebhook', () => {
  it('extrai evento de pagamento', () => {
    expect(parseWebhook({ id: 'evt_1', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1', subscription: 'sub_1', dueDate: '2026-12-25' } }))
      .toEqual({ eventId: 'evt_1', event: 'PAYMENT_RECEIVED', subscriptionId: 'sub_1', dueDate: '2026-12-25', paymentId: 'pay_1', value: null })
  })
  it('extrai evento de assinatura', () => {
    expect(parseWebhook({ id: 'evt_2', event: 'SUBSCRIPTION_DELETED', subscription: { id: 'sub_9' } }))
      .toEqual({ eventId: 'evt_2', event: 'SUBSCRIPTION_DELETED', subscriptionId: 'sub_9', dueDate: null, paymentId: null, value: null })
  })
  it('extrai id e valor da cobrança; ignora valor inválido', () => {
    expect(parseWebhook({ id: 'e', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_9', subscription: 's', dueDate: '2026-12-25', value: 49.9 } }))
      .toMatchObject({ paymentId: 'pay_9', value: 49.9 })
    expect(parseWebhook({ id: 'e', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_9', value: '49.9' } }).value).toBeNull()
  })
  it('rejeita corpo inválido', () => {
    expect(() => parseWebhook(null)).toThrow(BillingError)
    expect(() => parseWebhook({ event: 'X' })).toThrow(BillingError)
  })
})

describe('safeEqual', () => {
  it('compara tokens', () => {
    expect(safeEqual('abc', 'abc')).toBe(true)
    expect(safeEqual('abc', 'abd')).toBe(false)
    expect(safeEqual('abc', 'abcd')).toBe(false)
  })
})

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('createAsaasClient', () => {
  it('envia access_token e o corpo da assinatura', async () => {
    const fetchFn = vi.fn(async () => json(200, { id: 'sub_1' }))
    const c = createAsaasClient(fetchFn, 'https://x.test/v3', 'KEY')
    await c.createSubscription({ customer: 'cus_1', nextDueDate: '2026-12-25', externalReference: BIZ, plan: PLAN })
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://x.test/v3/subscriptions')
    expect((init.headers as Record<string, string>).access_token).toBe('KEY')
    expect(JSON.parse(init.body as string)).toMatchObject({
      customer: 'cus_1', billingType: 'UNDEFINED', value: 49.9, cycle: 'MONTHLY', nextDueDate: '2026-12-25', externalReference: BIZ,
      description: 'BOM NEGÓCIO — assinatura mensal',
    })
  })
  it('converte erros do Asaas em BillingError', async () => {
    const c400 = createAsaasClient(async () => json(400, { errors: [{ description: 'CPF inválido' }] }), 'u', 'k')
    await expect(c400.createCustomer({ name: 'a', cpfCnpj: '1', externalReference: BIZ })).rejects.toMatchObject({ message: 'CPF inválido', status: 400 })
    const c500 = createAsaasClient(async () => new Response('boom', { status: 503 }), 'u', 'k')
    await expect(c500.getSubscription('s')).rejects.toMatchObject({ status: 502 })
  })
})

describe('startCheckout', () => {
  function setup(sub: Partial<SubscriptionRow> | null, role: string | null = 'owner') {
    const asaas = {
      createCustomer: vi.fn(async () => ({ id: 'cus_new' })),
      createSubscription: vi.fn(async () => ({ id: 'sub_new' })),
      getSubscription: vi.fn(async (id: string) => ({ id, status: 'ACTIVE' })),
      deleteSubscription: vi.fn(async (id: string) => ({ id, deleted: true })),
      listSubscriptionPayments: vi.fn(async () => [
        { id: 'p2', invoiceUrl: 'https://pay/2', status: 'PENDING', dueDate: '2027-01-25' },
        { id: 'p1', invoiceUrl: 'https://pay/1', status: 'PENDING', dueDate: '2026-12-25' },
        { id: 'p0', invoiceUrl: 'https://pay/0', status: 'RECEIVED', dueDate: '2026-11-25' },
      ]),
    }
    const linkSubscription = vi.fn(async () => {})
    const markCanceled = vi.fn(async () => {})
    const releaseCheckout = vi.fn(async () => {})
    let locked = false
    const deps: CheckoutDeps = {
      asaas: asaas as unknown as CheckoutDeps['asaas'],
      now: new Date('2026-12-11T15:00:00Z'),
      getRole: async () => role,
      getBusinessName: async () => 'Brechó da Ana',
      getSubscription: async () => sub === null ? null : ({
        status: 'trialing', trial_ends_at: '2026-12-25T15:00:00Z', paid_until: null, asaas_customer_id: null, asaas_subscription_id: null, ...sub,
      }),
      linkSubscription,
      markCanceled,
      getPlan: async () => PLAN,
      claimCheckout: async () => { if (locked) return false; locked = true; return true },
      releaseCheckout,
    }
    return { deps, asaas, linkSubscription, markCanceled, releaseCheckout }
  }
  const input = { businessId: BIZ, userId: 'u1', userEmail: 'a@b.c', cpfCnpj: '529.982.247-25' }

  it('cria cliente e assinatura com vencimento no fim do teste', async () => {
    const { deps, asaas, linkSubscription } = setup({})
    const r = await startCheckout(deps, input)
    expect(asaas.createCustomer).toHaveBeenCalledWith({ name: 'Brechó da Ana', cpfCnpj: '52998224725', email: 'a@b.c', externalReference: BIZ })
    expect(asaas.createSubscription).toHaveBeenCalledWith({ customer: 'cus_new', nextDueDate: '2026-12-25', externalReference: BIZ, plan: PLAN })
    expect(linkSubscription).toHaveBeenCalledWith(BIZ, 'cus_new', 'sub_new')
    expect(r).toEqual({ subscriptionId: 'sub_new', invoiceUrl: 'https://pay/1', dueDate: '2026-12-25' })
  })

  it('bloqueia quem não é owner/admin', async () => {
    for (const role of ['operator', 'viewer', null]) {
      const { deps, asaas } = setup({}, role)
      await expect(startCheckout(deps, input)).rejects.toMatchObject({ status: 403 })
      expect(asaas.createCustomer).not.toHaveBeenCalled()
    }
  })

  it('exige CPF/CNPJ válido para criar o cliente', async () => {
    const { deps, asaas } = setup({})
    await expect(startCheckout(deps, { ...input, cpfCnpj: '123' })).rejects.toThrow(/CPF ou CNPJ/)
    expect(asaas.createCustomer).not.toHaveBeenCalled()
  })

  it('rejeita business_id malformado', async () => {
    const { deps } = setup({})
    await expect(startCheckout(deps, { ...input, businessId: 'x' })).rejects.toThrow(/inválido/)
  })

  it('reaproveita assinatura ativa sem criar outra', async () => {
    const { deps, asaas, linkSubscription } = setup({ asaas_customer_id: 'cus_1', asaas_subscription_id: 'sub_1', status: 'active' })
    const r = await startCheckout(deps, { ...input, cpfCnpj: null })
    expect(asaas.createSubscription).not.toHaveBeenCalled()
    expect(linkSubscription).not.toHaveBeenCalled()
    expect(r.subscriptionId).toBe('sub_1')
  })

  it('assinatura cancelada: reaproveita o cliente e cria nova assinatura vencendo hoje', async () => {
    const { deps, asaas } = setup({ asaas_customer_id: 'cus_1', asaas_subscription_id: 'sub_old', status: 'canceled', trial_ends_at: '2026-11-01T00:00:00Z' })
    await startCheckout(deps, { ...input, cpfCnpj: null })
    expect(asaas.createCustomer).not.toHaveBeenCalled()
    expect(asaas.createSubscription).toHaveBeenCalledWith({ customer: 'cus_1', nextDueDate: '2026-12-11', externalReference: BIZ, plan: PLAN })
  })

  it('reassinar com período pago vigente: 1ª cobrança vence no fim do período pago', async () => {
    const { deps, asaas } = setup({ asaas_customer_id: 'cus_1', asaas_subscription_id: 'sub_old', status: 'canceled', trial_ends_at: '2026-11-01T00:00:00Z', paid_until: '2027-01-05T03:00:00Z' })
    await startCheckout(deps, { ...input, cpfCnpj: null })
    expect(asaas.createSubscription).toHaveBeenCalledWith({ customer: 'cus_1', nextDueDate: '2027-01-05', externalReference: BIZ, plan: PLAN })
  })

  it('checkout simultâneo do mesmo negócio: o segundo é recusado (409) sem criar outra assinatura', async () => {
    const { deps, asaas } = setup({})
    const slow = asaas.createSubscription
    slow.mockImplementationOnce(async () => { await new Promise((r) => setTimeout(r, 20)); return { id: 'sub_new' } })
    const results = await Promise.allSettled([startCheckout(deps, input), startCheckout(deps, input)])
    expect(results.filter((r) => r.status === 'fulfilled').length).toBe(1)
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
    expect(asaas.createSubscription).toHaveBeenCalledTimes(1)
  })

  it('falha no Asaas libera a trava para nova tentativa', async () => {
    const { deps, asaas, releaseCheckout } = setup({})
    asaas.createSubscription.mockRejectedValueOnce(new BillingError('falhou', 502))
    await expect(startCheckout(deps, input)).rejects.toMatchObject({ status: 502 })
    expect(releaseCheckout).toHaveBeenCalledWith(BIZ)
  })

  it('cancela assinatura ativa e marca como cancelada', async () => {
    const { deps, asaas, markCanceled } = setup({ asaas_customer_id: 'cus_1', asaas_subscription_id: 'sub_1', status: 'active' })
    await expect(cancelSubscription(deps, { businessId: BIZ, userId: 'u1' })).resolves.toEqual({ canceled: true })
    expect(asaas.deleteSubscription).toHaveBeenCalledWith('sub_1')
    expect(markCanceled).toHaveBeenCalledWith(BIZ)
  })

  it('cancelar sem assinatura ou sem permissão falha sem chamar o Asaas', async () => {
    const none = setup({})
    await expect(cancelSubscription(none.deps, { businessId: BIZ, userId: 'u1' })).rejects.toMatchObject({ status: 409 })
    const op = setup({ asaas_subscription_id: 'sub_1', status: 'active' }, 'operator')
    await expect(cancelSubscription(op.deps, { businessId: BIZ, userId: 'u1' })).rejects.toMatchObject({ status: 403 })
    expect(op.asaas.deleteSubscription).not.toHaveBeenCalled()
  })
})
