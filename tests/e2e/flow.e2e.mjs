// E2E do fluxo principal pela interface, contra GoTrue + PostgREST + Postgres reais.
// Pré-requisito: tests/e2e/stack.sh up e o Vite com tests/e2e/vite.e2e.config.ts.
// Uso: node tests/e2e/flow.e2e.mjs [pasta-de-screenshots]
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createRequire } from 'node:module'
// Playwright pode estar instalado globalmente; require resolve via NODE_PATH.
const { chromium } = createRequire(import.meta.url)('playwright')

const BASE = process.env.E2E_URL ?? 'http://localhost:5173'
const SHOTS = process.argv[2]
const run = Date.now()
const browser = await chromium.launch()
const consoleErrors = []

async function newPage(viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: 'pt-BR' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
  return page
}
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
const step = (s) => console.log('✓', s)
const text = (page) => page.locator('main').innerText()

async function signUp(page, email) {
  await page.goto(BASE)
  await page.getByRole('button', { name: /Criar conta/ }).last().click()
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Senha').fill('senha-segura-123')
  await page.getByRole('button', { name: 'Criar conta' }).click()
}

try {
  const page = await newPage()

  // 1. Criar conta e negócio
  await signUp(page, `ana+${run}@exemplo.com`)
  await page.getByLabel('Nome do negócio').fill('Briques da Ana')
  await page.getByText('De tudo um pouco').click()
  await shot(page, '01-onboarding')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.getByRole('heading', { name: 'Organize seu estoque' }).waitFor()
  await page.getByRole('button', { name: 'Ferramentas' }).click() // desmarca uma sugerida
  await page.getByLabel('Nova categoria').fill('Bicicletas')
  await page.getByRole('button', { name: 'Adicionar' }).click()
  await shot(page, '01b-onboarding-categorias')
  await page.getByRole('button', { name: 'Começar a usar' }).click()
  await page.getByRole('heading', { name: 'Visão geral' }).waitFor()
  await page.getByRole('heading', { name: 'Comece por aqui' }).waitFor()
  let t0 = await text(page)
  assert.doesNotMatch(t0, /Despesas/, 'módulo Despesas deveria estar desligado por padrão')
  assert.doesNotMatch(t0, /Contatos/, 'módulo Contatos deveria estar desligado por padrão')
  assert.match(t0, /Lucro estimado/i)
  step('conta criada e negócio configurado pelo assistente (só compra e venda)')
  await shot(page, '02-painel-vazio')

  await page.goto(`${BASE}/configuracoes`)
  await page.getByRole('heading', { name: 'Categorias do estoque' }).waitFor()
  t0 = await text(page)
  for (const c of ['Bicicletas', 'Móveis', 'Eletrônicos', 'Outros']) assert.match(t0, new RegExp(c))
  assert.doesNotMatch(t0, /Ferramentas/)
  step('categorias escolhidas no assistente foram criadas')
  await page.goto(BASE)

  // 2-5. Compra com 2 itens e pagamento parcial
  await page.getByRole('link', { name: 'Registrar compra' }).first().click()
  await page.getByLabel('Item 1', { exact: true }).fill('Bicicleta Caloi')
  await page.getByLabel('Valor pago por unidade').first().fill('300')
  await page.getByLabel('Preço de venda').first().fill('550')
  await page.getByRole('button', { name: '+ Adicionar item' }).click()
  await page.getByLabel('Item 2', { exact: true }).fill('Camiseta')
  await page.getByLabel('Quantidade').nth(1).fill('10')
  await page.getByLabel('Valor pago por unidade').nth(1).fill('5')
  await page.getByRole('radio', { name: 'Pagou uma parte' }).click()
  await page.getByLabel('Valor', { exact: true }).fill('200')
  await shot(page, '03-nova-compra')
  await page.getByRole('button', { name: 'Confirmar compra' }).click()
  await page.getByRole('heading', { name: /Compra de/ }).waitFor()
  let t = await text(page)
  assert.match(t, /Total\s+R\$\s350,00/)
  assert.match(t, /Pago\s+R\$\s200,00/)
  assert.match(t, /A pagar\s+R\$\s150,00/)
  step('compra confirmada: total 350, pago 200, a pagar 150')

  // Pagamento acima do saldo é barrado
  await page.getByRole('button', { name: 'Registrar pagamento' }).click()
  await page.getByLabel('Valor', { exact: true }).fill('151')
  await page.getByRole('button', { name: 'Registrar', exact: true }).click()
  await page.getByText('não pode passar do saldo').waitFor()
  await page.getByLabel('Valor', { exact: true }).fill('50')
  await page.getByRole('button', { name: 'Registrar', exact: true }).click()
  await page.getByText(/A pagar\s*R\$\s100,00/).waitFor()
  step('pagamento parcial registrado e bloqueio acima do saldo')

  // Estoque
  await page.goto(`${BASE}/estoque`)
  await page.getByText('Bicicleta Caloi').waitFor()
  t = await text(page)
  assert.match(t, /11 unidade\(s\) em estoque · custo R\$\s350,00/)
  step('estoque com 11 unidades e custo 350')
  await shot(page, '04-estoque')

  // 6-9. Venda com recebimento parcial
  await page.goto(`${BASE}/vendas/nova`)
  await page.getByLabel('Buscar mercadoria no estoque').fill('bici')
  await page.getByRole('button', { name: /Bicicleta Caloi/ }).click()
  assert.equal(await page.getByLabel('Preço por unidade').inputValue(), '550,00')
  await page.getByLabel('Adicionar outra mercadoria').fill('cami')
  await page.getByRole('button', { name: /Camiseta/ }).click()
  await page.getByLabel('Quantidade').nth(1).fill('2')
  await page.getByLabel('Preço por unidade').nth(1).fill('20')
  await page.getByLabel('Desconto').fill('10')
  await page.getByRole('radio', { name: 'Recebeu uma parte' }).click()
  await page.getByLabel('Valor', { exact: true }).fill('300')
  await shot(page, '05-nova-venda')
  await page.getByRole('button', { name: 'Confirmar venda' }).click()
  await page.getByRole('heading', { name: /Venda de/ }).waitFor()
  t = await text(page)
  assert.match(t, /Total\s+R\$\s580,00/)
  assert.match(t, /Recebido\s+R\$\s300,00/)
  assert.match(t, /A receber\s+R\$\s280,00/)
  assert.match(t, /Margem\s+R\$\s270,00/) // 580 - (300 + 2×5)
  step('venda confirmada: total 580, recebido 300, a receber 280, margem 270')
  const saleUrl = page.url()

  await page.getByRole('button', { name: 'Registrar recebimento' }).click()
  await page.getByLabel('Valor', { exact: true }).fill('80')
  await page.getByRole('button', { name: 'Registrar', exact: true }).click()
  await page.getByText(/A receber\s*R\$\s200,00/).waitFor()
  step('recebimento parcial: a receber 200')
  await shot(page, '06-venda-detalhe')

  // Painel e financeiro
  await page.goto(BASE)
  await page.getByText('Vendido', { exact: true }).waitFor()
  t = await text(page)
  assert.match(t, /Vendido\s+R\$\s580,00/i)
  assert.match(t, /Recebido\s+R\$\s380,00/i)
  assert.match(t, /A receber\s+R\$\s200,00/i)
  assert.match(t, /A pagar\s+R\$\s100,00/i)
  assert.match(t, /Estoque \(custo\)\s+R\$\s40,00/i) // 8 camisetas × 5
  step('painel consistente com as operações')
  await shot(page, '07-painel')

  // Despesa: módulo desligado → acesso direto explica; liga em Configurações
  await page.goto(`${BASE}/despesas`)
  await page.getByText('Despesas está desligado').waitFor()
  await page.goto(`${BASE}/configuracoes`)
  await page.getByLabel('Despesas').check()
  await page.getByRole('link', { name: 'Despesas' }).first().waitFor()
  step('módulo Despesas ligado em Configurações e aparece no menu')
  await page.goto(`${BASE}/despesas`)
  await page.getByRole('button', { name: 'Registrar despesa' }).click()
  await page.getByLabel('Descrição').fill('Gasolina')
  await page.getByLabel('Valor').fill('45,50')
  await page.getByRole('button', { name: 'Salvar' }).click()
  await page.getByText('Total no período: R$ 45,50').waitFor()
  step('despesa registrada')

  // 10. Cancelamento exige estorno; devolve estoque
  await page.goto(saleUrl)
  await page.getByRole('button', { name: 'Cancelar venda' }).click()
  const cancelBtn = page.getByRole('dialog').getByRole('button', { name: 'Cancelar venda' })
  assert.equal(await cancelBtn.isDisabled(), true)
  await page.getByRole('dialog').getByRole('checkbox', { name: /Estornar/ }).check()
  await page.getByRole('dialog').getByLabel('Motivo').fill('Comprador desistiu')
  await cancelBtn.click()
  await page.getByText(/Cancelada em/).waitFor()
  t = await text(page)
  assert.match(t, /Mercadorias devolvidas ao estoque/)
  assert.match(t, /Estornado: Comprador desistiu/)
  step('venda cancelada com estorno e devolução ao estoque')
  await page.goto(`${BASE}/estoque`)
  await page.getByText(/11 unidade\(s\) em estoque/).waitFor()
  step('estoque voltou a 11 unidades')

  // Histórico de movimentações do lote
  await page.getByText('Bicicleta Caloi').click()
  await page.getByText('Devolução (venda cancelada)').waitFor()
  t = await text(page)
  assert.match(t, /Entrada por compra/)
  assert.match(t, /Saída por venda/)
  step('histórico de movimentações completo')
  await shot(page, '08-lote-historico')

  // Mobile
  const mobile = await newPage({ width: 390, height: 844 })
  await mobile.goto(BASE)
  await mobile.getByLabel('E-mail').fill(`ana+${run}@exemplo.com`)
  await mobile.getByLabel('Senha').fill('senha-segura-123')
  await mobile.getByRole('button', { name: 'Entrar' }).click()
  await mobile.getByRole('heading', { name: 'Visão geral' }).waitFor()
  await shot(mobile, '09-mobile-painel')
  await mobile.goto(`${BASE}/vendas/nova`)
  await mobile.getByRole('heading', { name: 'Registrar venda' }).waitFor()
  // Regressão: começar a venda vazia não pode prender o recebimento em "depois"
  await mobile.getByLabel('Buscar mercadoria no estoque').fill('cami')
  await mobile.getByRole('button', { name: /Camiseta/ }).click()
  await mobile.getByLabel('Preço por unidade').fill('25')
  assert.equal(await mobile.getByRole('radio', { name: 'Recebeu tudo' }).getAttribute('aria-checked'), 'true')
  await shot(mobile, '10-mobile-venda')
  step('venda iniciada vazia volta ao padrão "Recebeu tudo" ao adicionar itens')
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  assert.equal(overflow, false, 'layout mobile com rolagem horizontal')
  step('login e layout mobile sem rolagem horizontal')

  // Recuperação de senha: link gerado pela API admin do GoTrue (o mesmo do e-mail)
  const secret = 'e2e-local-jwt-secret-with-at-least-32-chars'
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role: 'service_role', exp: 4102444800 })}`
  const serviceKey = `${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`
  const linkRes = await fetch('http://localhost:9999/admin/generate_link', {
    method: 'POST', headers: { Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'recovery', email: `ana+${run}@exemplo.com`, redirect_to: BASE }),
  })
  const link = await linkRes.json()
  assert.ok(link.action_link, `generate_link falhou: ${JSON.stringify(link)}`)
  const recovery = await newPage()
  await recovery.goto(link.action_link)
  await recovery.getByRole('heading', { name: 'Criar nova senha' }).waitFor()
  await recovery.getByLabel('Nova senha', { exact: true }).fill('nova-senha-456')
  await recovery.getByLabel('Repita a nova senha').fill('nova-senha-diferente')
  await recovery.getByRole('button', { name: 'Salvar nova senha' }).click()
  await recovery.getByText('As senhas não conferem.').waitFor()
  await recovery.getByLabel('Repita a nova senha').fill('nova-senha-456')
  await recovery.getByRole('button', { name: 'Salvar nova senha' }).click()
  await recovery.getByRole('heading', { name: 'Visão geral' }).waitFor()
  const relogin = await newPage()
  await relogin.goto(BASE)
  await relogin.getByLabel('E-mail').fill(`ana+${run}@exemplo.com`)
  await relogin.getByLabel('Senha').fill('nova-senha-456')
  await relogin.getByRole('button', { name: 'Entrar' }).click()
  await relogin.getByRole('heading', { name: 'Visão geral' }).waitFor()
  step('recuperação de senha pelo link e login com a nova senha')

  // 12. Isolamento: outro usuário não vê nada
  const intruder = await newPage()
  await signUp(intruder, `beto+${run}@exemplo.com`)
  await intruder.getByLabel('Nome do negócio').waitFor()
  const leaked = await intruder.evaluate(async () => {
    const key = Object.keys(localStorage).find((k) => k.includes('auth-token'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const res = await fetch('/rest/v1/v_sales?select=id', { headers: { Authorization: `Bearer ${token}`, apikey: token } })
    return (await res.json()).length
  })
  assert.equal(leaked, 0)
  step('usuário de outro negócio não vê vendas alheias (consulta direta à API)')

  const relevant = consoleErrors.filter((e) => !/favicon/.test(e))
  assert.deepEqual(relevant, [], 'erros no console')
  step('nenhum erro de console')
  console.log('\nE2E OK')
} catch (err) {
  console.error('\nE2E FALHOU:', err.message)
  if (consoleErrors.length) console.error('Console:', consoleErrors)
  process.exitCode = 1
} finally {
  await browser.close()
}
