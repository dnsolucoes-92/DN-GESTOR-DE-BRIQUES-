import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
// @ts-expect-error módulo JS sem tipos
import { resetDatabase } from './reset.mjs'
import { asUser, createPool, createUser, num, rpc, type Db } from './helpers'

let db: Db
let owner: string, operator: string, viewer: string, admin: string, outsider: string
let biz: string, otherBiz: string

const SUMMARY_FROM = '2000-01-01'
const SUMMARY_TO = '2100-01-01'

async function stockOf(lotId: string) {
  const [row] = await asUser<{ quantity_on_hand: number }>(db, owner,
    'select quantity_on_hand from inventory_items where id = $1', [lotId])
  return row.quantity_on_hand
}

async function saleRow(id: string) {
  const [row] = await asUser<Record<string, unknown>>(db, owner, 'select * from v_sales where id = $1', [id])
  return row
}

async function purchaseRow(id: string) {
  const [row] = await asUser<Record<string, unknown>>(db, owner, 'select * from v_purchases where id = $1', [id])
  return row
}

async function lotOfPurchase(purchaseId: string, name: string) {
  const [row] = await asUser<{ id: string }>(db, owner,
    `select i.id from inventory_items i join purchase_items pi on pi.id = i.purchase_item_id
      where pi.purchase_id = $1 and pi.name = $2`, [purchaseId, name])
  return row.id
}

beforeAll(async () => {
  const url = await resetDatabase()
  db = createPool(url)
  owner = await createUser(db, 'dono@exemplo.com')
  admin = await createUser(db, 'admin@exemplo.com')
  operator = await createUser(db, 'operador@exemplo.com')
  viewer = await createUser(db, 'leitor@exemplo.com')
  outsider = await createUser(db, 'intruso@exemplo.com')
}, 60_000)

afterAll(async () => {
  await db?.end()
})

describe('1. Negócio e membros', () => {
  it('cria negócio e o criador vira proprietário', async () => {
    biz = await rpc<string>(db, owner, 'create_business', { p_name: 'Briques do Zé' })
    const members = await rpc<unknown>(db, owner, 'list_business_members', { p_business_id: biz })
    expect(members).toBeTruthy()
    const rows = await asUser<{ role: string }>(db, owner,
      'select role from business_members where business_id = $1', [biz])
    expect(rows).toEqual([{ role: 'owner' }])
  })

  it('anon não executa RPCs nem lê tabelas', async () => {
    await expect(rpc(db, null, 'create_business', { p_name: 'X' })).rejects.toThrow(/permission denied/)
    await expect(asUser(db, null, 'select * from businesses')).rejects.toThrow(/permission denied/)
  })

  it('adiciona membros respeitando a titularidade', async () => {
    await rpc(db, owner, 'add_business_member', { p_business_id: biz, p_email: 'ADMIN@exemplo.com', p_role: 'admin' })
    // admin não pode conceder admin/owner
    await expect(rpc(db, admin, 'add_business_member', { p_business_id: biz, p_email: 'operador@exemplo.com', p_role: 'admin' }))
      .rejects.toThrow(/Somente o proprietário/)
    await rpc(db, admin, 'add_business_member', { p_business_id: biz, p_email: 'operador@exemplo.com', p_role: 'operator' })
    await rpc(db, admin, 'add_business_member', { p_business_id: biz, p_email: 'leitor@exemplo.com', p_role: 'viewer' })
    await expect(rpc(db, owner, 'add_business_member', { p_business_id: biz, p_email: 'naoexiste@x.com', p_role: 'viewer' }))
      .rejects.toThrow(/Nenhuma conta/)
    await expect(rpc(db, owner, 'add_business_member', { p_business_id: biz, p_email: 'leitor@exemplo.com', p_role: 'viewer' }))
      .rejects.toThrow(/já faz parte/)
  })

  it('admin não se autopromove nem mexe em proprietário', async () => {
    await expect(rpc(db, admin, 'update_business_member_role', { p_business_id: biz, p_user_id: admin, p_role: 'owner' }))
      .rejects.toThrow(/próprio papel/)
    await expect(rpc(db, admin, 'update_business_member_role', { p_business_id: biz, p_user_id: owner, p_role: 'viewer' }))
      .rejects.toThrow(/Somente o proprietário/)
    await expect(rpc(db, admin, 'remove_business_member', { p_business_id: biz, p_user_id: owner }))
      .rejects.toThrow(/Somente o proprietário/)
    await expect(rpc(db, operator, 'update_business_member_role', { p_business_id: biz, p_user_id: viewer, p_role: 'operator' }))
      .rejects.toThrow(/permissão/)
  })

  it('não permite remover ou rebaixar o último proprietário', async () => {
    await expect(rpc(db, owner, 'update_business_member_role', { p_business_id: biz, p_user_id: owner, p_role: 'admin' }))
      .rejects.toThrow(/pelo menos um proprietário/)
    await expect(rpc(db, owner, 'remove_business_member', { p_business_id: biz, p_user_id: owner }))
      .rejects.toThrow(/pelo menos um proprietário/)
  })

  it('membro não altera business_members diretamente', async () => {
    await expect(asUser(db, admin, "update business_members set role = 'owner' where user_id = $1", [admin]))
      .rejects.toThrow(/permission denied/)
    await expect(asUser(db, admin, 'insert into business_members values ($1, $2, $3)', [biz, outsider, 'owner']))
      .rejects.toThrow(/permission denied/)
  })
})

