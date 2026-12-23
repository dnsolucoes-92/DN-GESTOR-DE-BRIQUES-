/**
 * Lógica de cobrança (Asaas) compartilhada pelas Edge Functions.
 * Sem dependências de Deno: é testada com Vitest (supabase/functions/_shared/billing.test.ts).
 *
 * Referência da API: https://docs.asaas.com (assinaturas, clientes, webhooks).
 */

/** Plano vigente: lido de public.billing_config (fonte única), nunca fixo no código. */
export interface Plan { name: string; price: number }
export const PLAN_CYCLE = 'MONTHLY'

export class BillingError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

export const onlyDigits = (s: string) => s.replace(/\D/g, '')

/** Valida CPF (11 dígitos) ou CNPJ (14 dígitos) pelos dígitos verificadores. */
export function isValidCpfCnpj(input: string): boolean {
  const d = onlyDigits(input)
  if (/^(\d)\1+$/.test(d)) return false
  const calc = (base: string, weights: number[]) => {
    const sum = weights.reduce((acc, w, i) => acc + Number(base[i]) * w, 0)
    const r = sum % 11
    return r < 2 ? 0 : 11 - r
  }
  if (d.length === 11) {
    const w1 = [10, 9, 8, 7, 6, 5, 4, 3, 2]
    const w2 = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]
    // CPF usa (soma*10) % 11, equivalente a 11 - (soma % 11) com 10/11 → 0
    const dv = (base: string, w: number[]) => {
      const r = (w.reduce((a, x, i) => a + Number(base[i]) * x, 0) * 10) % 11
      return r === 10 ? 0 : r
    }
    return dv(d, w1) === Number(d[9]) && dv(d, w2) === Number(d[10])
  }
  if (d.length === 14) {
    const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    return calc(d, w1) === Number(d[12]) && calc(d, w2) === Number(d[13])
  }
  return false
}

/** Chaves de sandbox do Asaas contêm "_hmlg_"; as de produção, "_prod_". */
export function asaasBaseUrl(apiKey: string, override?: string | null): string {
  if (override) return override.replace(/\/$/, '')
  return apiKey.includes('_hmlg_') ? 'https://api-sandbox.asaas.com/v3' : 'https://api.asaas.com/v3'
}

