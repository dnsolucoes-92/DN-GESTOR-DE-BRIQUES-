import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS sem tipos
import { resetDatabase } from './reset.mjs'
import { asUser, createPool, createUser, num, rpc, type Db } from './helpers'

let db: Db
let owner: string, operator: string, viewer: string, outsider: string
let biz: string, otherBiz: string

beforeAll(async () => {
  const url = await resetDatabase()
  db = createPool(url)
  owner = await createUser(db, 'dono@opp.com')
  operator = await createUser(db, 'operador@opp.com')
  viewer = await createUser(db, 'leitor@opp.com')
  outsider = await createUser(db, 'outro@opp.com')
  biz = await rpc<string>(db, owner, 'create_business', { p_name: 'Revenda do Zé', p_categories: ['Bicicletas'] })
  otherBiz = await rpc<string>(db, outsider, 'create_business', { p_name: 'Outra revenda', p_categories: ['Celulares'] })
  await rpc(db, owner, 'add_business_member', { p_business_id: biz, p_email: 'operador@opp.com', p_role: 'operator' })
  await rpc(db, owner, 'add_business_member', { p_business_id: biz, p_email: 'leitor@opp.com', p_role: 'viewer' })
}, 60_000)

afterAll(async () => {
  await db?.end()
})

const save = (user: string, data: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  rpc<string>(db, user, 'opportunity_save', { p_business_id: biz, p_data: data, ...extra })
const opp = async (id: string) => (await asUser<Record<string, unknown>>(db, owner,
  'select * from opportunities where id = $1', [id]))[0]
const BIKE = { name: 'Bicicleta aro 29', asking_price: '600', target_price: '500', expected_costs: '200', expected_sale_price: '1000',
  listing_url: 'https://exemplo.com/anuncio/1' }

describe('Oportunidades', () => {
  it('registrar não cria estoque nem dinheiro', async () => {
    const id = await save(operator, BIKE)
    const o = await opp(id)
    expect(o.status).toBe('watching')
    expect(num(o.expected_costs)).toBe(200)
    const [{ n }] = await asUser<{ n: string }>(db, owner, 'select count(*) n from inventory_items where business_id = $1', [biz])
    expect(Number(n)).toBe(0)
    const today = new Date().toISOString().slice(0, 10)
    const s = await rpc<Record<string, unknown>>(db, owner, 'business_summary', { p_business_id: biz, p_from: today, p_to: today })
    expect(num(s.stock_value)).toBe(0)
    expect(num(s.paid)).toBe(0)
  })

  it('valida entrada: nome obrigatório, link http(s), valores', async () => {
    await expect(save(operator, { name: '  ' })).rejects.toThrow(/Informe o que é o bem/)
    await expect(save(operator, { name: 'X', listing_url: 'javascript:alert(1)' })).rejects.toThrow(/http/)
    await expect(save(operator, { name: 'X', asking_price: '-5' })).rejects.toThrow()
    await expect(save(operator, { name: 'X', asking_price: '1.234' })).rejects.toThrow()
  })

  it('mesmo client_ref não duplica', async () => {
    const ref = '0d8b4f9e-2222-4222-8222-000000000001'
    const [a, b] = await Promise.all([
      save(operator, { name: 'Videogame' }, { p_client_ref: ref }),
      save(operator, { name: 'Videogame' }, { p_client_ref: ref }),
    ].map((p) => p.catch((e: Error) => e)))
    // Uma das chamadas concorrentes pode perder a corrida no índice único; nunca há duas linhas.
    const ids = [a, b].filter((x): x is string => typeof x === 'string')
    expect(ids.length).toBeGreaterThan(0)
    const [{ n }] = await asUser<{ n: string }>(db, owner, 'select count(*) n from opportunities where client_ref = $1', [ref])
    expect(Number(n)).toBe(1)
    expect(await save(operator, { name: 'Videogame' }, { p_client_ref: ref })).toBe(ids[0])
  })

  it('proposta muda para "negociando"; ofertas são imutáveis', async () => {
    const id = await save(operator, BIKE)
    const offer = await rpc<string>(db, operator, 'opportunity_add_offer', { p_opportunity_id: id, p_side: 'mine', p_amount: '450', p_note: 'à vista' })
    await rpc(db, operator, 'opportunity_add_offer', { p_opportunity_id: id, p_side: 'theirs', p_amount: '550' })
    expect((await opp(id)).status).toBe('negotiating')
    await expect(rpc(db, operator, 'opportunity_add_offer', { p_opportunity_id: id, p_side: 'x', p_amount: '1' })).rejects.toThrow(/sua ou do vendedor/)
    await expect(db.query('delete from opportunity_offers where id = $1', [offer])).rejects.toThrow()
  })

  it('converter em aquisição: cria a mercadoria com custo, gastos e preço; idempotente', async () => {
    const id = await save(operator, BIKE)
    const data = { unit_cost: '500', cost_additions: [{ amount: '150', description: 'Manutenção' }, { amount: '50', description: 'Peças' }] }
    const item = await rpc<string>(db, operator, 'opportunity_convert', { p_opportunity_id: id, p_data: data })
    expect(await rpc<string>(db, operator, 'opportunity_convert', { p_opportunity_id: id, p_data: data })).toBe(item)
    const [inv] = await asUser<Record<string, unknown>>(db, owner,
      'select unit_cost, unit_total_cost, listed_price, quantity_on_hand, opportunity_id, notes from v_inventory where id = $1', [item])
    expect(num(inv.unit_cost)).toBe(500)
    expect(num(inv.unit_total_cost)).toBe(700)
    expect(num(inv.listed_price)).toBe(1000)
    expect(inv.quantity_on_hand).toBe(1)
    expect(inv.opportunity_id).toBe(id)
    expect(inv.notes).toContain('https://exemplo.com/anuncio/1')
    const o = await opp(id)
    expect(o.status).toBe('acquired')
    expect(o.inventory_item_id).toBe(item)
    const [{ n }] = await asUser<{ n: string }>(db, owner, 'select count(*) n from inventory_cost_additions where inventory_item_id = $1', [item])
    expect(Number(n)).toBe(2)
    // Depois de comprada: não edita, não descarta, não recebe proposta.
    await expect(save(operator, BIKE, { p_id: id })).rejects.toThrow(/em aberto/)
    await expect(rpc(db, operator, 'opportunity_discard', { p_opportunity_id: id })).rejects.toThrow(/já comprada/)
    await expect(rpc(db, operator, 'opportunity_add_offer', { p_opportunity_id: id, p_side: 'mine', p_amount: '1' })).rejects.toThrow(/em aberto/)
  })

  it('duas conversões simultâneas geram UMA mercadoria', async () => {
    const id = await save(operator, { name: 'Celular' })
    const results = await Promise.all([1, 2].map(() =>
      rpc<string>(db, operator, 'opportunity_convert', { p_opportunity_id: id, p_data: { unit_cost: '300' } })))
    expect(results[0]).toBe(results[1])
    const [{ n }] = await asUser<{ n: string }>(db, owner, "select count(*) n from inventory_items where name = 'Celular' and business_id = $1", [biz])
    expect(Number(n)).toBe(1)
  })

  it('preço de venda: ausente usa a revenda prevista; enviado vazio fica sem preço', async () => {
    const a = await save(operator, { name: 'Mesa A', expected_sale_price: '900' })
    const b = await save(operator, { name: 'Mesa B', expected_sale_price: '900' })
    const ia = await rpc<string>(db, operator, 'opportunity_convert', { p_opportunity_id: a, p_data: { unit_cost: '100' } })
    const ib = await rpc<string>(db, operator, 'opportunity_convert', { p_opportunity_id: b, p_data: { unit_cost: '100', listed_price: null } })
    const rows = await asUser<{ id: string; listed_price: string | null }>(db, owner, 'select id, listed_price from v_inventory where id = any($1)', [[ia, ib]])
    expect(num(rows.find((r) => r.id === ia)!.listed_price)).toBe(900)
    expect(rows.find((r) => r.id === ib)!.listed_price).toBeNull()
  })

  it('conversão exige o valor pago; falha não deixa nada pela metade', async () => {
    const id = await save(operator, { name: 'Sofá' })
    await expect(rpc(db, operator, 'opportunity_convert', { p_opportunity_id: id, p_data: {} })).rejects.toThrow(/quanto você pagou/)
    await expect(rpc(db, operator, 'opportunity_convert', {
      p_opportunity_id: id, p_data: { unit_cost: '100', cost_additions: [{ amount: '0', description: 'x' }] },
    })).rejects.toThrow()
    expect((await opp(id)).status).toBe('watching')
    const [{ n }] = await asUser<{ n: string }>(db, owner, "select count(*) n from inventory_items where name = 'Sofá'")
    expect(Number(n)).toBe(0)
  })

  it('descartar e reabrir', async () => {
    const id = await save(operator, { name: 'Geladeira' })
    await rpc(db, operator, 'opportunity_discard', { p_opportunity_id: id, p_reason: 'caro' })
    await rpc(db, operator, 'opportunity_discard', { p_opportunity_id: id }) // idempotente
    expect((await opp(id)).status).toBe('discarded')
    await expect(rpc(db, operator, 'opportunity_convert', { p_opportunity_id: id, p_data: { unit_cost: '1' } })).rejects.toThrow(/Reabra/)
    await rpc(db, operator, 'opportunity_reopen', { p_opportunity_id: id })
    expect((await opp(id)).status).toBe('watching')
  })

  it('permissões e isolamento entre assinantes', async () => {
    const id = await save(operator, { name: 'Notebook' })
    await expect(save(viewer, { name: 'X' })).rejects.toThrow(/permissão/)
    await expect(save(outsider, { name: 'X' })).rejects.toThrow(/permissão/)
    expect((await asUser(db, viewer, 'select id from opportunities where id = $1', [id])).length).toBe(1)
    expect(await asUser(db, outsider, 'select id from opportunities where business_id = $1', [biz])).toEqual([])
    for (const fn of ['opportunity_discard', 'opportunity_reopen']) {
      await expect(rpc(db, outsider, fn, { p_opportunity_id: id })).rejects.toThrow(/permissão/)
    }
    await expect(rpc(db, outsider, 'opportunity_convert', { p_opportunity_id: id, p_data: { unit_cost: '1' } })).rejects.toThrow(/permissão/)
    await expect(rpc(db, outsider, 'opportunity_add_offer', { p_opportunity_id: id, p_side: 'mine', p_amount: '1' })).rejects.toThrow(/permissão/)
    // Editar oportunidade de outro negócio passando o próprio business_id não funciona.
    await expect(rpc(db, outsider, 'opportunity_save', { p_business_id: otherBiz, p_id: id, p_data: { name: 'roubada' } }))
      .rejects.toThrow(/não encontrada/)
    // Categoria de outro negócio é recusada.
    const [{ id: foreignCat }] = await asUser<{ id: string }>(db, outsider, 'select id from categories where business_id = $1', [otherBiz])
    await expect(save(operator, { name: 'X', category_id: foreignCat })).rejects.toThrow(/Categoria não encontrada/)
    // Escrita direta é proibida.
    await expect(asUser(db, owner, "update opportunities set status = 'acquired' where id = $1", [id])).rejects.toThrow(/permission denied/)
    await expect(asUser(db, owner, 'insert into opportunities (business_id, name, created_by) values ($1, $2, $3)', [biz, 'x', owner]))
      .rejects.toThrow(/permission denied/)
    await expect(asUser(db, null, 'select * from opportunities')).rejects.toThrow(/permission denied/)
  })

  it('preço mínimo: só operador do negócio grava; não aceita negativo', async () => {
    const id = await save(operator, { name: 'Bike B' })
    const item = await rpc<string>(db, operator, 'opportunity_convert', { p_opportunity_id: id, p_data: { unit_cost: '200' } })
    await asUser(db, operator, 'update inventory_items set min_price = 350 where id = $1', [item])
    const [r] = await asUser<{ min_price: string }>(db, owner, 'select min_price from v_inventory where id = $1', [item])
    expect(num(r.min_price)).toBe(350)
    await expect(asUser(db, operator, 'update inventory_items set min_price = -1 where id = $1', [item])).rejects.toThrow()
    const rows = await asUser(db, outsider, 'update inventory_items set min_price = 1 where id = $1 returning id', [item])
    expect(rows).toEqual([])
  })
})
