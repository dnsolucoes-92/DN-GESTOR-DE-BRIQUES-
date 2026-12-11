// Asaas falso para E2E: implementa só os endpoints usados pela função billing.
// Estado inspecionável em GET /__state. Porta: FAKE_ASAAS_PORT (padrão 8003).
import { createServer } from 'node:http'

const PORT = Number(process.env.FAKE_ASAAS_PORT ?? 8003)
const KEY = process.env.ASAAS_API_KEY ?? 'test-key'
const state = { customers: [], subscriptions: [], deleted: [] }
let seq = 0

const send = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/__state') return send(res, 200, state)
  if (req.headers.access_token !== KEY) return send(res, 401, { errors: [{ description: 'invalid access_token' }] })
  let body = {}
  for await (const c of req) body = JSON.parse(c.toString() || '{}')

  if (req.method === 'POST' && url.pathname === '/v3/customers') {
    if (!body.name || !body.cpfCnpj) return send(res, 400, { errors: [{ description: 'name e cpfCnpj obrigatórios' }] })
    const c = { id: `cus_${++seq}`, ...body }
    state.customers.push(c)
    return send(res, 200, c)
  }
  if (req.method === 'POST' && url.pathname === '/v3/subscriptions') {
    const s = { id: `sub_${++seq}`, status: 'ACTIVE', ...body, payments: [{ id: `pay_${++seq}`, status: 'PENDING', dueDate: body.nextDueDate, invoiceUrl: `https://sandbox.asaas.test/i/${seq}` }] }
    state.subscriptions.push(s)
    return send(res, 200, s)
  }
  const m = url.pathname.match(/^\/v3\/subscriptions\/([^/]+)(\/payments)?$/)
  const sub = m && state.subscriptions.find((s) => s.id === m[1])
  if (m && !sub) return send(res, 404, { errors: [{ description: 'not found' }] })
  if (m && req.method === 'GET' && m[2]) return send(res, 200, { data: sub.payments })
  if (m && req.method === 'GET') return send(res, 200, { id: sub.id, status: sub.status })
  if (m && req.method === 'DELETE') { sub.status = 'INACTIVE'; state.deleted.push(sub.id); return send(res, 200, { deleted: true, id: sub.id }) }
  send(res, 404, { errors: [{ description: 'rota não implementada no fake' }] })
}).listen(PORT, '127.0.0.1', () => console.log(`fake asaas :${PORT}`))