describe('2–4. Mercadorias e compras', () => {
  let purchaseId: string
  let lotA: string

  it('cadastra mercadoria avulsa só com nome e quantidade (custo opcional)', async () => {
    const id = await rpc<string>(db, operator, 'inventory_item_create', { p_business_id: biz, p_data: { name: 'Cadeira antiga', quantity: 2 } })
    const [lot] = await asUser<Record<string, unknown>>(db, owner, 'select * from inventory_items where id = $1', [id])
    expect(lot.quantity_on_hand).toBe(2)
    expect(lot.unit_cost).toBeNull()
    const moves = await asUser(db, owner, 'select movement_type, quantity from stock_movements where inventory_item_id = $1', [id])
    expect(moves).toEqual([{ movement_type: 'manual_in', quantity: 2 }])
  })

  it('viewer não registra operações', async () => {
    await expect(rpc(db, viewer, 'inventory_item_create', { p_business_id: biz, p_data: { name: 'X', quantity: 1 } }))
      .rejects.toThrow(/permissão/)
  })

  it('registra compra com vários itens, confirma e gera lotes com custo histórico', async () => {
    purchaseId = await rpc<string>(db, operator, 'purchase_save', {
      p_business_id: biz,
      p_data: {
        purchase_date: '2026-11-10',
        items: [
          { name: 'Bicicleta', quantity: 1, unit_cost: '300.00', listed_price: '550' },
          { name: 'Bicicleta aro 29', quantity: 1, unit_cost: '450' },
          { name: 'Camiseta', quantity: 10, unit_cost: '5' },
        ],
      },
    })
    const p = await purchaseRow(purchaseId)
    expect(p.status).toBe('confirmed')
    expect(num(p.total)).toBe(800)
    expect(num(p.paid)).toBe(0)
    expect(num(p.balance)).toBe(800)
    lotA = await lotOfPurchase(purchaseId, 'Bicicleta')
    const [lot] = await asUser<Record<string, unknown>>(db, owner, 'select * from inventory_items where id = $1', [lotA])
    expect(num(lot.unit_cost)).toBe(300)
    expect(lot.acquired_on).toBeInstanceOf(Date)
    const moves = await asUser(db, owner,
      `select m.movement_type, m.quantity from stock_movements m
        join purchase_items pi on pi.id = m.purchase_item_id where pi.purchase_id = $1 order by m.quantity`, [purchaseId])
    expect(moves).toEqual([
      { movement_type: 'purchase_in', quantity: 1 },
      { movement_type: 'purchase_in', quantity: 1 },
      { movement_type: 'purchase_in', quantity: 10 },
    ])
  })

  it('valida entradas da compra', async () => {
    await expect(rpc(db, operator, 'purchase_save', { p_business_id: biz, p_data: { items: [] } })).rejects.toThrow(/pelo menos um item/)
    await expect(rpc(db, operator, 'purchase_save', { p_business_id: biz, p_data: { items: [{ name: 'X', quantity: 0, unit_cost: 1 }] } }))
      .rejects.toThrow(/maior que zero/)
    await expect(rpc(db, operator, 'purchase_save', { p_business_id: biz, p_data: { items: [{ name: 'X', quantity: 1 }] } }))
      .rejects.toThrow(/pago por unidade/)
    await expect(rpc(db, operator, 'purchase_save', { p_business_id: biz, p_data: { items: [{ name: 'X', quantity: 1, unit_cost: '1.234' }] } }))
      .rejects.toThrow(/2 casas decimais/)
    await expect(rpc(db, operator, 'purchase_save', { p_business_id: biz, p_data: { items: [{ name: 'X', quantity: 1, unit_cost: 'abc' }] } }))
      .rejects.toThrow(/pago por unidade/)
  })

  it('5. pagamento parcial da compra e bloqueio de pagamento acima do saldo', async () => {
    await rpc(db, operator, 'payment_register', { p_purchase_id: purchaseId, p_payment: { amount: '500', method: 'pix' } })
    const p = await purchaseRow(purchaseId)
    expect(num(p.paid)).toBe(500)
    expect(num(p.balance)).toBe(300)
    await expect(rpc(db, operator, 'payment_register', { p_purchase_id: purchaseId, p_payment: { amount: '300.01' } }))
      .rejects.toThrow(/maior que o saldo pendente/)
  })

  it('custo do lote não pode ser sobrescrito; quantidade não pode ser alterada diretamente', async () => {
    await expect(asUser(db, operator, 'update inventory_items set unit_cost = 1 where id = $1', [lotA]))
      .rejects.toThrow(/não pode ser alterado/)
    await expect(asUser(db, operator, 'update inventory_items set quantity_on_hand = 99 where id = $1', [lotA]))
      .rejects.toThrow(/permission denied/)
    await expect(asUser(db, operator, 'insert into stock_movements (business_id, inventory_item_id, movement_type, quantity, reason, created_by) values ($1,$2,$3,$4,$5,$6)',
      [biz, lotA, 'adjustment_in', 5, 'x', operator])).rejects.toThrow(/permission denied/)
    // Atualização descritiva permitida
    await asUser(db, operator, "update inventory_items set listed_price = 600, description = 'Revisada' where id = $1", [lotA])
  })
})

