import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS sem tipos
import { resetDatabase } from './reset.mjs'
import { asUser, createPool, createUser, rpc, type Db } from './helpers'

let db: Db
let owner: string, operator: string, outsider: string
let biz: string

beforeAll(async () => {
  const url = await resetDatabase()
  db = createPool(url)
  owner = await createUser(db, 'dono@saas.com')
  operator = await createUser(db, 'operador@saas.com')
  outsider = await createUser(db, 'intruso@saas.com')
}, 60_000)

afterAll(async () => {
  await db?.end()
})

async function categoriesOf(user: string, businessId: string) {
  const rows = await asUser<{ name: string }>(db, user,
    'select name from categories where business_id = $1 order by name', [businessId])
  return rows.map((r) => r.name)
}

describe('Configuração self-service do negócio', () => {
  it('cria o negócio já com segmento, categorias e módulos numa única chamada', async () => {
    biz = await rpc<string>(db, owner, 'create_business', {
      p_name: '  Brique da Ana  ',
      p_segment: 'moveis',
      p_categories: ['Sala', 'sala ', ' Quarto', '', 'Cozinha'],
      p_module_expenses: true,
      p_module_contacts: false,
    })
    const [b] = await asUser<Record<string, unknown>>(db, owner,
      'select name, segment, module_expenses, module_contacts from businesses where id = $1', [biz])
    expect(b).toEqual({ name: 'Brique da Ana', segment: 'moveis', module_expenses: true, module_contacts: false })
    // vazias e repetidas (sem diferenciar maiúsculas) são ignoradas
    expect(await categoriesOf(owner, biz)).toEqual(['Cozinha', 'Quarto', 'Sala'])
    const [m] = await asUser<{ role: string }>(db, owner,
      'select role from business_members where business_id = $1 and user_id = $2', [biz, owner])
    expect(m.role).toBe('owner')
  })

  it('compatível com a chamada mínima (só o nome): módulos opcionais desligados', async () => {
    const id = await rpc<string>(db, owner, 'create_business', { p_name: 'Só compra e venda' })
    const [b] = await asUser<Record<string, unknown>>(db, owner,
      'select segment, module_expenses, module_contacts from businesses where id = $1', [id])
    expect(b).toEqual({ segment: null, module_expenses: false, module_contacts: false })
    expect(await categoriesOf(owner, id)).toEqual([])
  })

  it('rejeita excesso de categorias e nome vazio, sem criar nada', async () => {
    const many = Array.from({ length: 51 }, (_, i) => `Cat ${i}`)
    await expect(rpc(db, outsider, 'create_business', { p_name: 'X', p_categories: many })).rejects.toThrow(/no máximo 50/)
    await expect(rpc(db, outsider, 'create_business', { p_name: '   ' })).rejects.toThrow(/Informe o nome/)
    const rows = await asUser(db, outsider, 'select id from businesses')
    expect(rows).toEqual([])
  })

  it('anon não cria negócio', async () => {
    await expect(rpc(db, null, 'create_business', { p_name: 'X' })).rejects.toThrow(/permission denied/)
  })

  it('somente admin liga/desliga módulos; operador e estranhos não', async () => {
    await rpc(db, owner, 'add_business_member', { p_business_id: biz, p_email: 'operador@saas.com', p_role: 'operator' })
    // RLS: operador não enxerga a linha para atualizar (0 linhas afetadas)
    await asUser(db, operator, 'update businesses set module_contacts = true where id = $1', [biz])
    await asUser(db, outsider, 'update businesses set module_contacts = true where id = $1', [biz])
    let [b] = await asUser<{ module_contacts: boolean }>(db, owner, 'select module_contacts from businesses where id = $1', [biz])
    expect(b.module_contacts).toBe(false)

    await asUser(db, owner, 'update businesses set module_contacts = true, segment = $2 where id = $1', [biz, 'variados'])
    ;[b] = await asUser<{ module_contacts: boolean }>(db, owner, 'select module_contacts from businesses where id = $1', [biz])
    expect(b.module_contacts).toBe(true)
  })

  it('colunas sensíveis do negócio continuam protegidas', async () => {
    await expect(asUser(db, owner, 'update businesses set created_by = $2 where id = $1', [biz, outsider]))
      .rejects.toThrow(/permission denied/)
  })

  it('categoria sem uso pode ser excluída por admin; operador não exclui', async () => {
    const [cat] = await asUser<{ id: string }>(db, owner,
      "select id from categories where business_id = $1 and name = 'Cozinha'", [biz])
    await asUser(db, operator, 'delete from categories where id = $1', [cat.id])
    expect(await categoriesOf(owner, biz)).toContain('Cozinha')
    await asUser(db, owner, 'delete from categories where id = $1', [cat.id])
    expect(await categoriesOf(owner, biz)).not.toContain('Cozinha')
  })

  it('categoria em uso não pode ser excluída (preserva o histórico)', async () => {
    const [cat] = await asUser<{ id: string }>(db, owner,
      "select id from categories where business_id = $1 and name = 'Sala'", [biz])
    await rpc(db, owner, 'inventory_item_create', {
      p_business_id: biz,
      p_data: { name: 'Sofá', quantity: 1, unit_cost: '100.00', category_id: cat.id },
    })
    await expect(asUser(db, owner, 'delete from categories where id = $1', [cat.id]))
      .rejects.toThrow(/foreign key|violates/)
    expect(await categoriesOf(owner, biz)).toContain('Sala')
  })
})
