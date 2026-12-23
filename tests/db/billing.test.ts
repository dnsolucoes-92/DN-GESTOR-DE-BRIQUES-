import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS sem tipos
import { resetDatabase } from './reset.mjs'
import { asService, asUser, createPool, createUser, rpc, type Db } from './helpers'

let db: Db
let owner: string, operator: string, outsider: string
let biz: string

beforeAll(async () => {
  const url = await resetDatabase()
  db = createPool(url)
  owner = await createUser(db, 'dono@billing.com')
  operator = await createUser(db, 'operador@billing.com')
  outsider = await createUser(db, 'intruso@billing.com')
  biz = await rpc<string>(db, owner, 'create_business', { p_name: 'Loja Assinante', p_categories: ['Geral'] })
  await rpc(db, owner, 'add_business_member', { p_business_id: biz, p_email: 'operador@billing.com', p_role: 'operator' })
}, 60_000)

afterAll(async () => {
  await db?.end()
})

const DAY = 86_400_000
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString()
const isoDate = (offsetMs: number) => iso(offsetMs).slice(0, 10)

/** Ajuste direto (superusuário) para simular a passagem do tempo. */
async function setSub(fields: Record<string, unknown>, business = biz) {
  const keys = Object.keys(fields)
  await db.query(
    `update business_subscriptions set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where business_id = $1`,
    [business, ...keys.map((k) => fields[k])],
  )
}

async function sub(business = biz) {
  const [row] = await asUser<Record<string, unknown>>(db, owner,
    'select status, trial_ends_at, paid_until, asaas_subscription_id from business_subscriptions where business_id = $1', [business])
  return row
}

/** Novo negócio do mesmo dono, com teste vencido e ligado à assinatura `subId` no Asaas. */
async function newSubscribedBiz(name: string, subId: string) {
  const id = await rpc<string>(db, owner, 'create_business', { p_name: name })
  await setSub({ trial_ends_at: iso(-1000) }, id)
  await asService(db, "select public.billing_link_subscription($1, 'cus_x', $2)", [id, subId])
  return id
}
const canOperate = (business: string) => rpc(db, owner, 'inventory_item_create', {
  p_business_id: business, p_data: { name: 'Item', quantity: 1, unit_cost: '10.00' },
}).then(() => true, (e: Error) => { if (/não está ativa/.test(e.message)) return false; throw e })

const createItem = (user: string) => rpc(db, user, 'inventory_item_create', {
  p_business_id: biz, p_data: { name: 'Item', quantity: 1, unit_cost: '10.00' },
})

const applyEvent = (id: string, event: string, subscription: string | null, due: string | null,
  paymentId: string | null = null, value: string | null = null) =>
  asService<{ r: string }>(db, 'select public.billing_apply_event($1, $2, $3, $4, $5, $6) as r',
    [id, event, subscription, due, paymentId, value])
    .then((rows) => rows[0].r)

describe('Assinatura: teste grátis e modo leitura', () => {
  it('negócio novo nasce em teste de 14 dias e pode operar', async () => {
    const s = await sub()
    expect(s.status).toBe('trialing')
    const days = (new Date(s.trial_ends_at as string).getTime() - Date.now()) / DAY
    expect(days).toBeGreaterThan(13.9)
    expect(days).toBeLessThanOrEqual(14)
    await createItem(operator)
  })

  it('teste vencido: operações bloqueadas no servidor, leitura e gestão liberadas', async () => {
    await setSub({ trial_ends_at: iso(-1000) })
    await expect(createItem(operator)).rejects.toThrow(/assinatura deste negócio não está ativa/)
    await expect(rpc(db, owner, 'purchase_save', {
      p_business_id: biz, p_data: { items: [{ name: 'X', quantity: 1, unit_cost: '1' }] },
    })).rejects.toThrow(/não está ativa/)
    await expect(asUser(db, operator, 'insert into categories (business_id, name) values ($1, $2)', [biz, 'Nova']))
      .rejects.toThrow(/row-level security/)
    const items = await asUser(db, operator, 'select id from inventory_items where business_id = $1', [biz])
    expect(items.length).toBe(1)
    await rpc(db, owner, 'business_summary', { p_business_id: biz, p_from: '2000-01-01', p_to: '2100-01-01' })
    await asUser(db, owner, 'update businesses set module_contacts = true where id = $1', [biz])
    const [b] = await asUser<{ module_contacts: boolean }>(db, owner, 'select module_contacts from businesses where id = $1', [biz])
    expect(b.module_contacts).toBe(true)
  })

  it('usuário não altera a própria assinatura nem chama funções de cobrança', async () => {
    await expect(asUser(db, owner, "update business_subscriptions set paid_until = '2100-01-01' where business_id = $1", [biz]))
      .rejects.toThrow(/permission denied/)
    await expect(asUser(db, owner, 'insert into business_subscriptions (business_id) values ($1)', [biz]))
      .rejects.toThrow(/permission denied/)
    await expect(asUser(db, owner, "select public.billing_apply_event('e', 'PAYMENT_RECEIVED', 's', '2026-01-01')"))
      .rejects.toThrow(/permission denied/)
    await expect(asUser(db, owner, "select public.billing_link_subscription($1, 'c', 's')", [biz]))
      .rejects.toThrow(/permission denied/)
    await expect(asUser(db, owner, 'select * from billing_events')).rejects.toThrow(/permission denied/)
    await expect(asUser(db, null, 'select * from business_subscriptions')).rejects.toThrow(/permission denied/)
  })

  it('estranho não vê a assinatura de outro negócio', async () => {
    expect(await asUser(db, outsider, 'select business_id, status from business_subscriptions')).toEqual([])
    await expect(asUser(db, owner, 'select asaas_customer_id from business_subscriptions')).rejects.toThrow(/permission denied/)
  })
})