describe('6–9. Vendas e recebimentos', () => {
  let bikeLot: string, bike29Lot: string, shirtLot: string, saleId: string

  beforeAll(async () => {
    const [p] = await asUser<{ id: string }>(db, owner, "select id from purchases where business_id = $1 and status = 'confirmed' limit 1", [biz])
    bikeLot = await lotOfPurchase(p.id, 'Bicicleta')
    bike29Lot = await lotOfPurchase(p.id, 'Bicicleta aro 29')
    shirtLot = await lotOfPurchase(p.id, 'Camiseta')
  })

  it('venda com vários itens e desconto rateado proporcionalmente; custo do lote congelado', async () => {
    saleId = await rpc<string>(db, operator, 'sale_save', {
      p_business_id: biz,
      p_data: {
        sale_date: '2026-11-20',
        discount: '10.00',
        items: [
          { inventory_item_id: bikeLot, quantity: 1, unit_price: '600' },
          { inventory_item_id: shirtLot, quantity: 3, unit_price: '20' },
        ],
        payment: { amount: '300', method: 'cash' },
      },
    })
    const s = await saleRow(saleId)
    expect(s.status).toBe('confirmed')
    expect(num(s.subtotal)).toBe(660)
    expect(num(s.total)).toBe(650)
    expect(num(s.paid)).toBe(300)
    expect(num(s.balance)).toBe(350)

    const items = await asUser<Record<string, unknown>>(db, owner,
      'select inventory_item_id, discount_share, net_total, unit_cost, cost_total from sale_items where sale_id = $1 order by position', [saleId])
    expect(items.map((i) => num(i.discount_share))).toEqual([9.09, 0.91])
    expect(items.reduce((a, i) => a + num(i.discount_share), 0)).toBeCloseTo(10, 2)
    expect(num(items[0].unit_cost)).toBe(300)
    expect(num(items[1].cost_total)).toBe(15)

    expect(await stockOf(bikeLot)).toBe(0)
    expect(await stockOf(shirtLot)).toBe(7)
  })

  it('estoque insuficiente bloqueia a venda inteira (atomicidade)', async () => {
    await expect(rpc(db, operator, 'sale_save', {
      p_business_id: biz,
      p_data: { items: [
        { inventory_item_id: shirtLot, quantity: 1, unit_price: '20' },
        { inventory_item_id: bikeLot, quantity: 1, unit_price: '600' },
      ] },
    })).rejects.toThrow(/Estoque insuficiente/)
    expect(await stockOf(shirtLot)).toBe(7)
    const [{ count }] = await asUser<{ count: string }>(db, owner, 'select count(*) from sales where business_id = $1', [biz])
    expect(num(count)).toBe(1)
  })

  it('venda duplicada (mesmo client_ref) é idempotente', async () => {
    const ref = randomUUID()
    const data = { client_ref: ref, items: [{ inventory_item_id: shirtLot, quantity: 1, unit_price: '20' }] }
    const a = await rpc<string>(db, operator, 'sale_save', { p_business_id: biz, p_data: data })
    const b = await rpc<string>(db, operator, 'sale_save', { p_business_id: biz, p_data: data })
    expect(a).toBe(b)
    expect(await stockOf(shirtLot)).toBe(6)
  })

  it('mesma mercadoria duas vezes na venda é rejeitada', async () => {
    await expect(rpc(db, operator, 'sale_save', { p_business_id: biz, p_data: { items: [
      { inventory_item_id: shirtLot, quantity: 1, unit_price: '20' },
      { inventory_item_id: shirtLot, quantity: 1, unit_price: '20' },
    ] } })).rejects.toThrow(/mais de uma vez/)
  })

  it('8–9. recebimento parcial, saldo pendente e bloqueio acima do saldo', async () => {
    await rpc(db, operator, 'payment_register', { p_sale_id: saleId, p_payment: { amount: '50', paid_on: '2026-11-25' } })
    let s = await saleRow(saleId)
    expect(num(s.paid)).toBe(350)
    expect(num(s.balance)).toBe(300)
    await expect(rpc(db, operator, 'payment_register', { p_sale_id: saleId, p_payment: { amount: '300.01' } }))
      .rejects.toThrow(/maior que o saldo/)
    await expect(rpc(db, operator, 'payment_register', { p_sale_id: saleId, p_payment: { amount: '0' } }))
      .rejects.toThrow(/maior que zero/)
    await rpc(db, operator, 'payment_register', { p_sale_id: saleId, p_payment: { amount: '300' } })
    s = await saleRow(saleId)
    expect(num(s.balance)).toBe(0)
  })

  it('estorno preserva o original, reabre o saldo e não pode ser repetido', async () => {
    const [pay] = await asUser<{ id: string }>(db, owner,
      "select id from operation_payments where sale_id = $1 and amount = 300 and method is null", [saleId])
    await rpc(db, operator, 'payment_reverse', { p_payment_id: pay.id, p_reason: 'Pix devolvido' })
    const s = await saleRow(saleId)
    expect(num(s.balance)).toBe(300)
    await expect(rpc(db, operator, 'payment_reverse', { p_payment_id: pay.id })).rejects.toThrow(/já foi estornado/)
    await expect(asUser(db, owner, 'delete from operation_payments where id = $1', [pay.id])).rejects.toThrow(/permission denied/)
    const [v] = await asUser<{ reversed: boolean }>(db, owner, 'select reversed from v_payments where id = $1', [pay.id])
    expect(v.reversed).toBe(true)
  })

  it('ajuste de estoque exige motivo e não deixa saldo negativo', async () => {
    await expect(rpc(db, operator, 'stock_adjust', { p_inventory_item_id: shirtLot, p_quantity: -1, p_reason: '' }))
      .rejects.toThrow(/motivo/)
    await expect(rpc(db, operator, 'stock_adjust', { p_inventory_item_id: shirtLot, p_quantity: -100, p_reason: 'perda' }))
      .rejects.toThrow(/negativo/)
    await rpc(db, operator, 'stock_adjust', { p_inventory_item_id: shirtLot, p_quantity: -1, p_reason: 'Rasgada' })
    expect(await stockOf(shirtLot)).toBe(5)
  })

  it('operações simultâneas sobre o mesmo estoque: só uma vence', async () => {
    expect(await stockOf(bike29Lot)).toBe(1)
    const attempt = () => rpc(db, operator, 'sale_save', {
      p_business_id: biz, p_data: { items: [{ inventory_item_id: bike29Lot, quantity: 1, unit_price: '700' }] },
    })
    const results = await Promise.allSettled([attempt(), attempt(), attempt(), attempt()])
    const ok = results.filter((r) => r.status === 'fulfilled')
    const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[]
    expect(ok).toHaveLength(1)
    expect(failed).toHaveLength(3)
    failed.forEach((f) => expect(String(f.reason.message)).toMatch(/Estoque insuficiente/))
    expect(await stockOf(bike29Lot)).toBe(0)
  })

  it('recebimentos simultâneos não ultrapassam o saldo', async () => {
    const id = await rpc<string>(db, operator, 'sale_save', {
      p_business_id: biz, p_data: { items: [{ inventory_item_id: shirtLot, quantity: 1, unit_price: '100' }] },
    })
    const pay = () => rpc(db, operator, 'payment_register', { p_sale_id: id, p_payment: { amount: '60' } })
    const results = await Promise.allSettled([pay(), pay(), pay()])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const s = await saleRow(id)
    expect(num(s.paid)).toBe(60)
  })
})

