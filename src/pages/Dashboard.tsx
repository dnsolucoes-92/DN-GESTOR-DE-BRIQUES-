import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { getSummary } from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate } from '../lib/dates'
import { formatMoney, toCents } from '../lib/money'
import { PeriodPicker, usePeriod } from '../components/ops'
import { ErrorState, LinkButton, Loading, PageHeader, Stat } from '../components/ui'

export function DashboardPage() {
  const { business, canOperate, modules } = useBusiness()
  const [period, setPeriod] = usePeriod('month')
  const q = useQuery({
    queryKey: ['summary', business.id, period.from, period.to],
    queryFn: () => getSummary(business.id, period.from, period.to),
  })
  const s = q.data
  // Despesas entram no resultado sempre que existirem, mesmo com o módulo desligado.
  const showExpenses = modules.expenses || (s != null && toCents(s.expenses_total) !== 0)

  return (
    <div>
      <PageHeader
        title="Visão geral"
        subtitle={`${formatDate(period.from)} a ${formatDate(period.to)}`}
        actions={canOperate && <>
          <LinkButton to="/compras/nova" variant="secondary">Registrar compra</LinkButton>
          <LinkButton to="/vendas/nova">Registrar venda</LinkButton>
        </>}
      />
      <div className="mb-5"><PeriodPicker value={period} onChange={setPeriod} /></div>

      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {s && (
        <div className="flex flex-col gap-6">
          {canOperate && s.sales_count === 0 && s.purchases_count === 0 && s.stock_units === 0 && toCents(s.receivable) === 0 && <FirstSteps />}
          <section aria-labelledby="h-periodo">
            <h2 id="h-periodo" className="mb-2 text-sm font-semibold text-stone-600">No período</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Vendido" value={formatMoney(s.sales_total)} hint={`${s.sales_count} venda(s)`} />
              <Stat label="Recebido" value={formatMoney(s.received)} hint="Dinheiro que entrou" />
              <Stat label="Comprado" value={formatMoney(s.purchases_total)} hint={`${s.purchases_count} compra(s)`} />
              <Stat label="Pago" value={formatMoney(s.paid)} hint="Pagamentos de compras" />
              <Stat label="Custo do que foi vendido" value={formatMoney(s.cogs)}
                hint={s.unknown_cost_items > 0 ? `${s.unknown_cost_items} item(ns) sem custo informado` : 'Custo dos lotes vendidos'} />
              {showExpenses && <Stat label="Despesas" value={formatMoney(s.expenses_total)} />}
              <Stat label={showExpenses ? 'Resultado estimado' : 'Lucro estimado'} value={formatMoney(s.operating_result)}
                tone={toCents(s.operating_result) >= 0 ? 'positive' : 'negative'}
                hint={showExpenses ? 'Vendas − custo das mercadorias − despesas' : 'Vendas − custo das mercadorias'} />
              {showExpenses && <Stat label="Margem bruta" value={formatMoney(s.gross_margin)} hint="Vendas − custo das mercadorias" />}
            </div>
          </section>

          <section aria-labelledby="h-agora">
            <h2 id="h-agora" className="mb-2 text-sm font-semibold text-stone-600">Situação atual</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Link to="/financeiro?aba=receber" className="block rounded-xl focus-visible:outline-2 focus-visible:outline-brand-600 hover:ring-2 hover:ring-brand-600/20"><Stat label="A receber" value={formatMoney(s.receivable)} hint={`${s.receivable_count} venda(s) em aberto`} /></Link>
              <Link to="/financeiro?aba=pagar" className="block rounded-xl focus-visible:outline-2 focus-visible:outline-brand-600 hover:ring-2 hover:ring-brand-600/20"><Stat label="A pagar" value={formatMoney(s.payable)} hint={`${s.payable_count} compra(s) em aberto`} /></Link>
              <Link to="/estoque" className="block rounded-xl focus-visible:outline-2 focus-visible:outline-brand-600 hover:ring-2 hover:ring-brand-600/20"><Stat label="Estoque (custo)" value={formatMoney(s.stock_value)}
                hint={s.stock_unknown_cost_lots > 0 ? `${s.stock_unknown_cost_lots} item(ns) sem custo informado` : 'Pago + gastos de preparação no que está disponível'} /></Link>
              <Stat label="Mercadorias disponíveis" value={`${s.stock_units} un.`} hint={s.stock_unpriced_lots > 0 && s.stock_unpriced_lots === s.stock_lots ? 'Defina preços para ver a venda potencial' : `Venda potencial: ${formatMoney(s.stock_potential)}${s.stock_unpriced_lots > 0 ? ` (${s.stock_unpriced_lots} sem preço)` : ''}`} />
            </div>
          </section>

          <p className="text-xs text-stone-500">
            O resultado é uma estimativa operacional (vendas pela data da venda, custo histórico dos lotes vendidos{showExpenses && ' e despesas do período'}). Não substitui a apuração contábil.
          </p>
        </div>
      )}
    </div>
  )
}

/** Mostrado enquanto o negócio ainda está vazio: o caminho mais curto até a primeira venda. */
function FirstSteps() {
  return (
    <section aria-labelledby="h-comece" className="rounded-xl border border-brand-600/30 bg-brand-50 p-4">
      <h2 id="h-comece" className="font-semibold text-brand-800">Comece por aqui</h2>
      <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-sm text-stone-700">
        <li><b>Registre o que você comprou</b> — o custo de cada mercadoria fica guardado para calcular o lucro.</li>
        <li>Já tem mercadoria parada? <b>Cadastre direto no estoque</b>, com ou sem custo.</li>
        <li><b>Registre cada venda</b> — o estoque baixa sozinho e você vê o lucro e quem ainda te deve.</li>
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <LinkButton to="/compras/nova">Registrar compra</LinkButton>
        <LinkButton to="/estoque/novo" variant="secondary">Cadastrar no estoque</LinkButton>
      </div>
    </section>
  )
}