describe('Assinatura: eventos do Asaas', () => {
  it('pagamento confirmado libera o negócio por 1 mês a partir do vencimento', async () => {
    await asService(db, "select public.billing_link_subscription($1, 'cus_1', 'sub_1')", [biz])
    expect(await applyEvent('evt_1', 'PAYMENT_CONFIRMED', 'sub_1', isoDate(0))).toBe('ok')
    const s = await sub()
    expect(s.status).toBe('active')
    expect(s.asaas_subscription_id).toBe('sub_1')
    const days = (new Date(s.paid_until as string).getTime() - Date.now()) / DAY
    expect(days).toBeGreaterThan(27)
    await createItem(operator)
  })

  it('reenvio do mesmo evento é ignorado; RECEIVED após CONFIRMED não estende de novo', async () => {
    const before = (await sub()).paid_until
    expect(await applyEvent('evt_1', 'PAYMENT_CONFIRMED', 'sub_1', isoDate(0))).toBe('duplicate')
    expect(await applyEvent('evt_2', 'PAYMENT_RECEIVED', 'sub_1', isoDate(0))).toBe('ok')
    expect((await sub()).paid_until).toEqual(before)
  })

  it('paid_until = vencimento + 1 mês, à meia-noite de São Paulo (independe do fuso da sessão)', async () => {
    const b = await newSubscribedBiz('Fuso', 'sub_tz')
    await db.query("set timezone = 'Asia/Tokyo'")
    try {
      expect(await applyEvent('evt_tz', 'PAYMENT_RECEIVED', 'sub_tz', '2099-12-25', 'pay_tz')).toBe('ok')
    } finally {
      await db.query('reset timezone')
    }
    expect(new Date((await sub(b)).paid_until as string).toISOString()).toBe('2100-01-25T03:00:00.000Z')
  })

  it('assinatura desconhecida e evento irrelevante não alteram nada', async () => {
    expect(await applyEvent('evt_3', 'PAYMENT_RECEIVED', 'sub_outro', '2026-01-01')).toBe('unknown_subscription')
    expect(await applyEvent('evt_4', 'PAYMENT_CREATED', 'sub_1', '2026-01-01')).toBe('ignored')
    expect(await applyEvent('evt_4b', 'PAYMENT_RECEIVED', 'sub_1', null)).toBe('invalid')
    expect((await sub()).status).toBe('active')
  })

  it('estorno da cobrança revoga o período que ela pagou e bloqueia novamente', async () => {
    const b = await newSubscribedBiz('Estorno', 'sub_r')
    expect(await applyEvent('evt_r1', 'PAYMENT_CONFIRMED', 'sub_r', isoDate(0), 'pay_r1', '49.90')).toBe('ok')
    expect(await canOperate(b)).toBe(true)
    expect(await applyEvent('evt_r2', 'PAYMENT_REFUNDED', 'sub_r', isoDate(0), 'pay_r1', '49.90')).toBe('ok')
    expect((await sub(b)).status).toBe('past_due')
    expect((await sub(b)).paid_until).toBeNull()
    expect(await canOperate(b)).toBe(false)
  })

  it('estorno de um mês ANTIGO não invalida o mês posterior já pago', async () => {
    const b = await newSubscribedBiz('Dois meses', 'sub_2m')
    await applyEvent('evt_m1', 'PAYMENT_RECEIVED', 'sub_2m', isoDate(-31 * DAY), 'pay_jan', '49.90')
    await applyEvent('evt_m2', 'PAYMENT_RECEIVED', 'sub_2m', isoDate(0), 'pay_feb', '49.90')
    const before = (await sub(b)).paid_until
    expect(await applyEvent('evt_m3', 'PAYMENT_REFUNDED', 'sub_2m', isoDate(-31 * DAY), 'pay_jan')).toBe('ok')
    const s = await sub(b)
    expect(s.paid_until).toEqual(before)
    expect(s.status).toBe('active')
    expect(await canOperate(b)).toBe(true)
  })

  it('fora de ordem: "recebido" que chega depois do estorno não reativa a cobrança', async () => {
    const b = await newSubscribedBiz('Fora de ordem', 'sub_ooo')
    expect(await applyEvent('evt_o1', 'PAYMENT_REFUNDED', 'sub_ooo', isoDate(0), 'pay_o')).toBe('ok')
    expect(await applyEvent('evt_o2', 'PAYMENT_RECEIVED', 'sub_ooo', isoDate(0), 'pay_o', '49.90')).toBe('ignored')
    expect((await sub(b)).paid_until).toBeNull()
    expect(await canOperate(b)).toBe(false)
  })

  it('valor abaixo do preço do plano não libera acesso', async () => {
    const b = await newSubscribedBiz('Valor baixo', 'sub_low')
    expect(await applyEvent('evt_l1', 'PAYMENT_RECEIVED', 'sub_low', isoDate(0), 'pay_low', '1.00')).toBe('underpaid')
    expect((await sub(b)).paid_until).toBeNull()
    expect(await canOperate(b)).toBe(false)
  })

  it('atraso marca past_due; cancelamento mantém acesso até o fim do período pago', async () => {
    const b = await newSubscribedBiz('Atrasado', 'sub_late')
    expect(await applyEvent('evt_6', 'PAYMENT_OVERDUE', 'sub_late', '2026-01-01', 'pay_late')).toBe('ok')
    expect((await sub(b)).status).toBe('past_due')
    expect(await applyEvent('evt_7', 'SUBSCRIPTION_DELETED', 'sub_1', null)).toBe('ok')
    expect((await sub()).status).toBe('canceled')
    expect(await canOperate(biz)).toBe(true) // período pago (sub_1) ainda vigente
  })

  it('tolerância de 3 dias após o vencimento', async () => {
    await setSub({ paid_until: iso(-2 * DAY), status: 'active' })
    await createItem(operator)
    await setSub({ paid_until: iso(-4 * DAY) })
    await expect(createItem(operator)).rejects.toThrow(/não está ativa/)
  })
})