describe('10–11. Cancelamentos e histórico', () => {
  it('cancelar venda com recebimentos exige estorno explícito; devolve estoque e preserva histórico', async () => {
    const lot = await rpc<string>(db, operator, 'inventory_item_create', { p_business_id: biz, p_data: { name: 'Mesa', quantity: 1, unit_cost: '80' } })
    const sale = await rpc<string>(db, operator, 'sale_save', {
      p_business_id: biz, p_data: { items: [{ inventory_item_id: lot, quantity: 1, unit_price: '200' }], payment: { amount: '50' } },
    })
    await expect(rpc(db, operator, 'sale_cancel', { p_sale_id: sale, p_reason: 'Desistiu' })).rejects.toThrow(/estorno/)
    await rpc(db, operator, 'sale_cancel', { p_sale_id: sale, p_reason: 'Desistiu', p_reverse_payments: true })
    const s = await saleRow(sale)
    expect(s.status).toBe('cancelled')
    expect(s.cancel_reason).toBe('Desistiu')
    expect(num(s.paid)).toBe(0)
    expect(num(s.balance)).toBe(0)
    expect(await stockOf(lot)).toBe(1)
    const moves = await asUser<{ movement_type: string }>(db, owner,
      'select movement_type from stock_movements where inventory_item_id = $1 order by created_at', [lot])
    expect(moves.map((m) => m.movement_type)).toEqual(['manual_in', 'sale_out', 'sale_cancel_in'])
    await expect(rpc(db, operator, 'sale_cancel', { p_sale_id: sale })).rejects.toThrow(/Somente vendas confirmadas/)
    // a linha de pagamento original continua existindo
    const pays = await asUser(db, owner, 'select reversed from v_payments where sale_id = $1', [sale])
    expect(pays).toEqual([{ reversed: true }])
  })

  it('não cancela compra cujos itens já saíram do estoque', async () => {
    const [p] = await asUser<{ id: string }>(db, owner,
      "select id from purchases where business_id = $1 and status = 'confirmed' order by created_at limit 1", [biz])
    await expect(rpc(db, operator, 'purchase_cancel', { p_purchase_id: p.id, p_reverse_payments: true }))
      .rejects.toThrow(/já saiu do estoque/)
  })

  it('cancela compra intacta, retira do estoque e estorna pagamentos', async () => {
    const p = await rpc<string>(db, operator, 'purchase_save', {
      p_business_id: biz,
      p_data: { items: [{ name: 'Geladeira', quantity: 1, unit_cost: '400' }], payment: { amount: '100' } },
    })
    await expect(rpc(db, operator, 'purchase_cancel', { p_purchase_id: p })).rejects.toThrow(/estorno/)
    await rpc(db, operator, 'purchase_cancel', { p_purchase_id: p, p_reason: 'Defeito', p_reverse_payments: true })
    const row = await purchaseRow(p)
    expect(row.status).toBe('cancelled')
    expect(num(row.paid)).toBe(0)
    const lot = await lotOfPurchase(p, 'Geladeira')
    expect(await stockOf(lot)).toBe(0)
  })

  it('rascunho de venda não mexe no estoque até confirmar; pode ser descartado', async () => {
    const lot = await rpc<string>(db, operator, 'inventory_item_create', { p_business_id: biz, p_data: { name: 'Abajur', quantity: 1 } })
    const draft = await rpc<string>(db, operator, 'sale_save', {
      p_business_id: biz, p_data: { items: [{ inventory_item_id: lot, quantity: 1, unit_price: '30' }] }, p_confirm: false,
    })
    expect((await saleRow(draft)).status).toBe('draft')
    expect(await stockOf(lot)).toBe(1)
    await expect(rpc(db, operator, 'payment_register', { p_sale_id: draft, p_payment: { amount: '10' } }))
      .rejects.toThrow(/confirmadas/)
    await rpc(db, operator, 'sale_confirm', { p_sale_id: draft })
    expect(await stockOf(lot)).toBe(0)
    await expect(rpc(db, operator, 'sale_discard_draft', { p_sale_id: draft })).rejects.toThrow(/rascunhos/)
  })

  it('saldo de cada lote é igual à soma das suas movimentações', async () => {
    const rows = await asUser<{ id: string }>(db, owner,
      `select i.id from inventory_items i
        left join stock_movements m on m.inventory_item_id = i.id
       where i.business_id = $1
       group by i.id having i.quantity_on_hand <> coalesce(sum(m.quantity), 0)`, [biz])
    expect(rows).toEqual([])
  })

  it('movimentações são imutáveis mesmo para o dono do banco', async () => {
    await expect(db.query("update stock_movements set quantity = 1 where business_id = $1", [biz]))
      .rejects.toThrow(/não podem ser alterados/)
  })
})

