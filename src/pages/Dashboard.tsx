import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { getSummary, listInventory, listRecentActivity, type Activity } from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate, today } from '../lib/dates'
import { daysInStock, isStale, salePrice, STALE_DAYS } from '../lib/inventory'
import { formatMoney, toCents } from '../lib/money'
import { PeriodPicker, StatusBadge, usePeriod } from '../components/ops'
import { Card, ErrorState, LinkButton, Loading, Money, PageHeader, Stat } from '../components/ui'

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
  const isEmpty = s != null && s.sales_count === 0 && s.purchases_count === 0 && s.stock_units === 0 && toCents(s.receivable) === 0

  return (
    <div>
      <PageHeader title="Início" subtitle={`${formatDate(period.from)} a ${formatDate(period.to)}`} />
      <div className="mb-5"><PeriodPicker value={period} onChange={setPeriod} /></div>

      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {s && (
        <div className="flex flex-col gap-6">
          {canOperate && isEmpty && <FirstSteps />}
          <section aria-label="Resumo">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label={showExpenses ? 'Resultado' : 'Lucro'} value={formatMoney(s.operating_result)}
                tone={toCents(s.operating_result) >= 0 ? 'positive' : 'negative'}
                hint={`${s.sales_count} venda(s) no período${s.unknown_cost_items > 0 ? ` · ${s.unknown_cost_items} item(ns) sem custo` : ''}`} />
              <Link to="/estoque" className="block rounded-xl focus-visible:outline-2 focus-visible:outline-brand-600 hover:ring-2 hover:ring-brand-600/20">
                <Stat label="Dinheiro em estoque" value={formatMoney(s.stock_value)}
                  hint={s.stock_lots === 0 ? 'Nenhuma peça disponível'
                    : s.stock_unpriced_lots === s.stock_lots ? 'Defina preços para ver quanto pode virar'
                    : `Pode virar ${formatMoney(s.stock_potential)}${s.stock_unpriced_lots > 0 ? ` (${s.stock_unpriced_lots} sem preço)` : ''}`} />
              </Link>
              <Link to="/financeiro?aba=receber" className="block rounded-xl focus-visible:outline-2 focus-visible:outline-brand-600 hover:ring-2 hover:ring-brand-600/20"><Stat label="A receber" value={formatMoney(s.receivable)} hint={`${s.receivable_count} venda(s) em aberto`} /></Link>
              <Link to="/financeiro?aba=pagar" className="block rounded-xl focus-visible:outline-2 focus-visible:outline-brand-600 hover:ring-2 hover:ring-brand-600/20"><Stat label="A pagar" value={formatMoney(s.payable)} hint={`${s.payable_count} compra(s) em aberto`} /></Link>
            </div>
            {s.stock_unknown_cost_lots > 0 && <p className="mt-2 text-xs text-stone-500">{s.stock_unknown_cost_lots} peça(s) em estoque sem custo informado não entram no dinheiro em estoque.</p>}
          </section>

          {!isEmpty && (
            <div className="grid gap-6 md:grid-cols-2">
              <StalePieces />
              <RecentActivity />
            </div>
          )}

          <details className="group rounded-xl border border-stone-200 bg-white">
            <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-stone-700 marker:hidden">
              <span className="inline-block transition-transform group-open:rotate-90" aria-hidden>›</span> Detalhes do período
            </summary>
            <div className="grid grid-cols-2 gap-3 px-4 pb-4 md:grid-cols-4">
              <Stat label="Vendido" value={formatMoney(s.sales_total)} hint={`${s.sales_count} venda(s)`} />
              <Stat label="Recebido" value={formatMoney(s.received)} hint="Dinheiro que entrou" />
              <Stat label="Comprado" value={formatMoney(s.purchases_total)} hint={`${s.purchases_count} compra(s)`} />
              <Stat label="Pago" value={formatMoney(s.paid)} hint="Pagamentos de compras" />
              <Stat label="Custo do que foi vendido" value={formatMoney(s.cogs)} hint="Aquisição + preparação das peças vendidas" />
              <Stat label="Gastos de preparação" value={formatMoney(s.cost_additions_total)} hint="Saíram do caixa; viram custo quando a peça vender" />
              {showExpenses && <Stat label="Despesas" value={formatMoney(s.expenses_total)} />}
              {showExpenses && <Stat label="Margem bruta" value={formatMoney(s.gross_margin)} hint="Vendas − custo das mercadorias" />}
            </div>
            <p className="px-4 pb-4 text-xs text-stone-500">
              {showExpenses ? 'Resultado = vendas − custo das mercadorias vendidas − despesas.' : 'Lucro = vendas − custo das mercadorias vendidas.'} Estimativa operacional pela data da venda; não substitui a apuração contábil.
            </p>
          </details>
        </div>
      )}
    </div>
  )
}