describe('Assinatura: trava de checkout e plano', () => {
  it('dois checkouts simultâneos: só o primeiro obtém a trava; vincular libera', async () => {
    const b = await rpc<string>(db, owner, 'create_business', { p_name: 'Checkout' })
    const claim = () => asService<{ r: boolean }>(db, 'select public.billing_claim_checkout($1) as r', [b]).then((r) => r[0].r)
    const results = await Promise.all([claim(), claim()])
    expect(results.filter(Boolean).length).toBe(1)
    await asService(db, "select public.billing_link_subscription($1, 'c', 'sub_ck')", [b])
    expect(await claim()).toBe(true)
    await asService(db, 'select public.billing_release_checkout($1)', [b])
    await expect(asUser(db, owner, 'select public.billing_claim_checkout($1)', [b])).rejects.toThrow(/permission denied/)
  })

  it('parâmetros do plano vêm do servidor e são legíveis sem login; ninguém os altera pela API', async () => {
    const [{ p }] = await asUser<{ p: Record<string, unknown> }>(db, null, 'select public.plan_info() as p')
    expect(Number(p.price)).toBe(49.9)
    expect(p.trial_days).toBe(14)
    await expect(asUser(db, owner, 'update billing_config set plan_price = 1')).rejects.toThrow(/permission denied/)
    await expect(asUser(db, owner, 'select * from billing_payments')).rejects.toThrow(/permission denied/)
  })
})