describe('Despesas e painel', () => {
  it('registra e cancela despesa; valor não pode ser editado', async () => {
    const [e] = await asUser<{ id: string }>(db, operator,
      "insert into expenses (business_id, description, amount, expense_date, category) values ($1, 'Gasolina', 50, '2026-11-21', 'fuel') returning id", [biz])
    await expect(asUser(db, operator, 'update expenses set amount = 1 where id = $1', [e.id])).rejects.toThrow(/permission denied/)
    await asUser(db, operator,
      "insert into expenses (business_id, description, amount, expense_date) values ($1, 'Frete', 30, '2026-11-22')", [biz])
    const [x] = await asUser<{ id: string }>(db, operator,
      "insert into expenses (business_id, description, amount) values ($1, 'Errada', 999) returning id", [biz])
    await rpc(db, operator, 'expense_cancel', { p_expense_id: x.id, p_reason: 'Lançada errado' })
    await expect(rpc(db, operator, 'expense_cancel', { p_expense_id: x.id })).rejects.toThrow(/já foi cancelada/)
    await expect(asUser(db, viewer, "insert into expenses (business_id, description, amount) values ($1, 'x', 1)", [biz]))
      .rejects.toThrow(/row-level security/)
  })

  it('resumo diferencia vendido, recebido, a receber, CMV e resultado', async () => {
    const summary = await rpc<Record<string, number>>(db, viewer, 'business_summary', {
      p_business_id: biz, p_from: '2026-11-01', p_to: '2026-11-30',
    })
    // Venda de 20/11: total 650, CMV 300 + 3*5 = 315. Despesas no período: 50 + 30.
    expect(num(summary.sales_total)).toBe(650)
    expect(num(summary.cogs)).toBe(315)
    expect(num(summary.expenses_total)).toBe(80)
    expect(num(summary.operating_result)).toBe(650 - 315 - 80)
    // Recebido em novembro: 300 (20/11) + 50 (25/11); o de 300 foi estornado.
    expect(num(summary.received)).toBe(350)
    expect(num(summary.purchases_total)).toBe(800)

    const all = await rpc<Record<string, number>>(db, owner, 'business_summary', { p_business_id: biz, p_from: SUMMARY_FROM, p_to: SUMMARY_TO })
    expect(num(all.payable)).toBe(300)
    expect(num(all.receivable)).toBeGreaterThan(0)
    expect(num(all.stock_value)).toBeGreaterThanOrEqual(0)
  })
})

