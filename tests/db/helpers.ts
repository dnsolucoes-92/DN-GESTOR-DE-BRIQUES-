import pg from 'pg'

export type Db = pg.Pool

export function createPool(url: string): Db {
  return new pg.Pool({ connectionString: url, max: 10 })
}

export async function createUser(db: Db, email: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'insert into auth.users (email) values ($1) returning id',
    [email],
  )
  return rows[0].id
}

/**
 * Executa SQL como um usuário autenticado do Supabase (role authenticated +
 * JWT claims), dentro de uma transação. Assim RLS, grants e auth.uid() são
 * exercitados exatamente como via PostgREST.
 */
export async function asUser<T = Record<string, unknown>>(
  db: Db,
  userId: string | null,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const client = await db.connect()
  try {
    await client.query('begin')
    await client.query(`set local role ${userId ? 'authenticated' : 'anon'}`)
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(userId ? { sub: userId, role: 'authenticated' } : { role: 'anon' }),
    ])
    const res = await client.query(sql, params)
    await client.query('commit')
    return res.rows as T[]
  } catch (err) {
    await client.query('rollback').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

export async function rpc<T = unknown>(
  db: Db,
  userId: string | null,
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  const names = Object.keys(args)
  const sql = `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as result`
  const values = names.map((n) => {
    const v = args[n]
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v
  })
  const rows = await asUser<{ result: T }>(db, userId, sql, values)
  return rows[0].result
}

export const num = (v: unknown) => Number(v)

/** Executa SQL como o servidor (service_role), como fazem as Edge Functions. */
export async function asService<T = Record<string, unknown>>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const client = await db.connect()
  try {
    await client.query('begin')
    await client.query('set local role service_role')
    const res = await client.query(sql, params)
    await client.query('commit')
    return res.rows as T[]
  } catch (err) {
    await client.query('rollback').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}