/** Data (YYYY-MM-DD) no fuso de São Paulo. */
export function saoPauloDate(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

/** Primeira cobrança: no fim do período já coberto (teste ou pago), ou hoje se já acabou. */
export function firstDueDate(coveredUntil: Date, now: Date): string {
  return saoPauloDate(coveredUntil > now ? coveredUntil : now)
}

// ---------------------------------------------------------------------------
// Cliente HTTP do Asaas
// ---------------------------------------------------------------------------
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>

export interface AsaasPayment { id: string; invoiceUrl: string; status: string; dueDate: string }

export function createAsaasClient(fetchFn: FetchFn, baseUrl: string, apiKey: string) {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers: {
        access_token: apiKey,
        'Content-Type': 'application/json',
        'User-Agent': 'BomNegocio/1.0',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    let data: unknown = null
    try { data = text ? JSON.parse(text) : null } catch { /* resposta não-JSON */ }
    if (!res.ok) {
      const errors = (data as { errors?: { description?: string }[] } | null)?.errors
      const detail = errors?.map((e) => e.description).filter(Boolean).join(' ')
      // Erros de validação (4xx) são repassados; falhas do provedor viram 502.
      throw new BillingError(detail || `Falha ao comunicar com o Asaas (HTTP ${res.status}).`, res.status >= 500 ? 502 : 400)
    }
    return data as T
  }

  return {
    createCustomer: (input: { name: string; cpfCnpj: string; email?: string | null; externalReference: string }) =>
      call<{ id: string }>('POST', '/customers', input),
    createSubscription: (input: { customer: string; nextDueDate: string; externalReference: string; plan: Plan }) =>
      call<{ id: string }>('POST', '/subscriptions', {
        customer: input.customer,
        billingType: 'UNDEFINED', // o cliente escolhe Pix, boleto ou cartão na fatura
        value: input.plan.price,
        cycle: PLAN_CYCLE,
        nextDueDate: input.nextDueDate,
        description: input.plan.name,
        externalReference: input.externalReference,
      }),
    getSubscription: (id: string) => call<{ id: string; status: string; deleted?: boolean }>('GET', `/subscriptions/${id}`),
    deleteSubscription: (id: string) => call<{ deleted: boolean; id: string }>('DELETE', `/subscriptions/${id}`),
    listSubscriptionPayments: (id: string) =>
      call<{ data: AsaasPayment[] }>('GET', `/subscriptions/${id}/payments`).then((r) => r.data ?? []),
  }
}
export type AsaasClient = ReturnType<typeof createAsaasClient>

// ---------------------------------------------------------------------------
// Checkout: cria (ou reaproveita) a assinatura e devolve o link da fatura
// ---------------------------------------------------------------------------
export interface SubscriptionRow {
  status: 'trialing' | 'active' | 'past_due' | 'canceled'
  trial_ends_at: string
  paid_until: string | null
  asaas_customer_id: string | null
  asaas_subscription_id: string | null
}

export interface CheckoutDeps {
  asaas: AsaasClient
  now: Date
  /** Papel do usuário no negócio (null se não for membro). */
  getRole: (businessId: string, userId: string) => Promise<string | null>
  getBusinessName: (businessId: string) => Promise<string>
  getSubscription: (businessId: string) => Promise<SubscriptionRow | null>
  linkSubscription: (businessId: string, customerId: string, subscriptionId: string) => Promise<void>
  markCanceled: (businessId: string) => Promise<void>
  getPlan: () => Promise<Plan>
  /** Trava atômica no banco: false se outro checkout do mesmo negócio está em andamento. */
  claimCheckout: (businessId: string) => Promise<boolean>
  releaseCheckout: (businessId: string) => Promise<void>
}

export interface CheckoutInput { businessId: string; userId: string; userEmail: string | null; cpfCnpj?: string | null; name?: string | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function requireManager(deps: CheckoutDeps, businessId: string, userId: string) {
  if (!UUID.test(businessId)) throw new BillingError('Negócio inválido.')
  const role = await deps.getRole(businessId, userId)
  if (role !== 'owner' && role !== 'admin') {
    throw new BillingError('Somente o proprietário ou um administrador pode gerenciar a assinatura.', 403)
  }
}

export async function startCheckout(deps: CheckoutDeps, input: CheckoutInput): Promise<{ invoiceUrl: string | null; subscriptionId: string; dueDate: string | null }> {
  await requireManager(deps, input.businessId, input.userId)
  const sub = await deps.getSubscription(input.businessId)
  if (!sub) throw new BillingError('Assinatura do negócio não encontrada.', 404)

  // Reaproveita a assinatura existente se ainda estiver ativa no Asaas.
  if (sub.asaas_subscription_id && sub.status !== 'canceled') {
    const existing = await deps.asaas.getSubscription(sub.asaas_subscription_id)
    if (existing.status === 'ACTIVE' && !existing.deleted) {
      return { subscriptionId: existing.id, ...(await pendingInvoice(deps.asaas, existing.id)) }
    }
  }

  // Daqui em diante criamos recursos no Asaas: só um checkout por vez por negócio,
  // senão dois cliques simultâneos gerariam duas assinaturas (cobrança em dobro).
  if (!(await deps.claimCheckout(input.businessId))) {
    throw new BillingError('Já existe uma assinatura sendo criada para este negócio. Aguarde alguns segundos e tente de novo.', 409)
  }
  try {
    return await createNewSubscription(deps, input, sub)
  } catch (e) {
    await deps.releaseCheckout(input.businessId).catch(() => {})
    throw e
  }
}

async function createNewSubscription(deps: CheckoutDeps, input: CheckoutInput, sub: SubscriptionRow) {
  let customerId = sub.asaas_customer_id
  if (!customerId) {
    const doc = onlyDigits(input.cpfCnpj ?? '')
    if (!isValidCpfCnpj(doc)) throw new BillingError('Informe um CPF ou CNPJ válido para emitir a cobrança.')
    const name = (input.name ?? '').trim() || (await deps.getBusinessName(input.businessId))
    const customer = await deps.asaas.createCustomer({
      name: name.slice(0, 120), cpfCnpj: doc, email: input.userEmail, externalReference: input.businessId,
    })
    customerId = customer.id
  }

  const created = await deps.asaas.createSubscription({
    customer: customerId,
    nextDueDate: firstDueDate(new Date(Math.max(
      new Date(sub.trial_ends_at).getTime(),
      sub.paid_until ? new Date(sub.paid_until).getTime() : 0,
    )), deps.now),
    externalReference: input.businessId,
    plan: await deps.getPlan(),
  })
  await deps.linkSubscription(input.businessId, customerId, created.id)
  return { subscriptionId: created.id, ...(await pendingInvoice(deps.asaas, created.id)) }
}

/**
 * Cancela a assinatura no Asaas (não gera novas cobranças). O acesso continua até
 * o fim do período já pago, pois business_has_access olha datas, não o status.
 */
export async function cancelSubscription(deps: CheckoutDeps, input: Pick<CheckoutInput, 'businessId' | 'userId'>): Promise<{ canceled: true }> {
  await requireManager(deps, input.businessId, input.userId)
  const sub = await deps.getSubscription(input.businessId)
  if (!sub?.asaas_subscription_id || sub.status === 'canceled') {
    throw new BillingError('Não há assinatura ativa para cancelar.', 409)
  }
  await deps.asaas.deleteSubscription(sub.asaas_subscription_id)
  await deps.markCanceled(input.businessId)
  return { canceled: true }
}

async function pendingInvoice(asaas: AsaasClient, subscriptionId: string) {
  const payments = await asaas.listSubscriptionPayments(subscriptionId)
  const open = payments
    .filter((p) => p.status === 'PENDING' || p.status === 'OVERDUE')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]
  return { invoiceUrl: open?.invoiceUrl ?? null, dueDate: open?.dueDate ?? null }
}

// ---------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------
export interface ParsedEvent {
  eventId: string; event: string; subscriptionId: string | null; dueDate: string | null
  paymentId: string | null; value: number | null
}

export function parseWebhook(body: unknown): ParsedEvent {
  const b = body as {
    id?: unknown; event?: unknown
    payment?: { id?: unknown; subscription?: unknown; dueDate?: unknown; value?: unknown }
    subscription?: { id?: unknown }
  } | null
  if (!b || typeof b.id !== 'string' || typeof b.event !== 'string') throw new BillingError('Evento inválido.')
  const subscriptionId =
    typeof b.payment?.subscription === 'string' ? b.payment.subscription
      : typeof b.subscription?.id === 'string' ? b.subscription.id
        : null
  const dueDate = typeof b.payment?.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.payment.dueDate) ? b.payment.dueDate : null
  const paymentId = typeof b.payment?.id === 'string' && b.payment.id.length <= 100 ? b.payment.id : null
  const value = typeof b.payment?.value === 'number' && Number.isFinite(b.payment.value) && b.payment.value >= 0 ? b.payment.value : null
  return { eventId: b.id, event: b.event, subscriptionId, dueDate, paymentId, value }
}

/** Comparação em tempo constante do token do webhook. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
