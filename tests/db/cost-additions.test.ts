import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS sem tipos
import { resetDatabase } from './reset.mjs'
import { asUser, createPool, createUser, num, rpc, type Db } from './helpers'

let db: Db
let owner: string, operator: string, viewer: string, outsider: string
let biz: string

beforeAll(async () => {
  const url = await resetDatabase()
  db = createPool(url)
  owner = await createUser(db, 'dono@custos.com')
  operator = await createUser(db, 'operador@custos.com')
  viewer = await createUser(db, 'leitor@custos.com')
  outsider = await createUser(db, 'intruso@custos.com')
  biz = await rpc<string>(db, owner, 'create_business', { p_name: 'Bicicletaria' })
  await rpc(db, owner, 'add_business_member', { p_business_id: biz, p_email: 'operador@custos.com', p_role: 'operator' })
  await rpc(db, owner, 'add_business_member', { p_business_id: biz, p_email: 'leitor@custos.com', p_role: 'viewer' })
}, 60_000)

afterAll(async () => {
  await db?.end()
})

const item = async (id: string) => (await asUser<Record<string, unknown>>(db, owner,
  'select quantity_on_hand, unit_cost, extra_unit_cost, unit_total_cost, cost_additions_total, stock_value from v_inventory where id = $1', [id]))[0]
const addCost = (user: string, id: string, amount: string, description = 'Conserto', extra: Record<string, unknown> = {}) =>
  rpc<string>(db, user, 'inventory_cost_add', { p_inventory_item_id: id, p_amount: amount, p_description: description, ...extra })
const newItem = (data: Record<string, unknown>) =>
  rpc<string>(db, operator, 'inventory_item_create', { p_business_id: biz, p_data: { name: 'Bicicleta', quantity: 1, ...data } })
const sell = (id: string, qty: number, price: string) => rpc<string>(db, operator, 'sale_save', {
  p_business_id: biz, p_data: { items: [{ inventory_item_id: id, quantity: qty, unit_price: price }] },
})