describe('12. Isolamento entre negócios', () => {
  it('usuário de outro negócio não vê nem altera nada', async () => {
    otherBiz = await rpc<string>(db, outsider, 'create_business', { p_name: 'Outro' })
    for (const table of ['businesses', 'contacts', 'inventory_items', 'sales', 'purchases', 'operation_payments', 'expenses', 'stock_movements', 'v_sales']) {
      const rows = await asUser<{ business_id?: string; id: string }>(db, outsider, `select * from ${table}`)
      const ids = rows.map((r) => r.business_id ?? r.id)
      expect(ids.every((id) => id === otherBiz)).toBe(true)
    }
    const summary = await rpc<Record<string, number>>(db, outsider, 'business_summary', { p_business_id: biz, p_from: SUMMARY_FROM, p_to: SUMMARY_TO })
    expect(num(summary.sales_total)).toBe(0)
    expect(num(summary.stock_value)).toBe(0)
  })

  it('RPCs recusam operar em negócio alheio', async () => {
    const [lot] = await asUser<{ id: string }>(db, owner, 'select id from inventory_items where business_id = $1 limit 1', [biz])
    await expect(rpc(db, outsider, 'sale_save', { p_business_id: biz, p_data: { items: [{ inventory_item_id: lot.id, quantity: 1, unit_price: 1 }] } }))
      .rejects.toThrow(/permissão/)
    // Referenciar lote de outro negócio dentro do próprio negócio também falha
    await expect(rpc(db, outsider, 'sale_save', { p_business_id: otherBiz, p_data: { items: [{ inventory_item_id: lot.id, quantity: 1, unit_price: 1 }] } }))
      .rejects.toThrow(/não encontrada/)
    await expect(rpc(db, outsider, 'stock_adjust', { p_inventory_item_id: lot.id, p_quantity: 1, p_reason: 'x' }))
      .rejects.toThrow(/permissão/)
    await expect(rpc(db, outsider, 'list_business_members', { p_business_id: biz })).rejects.toThrow(/permissão/)
    await expect(asUser(db, outsider, "insert into contacts (business_id, name) values ($1, 'x')", [biz]))
      .rejects.toThrow(/row-level security/)
    const updated = await asUser(db, outsider, "update inventory_items set name = 'hack' where business_id = $1 returning id", [biz])
    expect(updated).toEqual([])
  })
})
