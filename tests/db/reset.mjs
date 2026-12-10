// Recria o banco de testes e aplica shim + migrations em ordem.
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const base = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres'
export const TEST_DB = process.env.TEST_DATABASE_NAME ?? 'briques_test'

export async function resetDatabase() {
  const admin = new pg.Client({ connectionString: base })
  await admin.connect()
  await admin.query(`drop database if exists ${TEST_DB} with (force)`)
  await admin.query(`create database ${TEST_DB}`)
  await admin.end()

  const url = new URL(base)
  url.pathname = '/' + TEST_DB
  const db = new pg.Client({ connectionString: url.toString() })
  await db.connect()
  await db.query(readFileSync(join(root, 'tests/db/supabase-shim.sql'), 'utf8'))
  const dir = join(root, 'supabase/migrations')
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    try {
      await db.query(readFileSync(join(dir, file), 'utf8'))
    } catch (err) {
      throw new Error(`Falha na migration ${file}: ${err.message}`)
    }
  }
  await db.end()
  return url.toString()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  resetDatabase().then((u) => console.log('OK', u)).catch((e) => { console.error(e.message); process.exit(1) })
}
