import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { getSummary, listInventory, listRecentActivity, type Activity } from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate, PERIOD_LABELS, today } from '../lib/dates'
import { daysInStock, isStale, salePrice, STALE_DAYS } from '../lib/inventory'
import { formatCents, formatMoney, toCents } from '../lib/money'
import { Secret, usePrivacy } from '../lib/privacy'
import { plural } from '../lib/text'
import type { Summary } from '../lib/types'
import { ICONS, Icon } from '../components/icons'
import { PeriodPicker, StatusBadge, usePeriod, type Period } from '../components/ops'
import { ErrorState, LinkButton, ListCard, ListRow, Loading, Money, SectionTitle, Stat } from '../components/ui'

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
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-stone-950">Início</h1>
        <PeriodPicker value={period} onChange={setPeriod} />
      </div>

      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {s && (
        <div className="flex flex-col gap-5">
          <Hero s={s} period={period} showExpenses={showExpenses} />
          {canOperate && <QuickActions />}
          {canOperate && isEmpty && <FirstSteps />}

          <section aria-label="Resumo" className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <Link to="/dinheiro?aba=receber" className="block rounded-2xl transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-brand-600">
              <Stat label="A receber" icon={ICONS.in} value={<Secret>{formatMoney(s.receivable)}</Secret>} tone={toCents(s.receivable) > 0 ? 'warning' : undefined}
                hint={s.receivable_count === 0 ? 'Ninguém te deve' : `${plural(s.receivable_count, 'venda', 'vendas')} em aberto`} />
            </Link>
            <Link to="/dinheiro?aba=pagar" className="block rounded-2xl transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-brand-600">
              <Stat label="A pagar" icon={ICONS.out} value={<Secret>{formatMoney(s.payable)}</Secret>}
                hint={s.payable_count === 0 ? 'Nada em aberto' : `${plural(s.payable_count, 'compra', 'compras')} em aberto`} />
            </Link>
            <Link to="/estoque" className="col-span-2 block rounded-2xl transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-brand-600 md:col-span-1">
              <Stat label="Dinheiro em estoque" icon={ICONS.box} value={<Secret>{formatMoney(s.stock_value)}</Secret>}
                hint={s.stock_lots === 0 ? 'Nenhuma peça disponível'
                  : s.stock_unpriced_lots === s.stock_lots ? 'Defina preços para ver quanto pode virar'
                  : <>Pode virar <b className="font-semibold text-brand-700"><Secret>{formatMoney(s.stock_potential)}</Secret></b>{s.stock_unpriced_lots > 0 && ` (${plural(s.stock_unpriced_lots, 'peça', 'peças')} sem preço)`}</>} />
            </Link>
          </section>
          {s.stock_unknown_cost_lots > 0 && (
            <p className="-mt-2 text-[13px] text-stone-600">{plural(s.stock_unknown_cost_lots, 'peça', 'peças')} sem custo informado não {s.stock_unknown_cost_lots === 1 ? 'entra' : 'entram'} no dinheiro em estoque.</p>
          )}

          {!isEmpty && (
            <>
              <RecentActivity />
              <StalePieces />
            </>
          )}

          <PeriodDetails s={s} showExpenses={showExpenses} />
        </div>
      )}
    </div>
  )
}

