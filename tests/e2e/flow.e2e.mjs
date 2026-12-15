// E2E do fluxo principal pela interface, contra GoTrue + PostgREST + Postgres reais.
// Pré-requisito: tests/e2e/stack.sh up e o Vite com tests/e2e/vite.e2e.config.ts.
// Uso: node tests/e2e/flow.e2e.mjs [pasta-de-screenshots]
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { execFileSync } from 'node:child_process'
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
  // Como um cliente: página de venda → botão principal → cadastro.
  await page.goto(BASE)
  await page.getByRole('link', { name: /Testar grátis por 14 dias/ }).first().click()
  await page.getByRole('heading', { name: 'Criar conta' }).waitFor()
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Senha').fill('senha-segura-123')
  await page.getByRole('checkbox', { name: /Li e aceito/ }).check()
  await page.getByRole('button', { name: 'Criar conta' }).click()
}

try {
  const page = await newPage()

  // 0. Termos e privacidade: públicos e exigidos no cadastro
  await page.goto(`${BASE}/termos`)
  await page.getByRole('heading', { name: 'Termos de Uso' }).waitFor()
  let tl = await page.locator('article').innerText()
  assert.match(tl, /Responsável E2E/)
  assert.match(tl, /contato-e2e@exemplo\.com/)
  assert.doesNotMatch(tl, /a definir|Rascunho/)
  await page.getByRole('link', { name: 'Política de Privacidade' }).last().click()
  await page.getByRole('heading', { name: 'Política de Privacidade' }).waitFor()
  assert.match(await page.locator('article').innerText(), /Asaas/)
  // Página de venda: visitante vê a oferta; "Entrar" leva ao login; calculadora funciona.
  await page.goto(BASE)
  await page.getByRole('heading', { level: 1, name: /quanto você lucra/ }).waitFor()
  assert.match(await page.locator('#preco').innerText(), /R\$\s49,90/)
  await page.getByLabel('Paguei na peça').fill('1.000')
  await page.getByLabel('Conserto e frete').fill('150')
  await page.getByLabel('Vendi por').fill('1.400')
  await page.getByText('Seu lucro real').locator('..').getByText(/R\$\s250,00/).waitFor()
  await shot(page, '00-pagina-de-venda')
  await page.getByRole('banner').getByRole('link', { name: 'Entrar' }).click()
  await page.getByRole('heading', { name: 'Entrar' }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/entrar')
  step('página de venda: oferta, preço, calculadora e link para entrar')

  await page.goto(`${BASE}/cadastro`)
  await page.getByLabel('E-mail').fill(`sem-aceite+${run}@exemplo.com`)
  await page.getByLabel('Senha').fill('senha-segura-123')
  await page.getByRole('button', { name: 'Criar conta' }).click()
  assert.equal(await page.getByRole('checkbox', { name: /Li e aceito/ }).evaluate((el) => el.validity.valueMissing), true)
  await page.waitForTimeout(500)
  await page.getByRole('heading', { name: 'Criar conta' }).waitFor() // não saiu da tela de cadastro
  step('termos e privacidade públicos; cadastro sem aceite é barrado')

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
  await page.getByRole('heading', { name: 'Início' }).waitFor()
  await page.getByRole('heading', { name: 'Comece por aqui' }).waitFor()
  let t0 = await text(page)
  assert.doesNotMatch(t0, /Despesas/, 'módulo Despesas deveria estar desligado por padrão')
  assert.doesNotMatch(t0, /Contatos/, 'módulo Contatos deveria estar desligado por padrão')
  assert.match(t0, /Lucro/i)
  assert.match(t0, /Dinheiro em estoque/i)
  step('conta criada e negócio configurado pelo assistente (só compra e venda)')
  await shot(page, '02-painel-vazio')

  await page.goto(`${BASE}/configuracoes`)
  await page.getByRole('heading', { name: 'Categorias do estoque' }).waitFor()
  await page.getByRole('button', { name: 'Renomear' }).first().waitFor() // lista carregada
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
  assert.match(t, /11 unidades · custo R\$\s350,00/)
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
  assert.match(t, /Lucro\s+R\$\s270,00/) // 580 - (300 + 2×5)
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
  await page.getByText('Últimas movimentações').waitFor()
  await page.getByText(/Vendi: .*Bicicleta Caloi/).waitFor()
  await page.getByText('Detalhes do período').click()
  await page.getByText('Recebido', { exact: true }).waitFor()
  t = await text(page)
  assert.match(t, /Vendido\s+R\$\s580,00/i)
  assert.match(t, /Recebido\s+R\$\s380,00/i)
  assert.match(t, /A receber\s+R\$\s200,00/i)
  assert.match(t, /A pagar\s+R\$\s100,00/i)
  assert.match(t, /Dinheiro em estoque\s+R\$\s40,00/i) // 8 camisetas × 5
  assert.match(t, /Lucro\s+R\$\s270,00/i)
  step('painel consistente com as operações')
  await shot(page, '07-painel')

  // Despesa: módulo desligado → acesso direto explica; liga em Configurações
  await page.goto(`${BASE}/despesas`)
  await page.getByText('Despesas está desligado').waitFor()
  await page.goto(`${BASE}/configuracoes`)
  await page.getByLabel('Despesas').check()
  await page.getByRole('link', { name: 'Dinheiro' }).first().click()
  await page.getByRole('tab', { name: 'Despesas' }).click()
  step('módulo Despesas ligado em Configurações e aparece como aba em Dinheiro')
  await page.getByRole('button', { name: 'Registrar despesa' }).click()
  await page.getByLabel('Descrição').fill('Gasolina')
  await page.getByLabel('Valor').fill('45,50')
  await page.getByRole('button', { name: 'Salvar' }).click()
  await page.getByText(/Total no período:\s*R\$\s45,50/).waitFor()
  step('despesa registrada')
  await page.goto(`${BASE}/despesas`) // endereço antigo continua funcionando
  await page.getByRole('tab', { name: 'Despesas', selected: true }).waitFor()
  assert.match(page.url(), /\/dinheiro\?aba=despesas$/)

  // Movimentações: compras e vendas juntas; endereços antigos redirecionam
  await page.goto(`${BASE}/vendas`)
  await page.getByRole('heading', { name: 'Movimentações' }).waitFor()
  await page.getByRole('tab', { name: /Vendas/, selected: true }).waitFor()
  await page.getByRole('tab', { name: /Todas/ }).click()
  await page.getByText(/^Compra · /).waitFor()
  await page.getByText(/^Venda · /).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Movimentações' }).first().getAttribute('aria-current'), 'page')
  await shot(page, '07b-movimentacoes')
  step('Movimentações reúne compras e vendas; /vendas e /despesas redirecionam')

  // 10. Cancelamento exige estorno; devolve estoque
  await page.goto(saleUrl)
  await page.getByRole('button', { name: 'Cancelar venda' }).click()
  const cancelBtn = page.getByRole('dialog').getByRole('button', { name: 'Cancelar venda' })
  assert.equal(await cancelBtn.isDisabled(), true)
  await page.getByRole('dialog').getByRole('checkbox', { name: /Desfazer/ }).check()
  await page.getByRole('dialog').getByLabel('Motivo').fill('Comprador desistiu')
  await cancelBtn.click()
  await page.getByText(/Cancelada em/).waitFor()
  t = await text(page)
  assert.match(t, /Mercadorias devolvidas ao estoque/)
  assert.match(t, /Desfeito: Comprador desistiu/)
  step('venda cancelada com estorno e devolução ao estoque')
  await page.goto(`${BASE}/estoque`)
  await page.getByText(/11 unidades ·/).waitFor()
  step('estoque voltou a 11 unidades')
  // Estoque como centro: filtros e Vender direto da lista
  await page.getByRole('tab', { name: /Vendidas/ }).click()
  await page.getByText('Nenhuma peça vendida ainda').waitFor()
  await page.getByRole('tab', { name: /Paradas/ }).click()
  await page.getByText(/Nenhuma peça parada há mais de 30 dias/).waitFor()
  await page.getByRole('tab', { name: /Disponíveis/ }).click()
  await page.getByRole('listitem').filter({ hasText: 'Camiseta' }).getByRole('link', { name: 'Vender' }).click()
  await page.getByRole('heading', { name: 'Registrar venda' }).waitFor()
  assert.match(await text(page), /Camiseta/)
  step('estoque: filtros Disponíveis/Paradas/Vendidas e Vender direto da linha')
  await page.goto(`${BASE}/estoque`)

  // Histórico de movimentações do lote
  await page.getByText('Bicicleta Caloi').click()
  await page.getByText('Devolução (venda cancelada)').waitFor()
  t = await text(page)
  assert.match(t, /Entrada por compra/)
  assert.match(t, /Saída por venda/)
  step('histórico de movimentações completo')
  await shot(page, '08-lote-historico')

  // Acréscimo de custo: o que se gasta para deixar a peça vendável entra no custo dela
  await page.getByRole('button', { name: 'Novo', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Cadastrar peça/ }).click()
  await page.getByRole('heading', { name: 'Adicionar mercadoria' }).waitFor()
  step('botão Novo abre os atalhos e leva ao cadastro de peça')
  await page.getByLabel('Nome').fill('Bicicleta Monark')
  await page.getByLabel('Custo por unidade').fill('150')
  await page.getByRole('button', { name: '+ Adicionar gasto' }).click()
  await page.getByLabel('Descrição do gasto 1').fill('Limpeza')
  await page.getByLabel('Valor do gasto 1').fill('20')
  await page.getByLabel('Preço de venda').fill('300')
  await page.getByText(/Custo total por unidade: R\$\s170,00 · Lucro previsto: R\$\s130,00/).waitFor()
  await page.getByRole('button', { name: 'Salvar' }).click()
  await page.getByRole('heading', { name: 'Bicicleta Monark' }).waitFor()
  await page.getByText(/Aquisição R\$\s150,00 \+ preparação R\$\s20,00/).waitFor()
  t = await text(page)
  assert.match(t, /Custo total por unidade\s+R\$\s170,00/)
  assert.match(t, /Lucro previsto por unidade\s+R\$\s130,00/)
  step('mercadoria cadastrada com gasto de preparação: custo 150 + 20 = 170, lucro previsto 130')
  await page.getByRole('button', { name: 'Acrescentar custo' }).first().click()
  const costDialog = page.getByRole('dialog')
  await costDialog.getByLabel('Valor').fill('30')
  await costDialog.getByLabel('Descrição').fill('Pneus novos')
  await costDialog.getByText(/Novo custo por unidade: R\$\s200,00 · Lucro previsto: R\$\s100,00/).waitFor()
  await costDialog.getByRole('button', { name: 'Acrescentar' }).click()
  await page.getByText(/Lucro previsto por unidade\s*R\$\s100,00/).waitFor()
  t = await text(page)
  assert.match(t, /Custo total por unidade\s+R\$\s200,00/)
  assert.match(t, /Total R\$\s50,00/)
  step('acréscimo de custo: 150 + 50 = 200, lucro previsto 300 − 200 = 100')
  await shot(page, '08b-acrescimo-custo')
  await page.getByRole('listitem').filter({ hasText: 'Limpeza' }).getByRole('button', { name: 'Desfazer' }).click()
  await page.getByRole('dialog').getByLabel('Motivo').fill('lançado errado')
  await page.getByRole('dialog').getByRole('button', { name: 'Desfazer gasto' }).click()
  await page.getByText(/Custo total por unidade\s*R\$\s180,00/).waitFor()
  assert.match(await text(page), /desfeito em .*\(lançado errado\)/)
  step('estorno do gasto devolve o custo para 180 e mantém o registro no histórico')
  await page.goto(`${BASE}/financeiro?aba=movimentos`)
  await page.getByText('Preparação: Pneus novos').waitFor()
  step('gasto de preparação aparece como saída no financeiro')

  // Cadastro em uma frase (mesmo caminho do áudio; o navegador do teste não tem microfone)
  await page.goto(`${BASE}/estoque/novo`)
  await page.getByRole('textbox', { name: /escreva/i }).fill('Comprei uma bicicleta Caloi, paguei 150, gastei 30 com pneu e quero vender a 300, 400')
  await page.getByRole('button', { name: 'Preencher campos' }).click()
  await page.getByText('Preenchemos os campos abaixo').waitFor()
  assert.equal(await page.getByLabel('Nome').inputValue(), 'Bicicleta Caloi')
  assert.equal(await page.getByLabel('Custo por unidade').inputValue(), '150,00')
  assert.equal(await page.getByLabel('Descrição do gasto 1').inputValue(), 'pneu')
  assert.equal(await page.getByLabel('Valor do gasto 1').inputValue(), '30,00')
  assert.equal(await page.getByLabel('Preço de venda').inputValue(), '400,00')
  assert.match(await page.getByLabel('Observações').inputValue(), /Preço mínimo: R\$\s300,00/)
  await shot(page, '08c-cadastro-por-frase')
  await page.getByRole('button', { name: 'Salvar' }).click()
  await page.getByRole('heading', { name: 'Bicicleta Caloi', exact: true }).waitFor()
  t = await text(page)
  assert.match(t, /Custo total por unidade\s+R\$\s180,00/)
  assert.match(t, /Lucro previsto por unidade\s+R\$\s220,00/)
  step('cadastro por frase: nome, custo 150 + pneu 30, preço 400 e mínimo 300 nas observações')

  // Mobile
  const mobile = await newPage({ width: 390, height: 844 })
  await mobile.goto(`${BASE}/entrar`)
  await mobile.getByLabel('E-mail').fill(`ana+${run}@exemplo.com`)
  await mobile.getByLabel('Senha').fill('senha-segura-123')
  await mobile.getByRole('button', { name: 'Entrar' }).click()
  await mobile.getByRole('heading', { name: 'Início' }).waitFor()
  await shot(mobile, '09-mobile-painel')
  await mobile.getByRole('button', { name: /Novo: vendi/ }).click()
  await shot(mobile, '09b-mobile-novo')
  await mobile.getByRole('dialog').getByRole('button', { name: /Vendi/ }).click()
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
  await mobile.goto(`${BASE}/estoque`)
  await mobile.getByRole('link', { name: 'Vender' }).first().waitFor()
  await shot(mobile, '10b-mobile-estoque')
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'estoque no celular com rolagem horizontal')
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
  await recovery.getByRole('heading', { name: 'Início' }).waitFor()
  const relogin = await newPage()
  await relogin.goto(`${BASE}/entrar`)
  await relogin.getByLabel('E-mail').fill(`ana+${run}@exemplo.com`)
  await relogin.getByLabel('Senha').fill('nova-senha-456')
  await relogin.getByRole('button', { name: 'Entrar' }).click()
  await relogin.getByRole('heading', { name: 'Início' }).waitFor()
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

  // 13. Assinatura (Edge Functions reais em Deno + Asaas falso; tests/e2e/functions.sh)
  const psql = (sql) => execFileSync('psql', ['postgres://postgres:postgres@localhost:5432/briques_e2e', '-qAtc', sql]).toString().trim()
  assert.equal(psql(`select raw_user_meta_data->>'terms_version' from auth.users where email = 'ana+${run}@exemplo.com'`), '2026-12-13')
  assert.equal(psql(`select count(*) from auth.users where email = 'sem-aceite+${run}@exemplo.com'`), '0')
  step('aceite dos termos registrado na conta (versão 2026-12-13)')
  const ana = relogin
  const expected400 = true
  await ana.getByText('14 dias grátis').first().waitFor()
  step('banner de teste grátis com 14 dias')

  await ana.goto(`${BASE}/configuracoes#assinatura`)
  await ana.getByRole('button', { name: /Assinar por R\$ 49,90/ }).click()
  await ana.getByLabel('CPF ou CNPJ do responsável').fill('123.456.789-00')
  await ana.getByRole('button', { name: 'Continuar para pagamento' }).click()
  await ana.getByText('Informe um CPF ou CNPJ válido').waitFor()
  step('CPF inválido recusado pelo servidor')
  await ana.getByLabel('CPF ou CNPJ do responsável').fill('529.982.247-25')
  await ana.getByRole('button', { name: 'Continuar para pagamento' }).click()
  const invoice = ana.getByRole('link', { name: 'Abrir fatura para pagar' })
  await invoice.waitFor()
  const asaas = await (await fetch('http://127.0.0.1:8003/__state')).json()
  // O fake guarda o estado entre execuções: usa o registro mais recente.
  assert.equal(asaas.customers.at(-1).cpfCnpj, '52998224725')
  const subAsaas = asaas.subscriptions.at(-1)
  assert.equal(subAsaas.customer, asaas.customers.at(-1).id)
  assert.equal(subAsaas.value, 49.9)
  assert.equal(subAsaas.cycle, 'MONTHLY')
  assert.equal(await invoice.getAttribute('href'), subAsaas.payments[0].invoiceUrl)
  const trialEnd = psql(`select (trial_ends_at at time zone 'America/Sao_Paulo')::date from business_subscriptions where asaas_subscription_id = '${subAsaas.id}'`)
  assert.equal(subAsaas.nextDueDate, trialEnd, '1ª cobrança deve vencer no fim do teste')
  assert.equal(psql(`select count(*) from information_schema.columns where table_name='business_subscriptions' and column_name ilike '%cpf%'`), '0')
  // Datas exibidas consistentes (fuso de São Paulo): fim do teste = vencimento da 1ª fatura
  const [y, m, d] = trialEnd.split('-')
  await ana.getByText(`Teste grátis até ${d}/${m}/${y}`).waitFor()
  await ana.getByText(`Primeira fatura vence em ${d}/${m}/${y}`).waitFor()
  await shot(ana, '13-assinatura')
  step('assinatura criada no Asaas com vencimento no fim do teste; link da fatura exibido')

  // Teste expirado: modo somente consulta, validado no servidor
  psql(`update business_subscriptions set trial_ends_at = now() - interval '1 day' where asaas_subscription_id = '${subAsaas.id}'`)
  await ana.goto(`${BASE}/estoque`)
  await ana.getByText('Modo somente consulta.').waitFor()
  await ana.getByRole('listitem').first().waitFor()
  assert.equal(await ana.getByRole('link', { name: 'Cadastrar peça' }).count(), 0, 'botões de escrita deveriam sumir')
  assert.equal(await ana.getByRole('link', { name: 'Vender' }).count(), 0, 'Vender deveria sumir em modo consulta')
  assert.equal(await ana.getByRole('button', { name: 'Novo', exact: true }).count(), 0, 'Novo deveria sumir em modo consulta')
  const blocked = await ana.evaluate(async () => {
    const key = Object.keys(localStorage).find((k) => k.includes('auth-token'))
    const token = JSON.parse(localStorage.getItem(key)).access_token
    const biz = localStorage.getItem('briques.business') ?? (await (await fetch('/rest/v1/business_members?select=business_id', { headers: { Authorization: `Bearer ${token}`, apikey: token } })).json())[0].business_id
    const res = await fetch('/rest/v1/rpc/inventory_item_create', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, apikey: token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_business_id: biz, p_data: { name: 'Burlando', quantity: 1 } }),
    })
    return { status: res.status, body: await res.json() }
  })
  assert.equal(blocked.status, 402, JSON.stringify(blocked))
  assert.equal(blocked.body.code, 'PT402', JSON.stringify(blocked))
  await shot(ana, '14-somente-consulta')
  step('teste vencido: interface em modo consulta e escrita recusada pela API (PT402)')

  // Webhook do Asaas
  const hook = (token, body) => fetch(`${BASE}/functions/v1/asaas-webhook`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { 'asaas-access-token': token } : {}) }, body: JSON.stringify(body),
  })
  const evt = { id: `evt_${run}`, event: 'PAYMENT_CONFIRMED', payment: { id: subAsaas.payments[0].id, subscription: subAsaas.id, dueDate: psql(`select current_date`) } }
  assert.equal((await hook(null, evt)).status, 401)
  assert.equal((await hook('token-errado-0123456789abcdef0123', evt)).status, 401)
  const ok = await hook('e2e-webhook-token-0123456789abcdef', evt)
  assert.deepEqual(await ok.json(), { result: 'ok' })
  assert.deepEqual(await (await hook('e2e-webhook-token-0123456789abcdef', evt)).json(), { result: 'duplicate' })
  await ana.goto(`${BASE}/configuracoes#assinatura`)
  await ana.getByText(/Ativa · pago até/).waitFor()
  assert.doesNotMatch(await text(ana), /Modo somente consulta|Teste grátis/)
  step('webhook sem token recusado; pagamento confirmado libera o negócio; reenvio idempotente')

  ana.once('dialog', (d) => d.accept())
  await ana.getByRole('button', { name: 'Cancelar assinatura' }).click()
  await ana.getByText('Assinatura cancelada.').waitFor()
  assert.ok((await (await fetch('http://127.0.0.1:8003/__state')).json()).deleted.includes(subAsaas.id))
  await ana.getByText(/Ativa · pago até .* renovação cancelada/).waitFor()
  step('cancelamento: assinatura removida no Asaas, acesso mantido até o fim do período pago')

  // Recusas esperadas (CPF inválido, RPC bloqueada) geram "Failed to load resource: 400" no console.
  const expectedRefusals = consoleErrors.filter((e) => /status of 40[02]/.test(e))
  assert.ok(expected400 && expectedRefusals.length <= 2, `recusas inesperadas: ${expectedRefusals.length}`)
  const relevant = consoleErrors.filter((e) => !/favicon/.test(e) && !/status of 40[02]/.test(e))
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
