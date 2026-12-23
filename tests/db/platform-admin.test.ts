import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error módulo JS sem tipos
import { resetDatabase } from './reset.mjs'
import { asService, asUser, createPool, createUser, rpc, type Db } from './helpers'

let db: Db
let admin: string, user: string

beforeAll(async () => {
  const url = await resetDatabase()
  db = createPool(url)
  admin = await createUser(db, 'admin@plataforma.com')
  user = await createUser(db, 'cliente@plataforma.com')
  await db.query('insert into private.platform_admins (user_id) values ($1)', [admin])
  const biz = await rpc<string>(db, user, 'create_business', { p_name: 'Cliente' })
  await rpc(db, user, 'inventory_item_create', { p_business_id: biz, p_data: { name: 'Segredo do cliente', quantity: 1, unit_cost: '123.45' } })
  await asService(db, "select public.billing_link_subscription($1, 'cus', 'sub_adm')", [biz])
  await asService(db, "select public.billing_apply_event('e1', 'PAYMENT_RECEIVED', 'sub_adm', current_date, 'pay_adm', 49.90)")
  await asService(db, "select public.billing_apply_event('e2', 'PAYMENT_RECEIVED', 'sub_nao_existe', current_date, 'pay_x', 49.90)")
}, 60_000)

afterAll(async () => {
  await db?.end()
})

/** Como asUser, mas com o nível de autenticação (aal) no JWT. */
async function asAal<T>(userId: string, aal: 'aal1' | 'aal2', sql: string, params: unknown[] = []) {
  const c = await db.connect()
  try {
    await c.query('begin')
    await c.query('set local role authenticated')
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: 'authenticated', aal })])
    const r = await c.query(sql, params)
    await c.query('commit')
    return r.rows as T[]
  } catch (e) {
    await c.query('rollback'); throw e
  } finally { c.release() }
}

describe('Painel administrativo da plataforma', () => {
  it('admin vê números agregados, sem dados financeiros dos assinantes', async () => {
    const o = await rpc<Record<string, any>>(db, admin, 'admin_overview', {})
    expect(Number(o.users_total)).toBe(2)
    expect(Number(o.businesses_total)).toBe(1)
    expect(o.subscriptions.active).toBe(1)
    expect(Number(o.mrr_contracted)).toBe(49.9)
    expect(Number(o.revenue_received_total)).toBe(49.9)
    expect(o.failed_events.map((e: any) => e.result)).toContain('unknown_subscription')
    expect(JSON.stringify(o)).not.toContain('Segredo do cliente')
    expect(JSON.stringify(o)).not.toContain('123.45')
    expect(await rpc(db, admin, 'is_platform_admin', {})).toBe(true)
  })

  it('usuário comum não acessa o painel, não lê auditoria e não se promove', async () => {
    expect(await rpc(db, user, 'is_platform_admin', {})).toBe(false)
    await expect(rpc(db, user, 'admin_overview', {})).rejects.toThrow(/restrito/)
    await expect(asUser(db, user, 'select * from admin_audit_logs')).rejects.toThrow(/permission denied/)
    await expect(asUser(db, user, 'insert into private.platform_admins (user_id) values ($1)', [user])).rejects.toThrow(/permission denied/)
    await expect(asUser(db, null, 'select public.admin_overview()')).rejects.toThrow(/permission denied/)
    // Admin da plataforma NÃO ganha acesso aos dados do negócio do cliente.
    expect(await asUser(db, admin, 'select * from inventory_items')).toEqual([])
  })

  it('alterar o plano exige MFA (aal2) e justificativa; fica auditado', async () => {
    await expect(asAal(admin, 'aal1', "select public.admin_update_plan(59.90, 14, 3, 'reajuste anual')")).rejects.toThrow(/segundo fator/)
    await expect(asAal(admin, 'aal2', "select public.admin_update_plan(59.90, 14, 3, '')")).rejects.toThrow(/motivo/)
    await expect(asAal(user, 'aal2', "select public.admin_update_plan(1, 14, 3, 'tentativa indevida')")).rejects.toThrow(/restrito/)
    const [{ p }] = await asAal<{ p: any }>(admin, 'aal2', "select public.admin_update_plan(59.90, 7, 3, 'reajuste anual') as p")
    expect(Number(p.price)).toBe(59.9)
    expect(p.trial_days).toBe(7)
    const logs = (await db.query("select action, reason, details from admin_audit_logs where action = 'update_plan'")).rows
    expect(logs).toHaveLength(1)
    expect(logs[0].reason).toBe('reajuste anual')
    expect(Number(logs[0].details.before.price)).toBe(49.9)
    await expect(db.query('delete from admin_audit_logs')).rejects.toThrow()
    // Novo negócio usa o novo período de teste.
    const biz = await rpc<string>(db, user, 'create_business', { p_name: 'Novo' })
    const [s] = (await db.query('select trial_ends_at from business_subscriptions where business_id = $1', [biz])).rows
    const days = (new Date(s.trial_ends_at).getTime() - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(6.9)
    expect(days).toBeLessThanOrEqual(7)
  })
})