/** Cartão principal: o número que importa (lucro) e a diferença para o dinheiro investido. */
function Hero({ s, period, showExpenses }: { s: Summary; period: Period; showExpenses: boolean }) {
  const { hidden, toggle } = usePrivacy()
  const result = toCents(s.operating_result)
  const invested = toCents(s.purchases_total) + toCents(s.cost_additions_total)
  const when = period.key === 'custom' ? `${formatDate(period.from)} a ${formatDate(period.to)}` : PERIOD_LABELS[period.key]
  return (
    <section aria-label="Resultado do período" className="hero-surface relative overflow-hidden rounded-3xl p-5 text-white shadow-float">
      <p className="text-[13px] font-medium text-white/70">{when}</p>
      <div className="mt-1 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-white/90">{showExpenses ? 'Resultado' : 'Lucro'}</h2>
        <button type="button" onClick={toggle} aria-pressed={hidden} aria-label={hidden ? 'Mostrar valores' : 'Esconder valores'}
          className="grid size-9 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 active:scale-95">
          <Icon d={hidden ? ICONS.eyeOff : ICONS.eye} className="size-[18px]" />
        </button>
      </div>
      <p className={`mt-0.5 text-4xl font-bold tracking-tight tabular ${result < 0 ? 'text-red-200' : 'text-white'}`}>
        <Secret>{formatCents(result)}</Secret>
      </p>
      <p className="mt-2 max-w-sm text-[13px] leading-snug text-white/75">
        {s.sales_count === 0
          ? invested > 0 ? <>Você investiu <b className="font-semibold text-white"><Secret>{formatCents(invested)}</Secret></b>. O lucro aparece quando vender.</> : 'O lucro aparece aqui quando você vender.'
          : <>{plural(s.sales_count, 'venda', 'vendas')} · {showExpenses ? 'vendas − custo das peças − despesas' : 'preço de venda − custo das peças vendidas'}</>}
        {s.unknown_cost_items > 0 && <> · {plural(s.unknown_cost_items, 'item', 'itens')} sem custo</>}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-4">
        <div><p className="text-[13px] text-white/70">Vendido</p><p className="text-lg font-semibold tabular"><Secret>{formatMoney(s.sales_total)}</Secret></p></div>
        <div><p className="text-[13px] text-white/70">Investido</p><p className="text-lg font-semibold tabular"><Secret>{formatCents(invested)}</Secret></p></div>
      </div>
    </section>
  )
}

/** Atalhos redondos, como "Pix / Pagar / Transferir" nos bancos. */
function QuickActions() {
  const actions = [
    { to: '/vendas/nova', label: 'Vendi', icon: ICONS.cart },
    { to: '/compras/nova', label: 'Comprei', icon: ICONS.bag },
    { to: '/estoque/novo', label: 'Nova peça', icon: ICONS.box },
    { to: '/dinheiro?aba=receber', label: 'Receber', icon: ICONS.receive },
  ]
  return (
    <nav aria-label="Atalhos" className="grid grid-cols-4 gap-2 lg:hidden">
      {actions.map((a) => (
        <Link key={a.to} to={a.to} className="group flex flex-col items-center gap-1.5 rounded-2xl py-1 text-center text-[13px] font-semibold text-stone-800">
          <span className="grid size-14 place-items-center rounded-2xl bg-white text-brand-700 shadow-card transition group-hover:bg-brand-50 group-active:scale-95">
            <Icon d={a.icon} className="size-6" />
          </span>
          {a.label}
        </Link>
      ))}
    </nav>
  )
}

function PeriodDetails({ s, showExpenses }: { s: Summary; showExpenses: boolean }) {
  return (
    <details className="group rounded-2xl bg-white shadow-card">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3.5 text-sm font-semibold text-stone-800 marker:hidden">
        Detalhes do período
        <Icon d={ICONS.chevron} className="size-4 text-stone-400 transition-transform group-open:rotate-90" />
      </summary>
      <div className="grid grid-cols-2 gap-3 px-4 pb-4 md:grid-cols-4">
        <Stat label="Recebido" value={formatMoney(s.received)} hint="Dinheiro que entrou" />
        <Stat label="Comprado" value={formatMoney(s.purchases_total)} hint={plural(s.purchases_count, 'compra', 'compras', 'nenhuma compra')} />
        <Stat label="Pago" value={formatMoney(s.paid)} hint="Pagamentos de compras" />
        <Stat label="Custo das peças vendidas" value={formatMoney(s.cogs)} hint="Quanto você pagou + preparação" />
        <Stat label="Gastos de preparação" value={formatMoney(s.cost_additions_total)} hint="Viram custo quando a peça vender" />
        {showExpenses && <Stat label="Despesas" value={formatMoney(s.expenses_total)} />}
        {showExpenses && <Stat label="Ganho nas vendas" value={formatMoney(s.gross_margin)} hint="Vendas − custo das peças" />}
      </div>
      <p className="px-4 pb-4 text-[13px] text-stone-600">
        {showExpenses ? 'Resultado = vendas − custo das peças vendidas − despesas.' : 'Lucro = vendas − custo das peças vendidas.'} Estimativa pela data da venda; não substitui a contabilidade.
      </p>
    </details>
  )
}