function StalePieces() {
  const { business } = useBusiness()
  const q = useQuery({ queryKey: ['inventory', business.id, 'available'], queryFn: () => listInventory(business.id, { onlyAvailable: true }) })
  const now = today()
  const stale = (q.data ?? []).filter((i) => isStale(i, now)).sort((a, b) => a.acquired_on.localeCompare(b.acquired_on))
  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-semibold">Peças paradas</h2>
        {stale.length > 0 && <Link to="/estoque?filtro=paradas" className="text-sm text-brand-700 hover:underline">Ver todas ({stale.length})</Link>}
      </div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && stale.length === 0 && <p className="text-sm text-stone-500">Nenhuma peça há mais de {STALE_DAYS} dias no estoque. 👏</p>}
      {stale.length > 0 && (
        <ul className="divide-y divide-stone-100">
          {stale.slice(0, 5).map((i) => (
            <li key={i.id}>
              <Link to={`/estoque/${i.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-brand-800">
                <span className="min-w-0 truncate">{i.name}</span>
                <span className="shrink-0 text-right">
                  <span className="block text-xs font-medium text-amber-700">{daysInStock(i.acquired_on, now)} dias</span>
                  {salePrice(i) && <span className="block text-xs text-stone-500"><Money value={salePrice(i)} /></span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function RecentActivity() {
  const { business } = useBusiness()
  const q = useQuery({ queryKey: ['activity', business.id], queryFn: () => listRecentActivity(business.id) })
  const label = (a: Activity) => a.items_summary ?? (a.kind === 'sale' ? 'Venda' : 'Compra')
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Últimas movimentações</h2>
      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && q.data.length === 0 && <p className="text-sm text-stone-500">Nenhuma compra ou venda ainda.</p>}
      {q.data && q.data.length > 0 && (
        <ul className="divide-y divide-stone-100">
          {q.data.map((a) => (
            <li key={`${a.kind}-${a.id}`}>
              <Link to={a.kind === 'sale' ? `/vendas/${a.id}` : `/compras/${a.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-brand-800">
                <span className="min-w-0">
                  <span className="block truncate">{a.kind === 'sale' ? 'Vendi' : 'Comprei'}: {label(a)}</span>
                  <span className="block text-xs text-stone-500">{formatDate(a.date)}{a.contact_name && ` · ${a.contact_name}`}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className={`font-medium tabular ${a.status === 'cancelled' ? 'text-stone-400 line-through' : a.kind === 'sale' ? 'text-emerald-700' : 'text-stone-800'}`}>
                    {a.kind === 'sale' ? '+' : '−'} <Money value={a.total} />
                  </span>
                  {(a.status === 'cancelled' || toCents(a.balance) > 0) && <StatusBadge status={a.status} balance={a.balance} />}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/** Mostrado enquanto o negócio ainda está vazio: o caminho mais curto até a primeira venda. */
function FirstSteps() {
  return (
    <section aria-labelledby="h-comece" className="rounded-xl border border-brand-600/30 bg-brand-50 p-4">
      <h2 id="h-comece" className="font-semibold text-brand-800">Comece por aqui</h2>
      <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-sm text-stone-700">
        <li><b>Registre o que você comprou</b> — o custo de cada mercadoria fica guardado para calcular o lucro.</li>
        <li>Já tem peças para vender? <b>Cadastre no estoque</b> — dá para falar: “comprei uma bicicleta, paguei 150…”.</li>
        <li><b>Registre cada venda</b> — o estoque baixa sozinho e você vê o lucro e quem ainda te deve.</li>
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <LinkButton to="/compras/nova">Registrar compra</LinkButton>
        <LinkButton to="/estoque/novo" variant="secondary">Cadastrar peça</LinkButton>
      </div>
    </section>
  )
}