describe('Acréscimo de custo na mercadoria', () => {
  it('R$ 150 + R$ 50 de conserto = custo R$ 200; venda a R$ 300 dá margem de R$ 100', async () => {
    const bike = await newItem({ unit_cost: '150' })
    await addCost(operator, bike, '50', 'Pneus e corrente')
    let i = await item(bike)
    expect(num(i.unit_total_cost)).toBe(200)
    expect(num(i.cost_additions_total)).toBe(50)
    expect(num(i.stock_value)).toBe(200)

    const saleId = await sell(bike, 1, '300')
    const [si] = await asUser<Record<string, unknown>>(db, owner,
      'select unit_cost, cost_total from sale_items where sale_id = $1', [saleId])
    expect(num(si.unit_cost)).toBe(200)
    const today = new Date().toISOString().slice(0, 10)
    const summary = await rpc<Record<string, unknown>>(db, owner, 'business_summary', { p_business_id: biz, p_from: today, p_to: today })
    expect(num(summary.sales_total)).toBe(300)
    expect(num(summary.cogs)).toBe(200)
    expect(num(summary.gross_margin)).toBe(100)
    expect(num(summary.cost_additions_total)).toBe(50)
    expect(num(summary.expenses_total)).toBe(0) // não entra como despesa
    i = await item(bike)
    expect(i.quantity_on_hand).toBe(0)
  })

  it('peça já vendida não recebe acréscimo (orienta usar despesa)', async () => {
    const bike = await newItem({ unit_cost: '100' })
    await sell(bike, 1, '150')
    await expect(addCost(operator, bike, '10')).rejects.toThrow(/não tem saldo.*despesa/)
  })

  it('custo de aquisição desconhecido: acréscimos formam o custo conhecido', async () => {
    const bike = await newItem({})
    expect((await item(bike)).unit_total_cost).toBeNull()
    await addCost(operator, bike, '30')
    expect(num((await item(bike)).unit_total_cost)).toBe(30)
  })

  it('lote com várias unidades: rateio entre o saldo atual', async () => {
    const shirts = await newItem({ name: 'Camiseta', quantity: 4, unit_cost: '5' })
    await addCost(operator, shirts, '10', 'Lavagem')
    expect(num((await item(shirts)).unit_total_cost)).toBe(7.5)
    await sell(shirts, 2, '20')
    await addCost(operator, shirts, '3', 'Etiquetas') // rateado entre as 2 restantes
    const i = await item(shirts)
    expect(num(i.unit_total_cost)).toBe(9)
    expect(num(i.stock_value)).toBe(18)
  })

  it('validações: valor, descrição, data futura, centavos', async () => {
    const bike = await newItem({ unit_cost: '100' })
    await expect(addCost(operator, bike, '0')).rejects.toThrow(/maior que zero/)
    await expect(addCost(operator, bike, '-5')).rejects.toThrow(/maior que zero/)
    await expect(addCost(operator, bike, '10.001')).rejects.toThrow(/duas casas/)
    await expect(addCost(operator, bike, '10', '  ')).rejects.toThrow(/Descreva/)
    await expect(addCost(operator, bike, '10', 'x', { p_occurred_on: '2999-01-01' })).rejects.toThrow(/futuro/)
  })

  it('idempotência por client_ref: reenvio não duplica', async () => {
    const bike = await newItem({ unit_cost: '100' })
    const ref = '7b2d3c1e-1111-4111-8111-000000000001'
    const a = await addCost(operator, bike, '20', 'Freio', { p_client_ref: ref })
    const b = await addCost(operator, bike, '20', 'Freio', { p_client_ref: ref })
    expect(a).toBe(b)
    expect(num((await item(bike)).unit_total_cost)).toBe(120)
  })

  it('estorno desfaz o acréscimo; não pode estornar duas vezes nem depois de venda', async () => {
    const bike = await newItem({ unit_cost: '100' })
    const add = await addCost(operator, bike, '40')
    await rpc(db, operator, 'inventory_cost_reverse', { p_addition_id: add, p_reason: 'lançado errado' })
    expect(num((await item(bike)).unit_total_cost)).toBe(100)
    expect(num((await item(bike)).cost_additions_total)).toBe(0)
    await expect(rpc(db, operator, 'inventory_cost_reverse', { p_addition_id: add })).rejects.toThrow(/já foi estornado/)

    const add2 = await addCost(operator, bike, '15')
    await sell(bike, 1, '200')
    await expect(rpc(db, operator, 'inventory_cost_reverse', { p_addition_id: add2 })).rejects.toThrow(/mudou depois do acréscimo/)
  })

  it('saldo que volta ao mesmo valor (vende e cancela) ainda bloqueia o estorno (stock_version)', async () => {
    const bike = await newItem({ unit_cost: '100' })
    const add = await addCost(operator, bike, '30')
    const sale = await sell(bike, 1, '200')
    await rpc(db, operator, 'sale_cancel', { p_sale_id: sale, p_reason: 'Desistiu', p_reverse_payments: true })
    expect((await item(bike)).quantity_on_hand).toBe(1) // saldo igual ao do acréscimo
    await expect(rpc(db, operator, 'inventory_cost_reverse', { p_addition_id: add })).rejects.toThrow(/mudou depois do acréscimo/)
    // Ninguém consegue "voltar" a versão pela API.
    await expect(asUser(db, owner, 'update inventory_items set stock_version = 0 where id = $1', [bike])).rejects.toThrow(/permission denied/)
  })

  it('permissões: leitor e estranho não registram; leitor vê; estranho não vê; ninguém escreve direto', async () => {
    const bike = await newItem({ unit_cost: '100' })
    await addCost(operator, bike, '5')
    await expect(addCost(viewer, bike, '5')).rejects.toThrow(/permissão/)
    await expect(addCost(outsider, bike, '5')).rejects.toThrow(/permissão/)
    expect((await asUser(db, viewer, 'select id from inventory_cost_additions where inventory_item_id = $1', [bike])).length).toBe(1)
    expect((await asUser(db, outsider, 'select id from inventory_cost_additions where inventory_item_id = $1', [bike])).length).toBe(0)
    await expect(asUser(db, operator, 'update inventory_items set extra_unit_cost = 0 where id = $1', [bike])).rejects.toThrow(/permission denied/)
    await expect(asUser(db, operator,
      `insert into inventory_cost_additions (business_id, inventory_item_id, amount, description, units_at_addition, created_by)
       values ($1, $2, 1, 'x', 1, $3)`, [biz, bike, operator])).rejects.toThrow(/permission denied/)
    await expect(asUser(db, operator, 'update inventory_cost_additions set amount = 1')).rejects.toThrow(/permission denied/)
    await expect(asUser(db, operator, 'delete from inventory_cost_additions')).rejects.toThrow(/permission denied/)
  })

  it('cadastro com gastos numa transação só (inventory_item_register)', async () => {
    const id = await rpc<string>(db, operator, 'inventory_item_register', {
      p_business_id: biz,
      p_data: { name: 'Bicicleta aro 26', quantity: 1, unit_cost: '150', listed_price: '350',
        cost_additions: [{ amount: '30', description: 'Câmara de ar' }, { amount: '20', description: 'Regulagem' }] },
    })
    const i = await item(id)
    expect(num(i.unit_total_cost)).toBe(200)
    // gasto inválido desfaz tudo (não sobra mercadoria pela metade)
    await expect(rpc(db, operator, 'inventory_item_register', {
      p_business_id: biz,
      p_data: { name: 'Bicicleta quebrada', quantity: 1, unit_cost: '50', cost_additions: [{ amount: '0', description: 'x' }] },
    })).rejects.toThrow(/maior que zero/)
    const [{ n }] = await asUser<{ n: string }>(db, owner, "select count(*) n from inventory_items where name = 'Bicicleta quebrada'")
    expect(num(n)).toBe(0)
  })
})