/** Só aparece quando existe peça parada: uma conta nova não vê um cartão vazio. */
function StalePieces() {
  const { business } = useBusiness()
  const q = useQuery({ queryKey: ['inventory', business.id, 'available'], queryFn: () => listInventory(business.id, { onlyAvailable: true }) })
  const now = today()
  const stale = (q.data ?? []).filter((i) => isStale(i, now)).sort((a, b) => a.acquired_on.localeCompare(b.acquired_on))
  if (stale.length === 0) return null
  return (
    <section>
      <SectionTitle action={<Link to="/estoque?filtro=paradas" className="text-sm font-semibold text-brand-700 hover:underline">Ver todas ({stale.length})</Link>}>
        Paradas há mais de {STALE_DAYS} dias
      </SectionTitle>
      <ListCard>
        {stale.slice(0, 5).map((i) => (
          <li key={i.id}>
            <ListRow to={`/estoque/${i.id}`} icon={ICONS.clock} iconTone="warn" title={i.name}
              subtitle={<span className="font-medium text-amber-700">{daysInStock(i.acquired_on, now)} dias no estoque</span>}
              right={salePrice(i) && <Money value={salePrice(i)} className="text-sm font-semibold" />} />
          </li>
        ))}
      </ListCard>
    </section>
  )
}

function RecentActivity() {
  const { business } = useBusiness()
  const q = useQuery({ queryKey: ['activity', business.id], queryFn: () => listRecentActivity(business.id) })
  const label = (a: Activity) => a.items_summary ?? (a.kind === 'sale' ? 'Venda' : 'Compra')
  return (
    <section>
      <SectionTitle action={<Link to="/movimentacoes" className="text-sm font-semibold text-brand-700 hover:underline">Ver tudo</Link>}>Últimas movimentações</SectionTitle>
      {q.isLoading && <Loading rows={2} />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && q.data.length === 0 && <p className="rounded-2xl bg-white p-4 text-sm text-stone-600 shadow-card">Nenhuma compra ou venda ainda.</p>}
      {q.data && q.data.length > 0 && (
        <ListCard>
          {q.data.map((a) => {
            const sale = a.kind === 'sale'
            const cancelled = a.status === 'cancelled'
            return (
              <li key={`${a.kind}-${a.id}`}>
                <ListRow to={sale ? `/vendas/${a.id}` : `/compras/${a.id}`} icon={sale ? ICONS.in : ICONS.out} iconTone={sale ? 'in' : 'out'} muted={cancelled}
                  title={`${sale ? 'Vendi' : 'Comprei'}: ${label(a)}`}
                  subtitle={<>{formatDate(a.date)}{a.contact_name && ` · ${a.contact_name}`}</>}
                  right={<>
                    <p className={`font-semibold tabular ${cancelled ? 'text-stone-400 line-through' : sale ? 'text-brand-700' : 'text-stone-900'}`}>
                      {sale ? '+' : '−'} <Secret><Money value={a.total} /></Secret>
                    </p>
                    {(cancelled || toCents(a.balance) > 0) && <div className="mt-0.5"><StatusBadge status={a.status} balance={a.balance} /></div>}
                  </>} />
              </li>
            )
          })}
        </ListCard>
      )}
    </section>
  )
}

/** Mostrado enquanto o negócio ainda está vazio: o caminho mais curto até a primeira venda. */
function FirstSteps() {
  const steps = [
    { title: 'Registre o que você comprou', desc: 'O custo de cada peça fica guardado para calcular o lucro.' },
    { title: 'Ou cadastre as peças que já tem', desc: 'Dá para falar: “comprei uma bicicleta, paguei 150…”.' },
    { title: 'Registre cada venda', desc: 'O estoque baixa sozinho e você vê o lucro e quem te deve.' },
  ]
  return (
    <section aria-labelledby="h-comece" className="rounded-2xl bg-white p-4 shadow-card">
      <h2 id="h-comece" className="font-bold text-stone-950">Comece por aqui</h2>
      <ol className="mt-3 flex flex-col gap-3">
        {steps.map((st, i) => (
          <li key={st.title} className="flex gap-3">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-bold text-brand-700">{i + 1}</span>
            <span className="text-sm"><b className="block font-semibold text-stone-900">{st.title}</b><span className="text-stone-600">{st.desc}</span></span>
          </li>
        ))}
      </ol>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <LinkButton to="/compras/nova">Registrar compra</LinkButton>
        <LinkButton to="/estoque/novo" variant="secondary">Cadastrar peça</LinkButton>
      </div>
    </section>
  )
}
