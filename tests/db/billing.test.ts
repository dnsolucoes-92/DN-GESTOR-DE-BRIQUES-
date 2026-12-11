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
async function setSub(fields: Record<string, unknown>) {
  const keys = Object.keys(fields)
  await db.query(
    `update business_subscriptions set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where business_id = $1`,
    [biz, ...keys.map((k) => fields[k])],
  )
}

async function sub() {
  const [row] = await asUser<Record<string, unknown>>(db, owner,
    'select status, trial_ends_at, paid_until, asaas_subscription_id from business_subscriptions where business_id = $1', [biz])
  return row
}

const createItem = (user: string) => rpc(db, user, 'inventory_item_create', {
  p_business_id: biz, p_data: { name: 'Item', quantity: 1, unit_cost: '10.00' },
})

const applyEvent = (id: string, event: string, subscription: string | null, due: string | null) =>
  asService<{ r: string }>(db, 'select public.billing_apply_event($1, $2, $3, $4) as r', [id, event, subscription, due])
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
    const saved = (await sub()).paid_until
    await setSub({ paid_until: null })
    await db.query("set timezone = 'Asia/Tokyo'")
    try {
      expect(await applyEvent('evt_tz', 'PAYMENT_RECEIVED', 'sub_1', '2099-12-25')).toBe('ok')
    } finally {
      await db.query('reset timezone')
    }
    expect(new Date((await sub()).paid_until as string).toISOString()).toBe('2100-01-25T03:00:00.000Z')
    await setSub({ paid_until: saved })
  })

  it('assinatura desconhecida e evento irrelevante não alteram nada', async () => {
    expect(await applyEvent('evt_3', 'PAYMENT_RECEIVED', 'sub_outro', '2026-01-01')).toBe('unknown_subscription')
    expect(await applyEvent('evt_4', 'PAYMENT_CREATED', 'sub_1', '2026-01-01')).toBe('ignored')
    expect(await applyEvent('evt_4b', 'PAYMENT_RECEIVED', 'sub_1', null)).toBe('invalid')
    expect((await sub()).status).toBe('active')
  })

  it('estorno revoga o período pago e bloqueia novamente', async () => {
    await setSub({ paid_until: iso(20 * DAY) })
    expect(await applyEvent('evt_5', 'PAYMENT_REFUNDED', 'sub_1', isoDate(-10 * DAY))).toBe('ok')
    expect((await sub()).status).toBe('past_due')
    await expect(createItem(operator)).rejects.toThrow(/não está ativa/)
  })

  it('tolerância de 3 dias após o vencimento', async () => {
    await setSub({ paid_until: iso(-2 * DAY), status: 'active' })
    await createItem(operator)
    await setSub({ paid_until: iso(-4 * DAY) })
    await expect(createItem(operator)).rejects.toThrow(/não está ativa/)
  })

  it('atraso marca past_due; cancelamento mantém acesso até o fim do período pago', async () => {
    expect(await applyEvent('evt_6', 'PAYMENT_OVERDUE', 'sub_1', '2026-01-01')).toBe('ok')
    expect((await sub()).status).toBe('past_due')
    await setSub({ paid_until: iso(5 * DAY) })
    expect(await applyEvent('evt_7', 'SUBSCRIPTION_DELETED', 'sub_1', null)).toBe('ok')
    expect((await sub()).status).toBe('canceled')
    await createItem(operator)
  })
})
