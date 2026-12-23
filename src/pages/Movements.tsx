import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { listPurchases, listSales } from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate } from '../lib/dates'
import { toCents } from '../lib/money'
import type { OperationStatus } from '../lib/types'
import { StatusBadge } from '../components/ops'
import { ICONS } from '../components/icons'
import { EmptyState, ErrorState, LimitNotice, LinkButton, ListCard, ListRow, Loading, Money, PageHeader, Tabs } from '../components/ui'

const TABS = [
  { key: 'todas', label: 'Todas' },
  { key: 'vendas', label: 'Vendas' },
  { key: 'compras', label: 'Compras' },
] as const
type TabKey = typeof TABS[number]['key']

interface Row {
  id: string; kind: 'sale' | 'purchase'; date: string; created_at: string; total: string; balance: string
  status: OperationStatus; contact_name: string | null; items_summary: string | null
}

/** Compras e vendas numa linha do tempo só: o que entrou e o que saiu do estoque. */
export function MovementsPage() {
  const { business, canOperate } = useBusiness()
  const [params, setParams] = useSearchParams()
  const tab: TabKey = TABS.find((t) => t.key === params.get('tipo'))?.key ?? 'todas'
  const sales = useQuery({ queryKey: ['sales', business.id], queryFn: () => listSales(business.id) })
  const purchases = useQuery({ queryKey: ['purchases', business.id], queryFn: () => listPurchases(business.id) })

  const rows = useMemo<Row[]>(() => {
    const s: Row[] = (sales.data ?? []).map((x) => ({ ...x, kind: 'sale', date: x.sale_date }))
    const p: Row[] = (purchases.data ?? []).map((x) => ({ ...x, kind: 'purchase', date: x.purchase_date }))
    return [...s, ...p].sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
  }, [sales.data, purchases.data])
  const visible = rows.filter((r) => tab === 'todas' || (tab === 'vendas' ? r.kind === 'sale' : r.kind === 'purchase'))
  const counts = { todas: rows.length, vendas: sales.data?.length ?? 0, compras: purchases.data?.length ?? 0 }
  const loading = sales.isLoading || purchases.isLoading
  const error = sales.error ?? purchases.error
  const ready = Boolean(sales.data && purchases.data)

  return (
    <div>
      <PageHeader title="Compras e vendas" subtitle="Tudo o que você comprou e vendeu"
        actions={canOperate && <>
          <LinkButton to="/compras/nova" variant="secondary">Comprei</LinkButton>
          <LinkButton to="/vendas/nova">Vendi</LinkButton>
        </>} />
      <Tabs label="Tipo de movimentação" tabs={TABS.map((t) => ({ ...t, count: ready ? counts[t.key] : undefined }))} value={tab}
        onChange={(k) => setParams(k === 'todas' ? {} : { tipo: k }, { replace: true })} />
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={() => { sales.refetch(); purchases.refetch() }} />}
      {ready && visible.length === 0 && (
        <EmptyState icon={ICONS.moves}
          title={tab === 'vendas' ? 'Nenhuma venda registrada' : tab === 'compras' ? 'Nenhuma compra registrada' : 'Nada por aqui ainda'}
          description={tab === 'compras' ? 'Registre o que você comprou para revender: as peças entram no estoque com o custo pago.'
            : 'Quando vender algo do estoque, registre aqui. O estoque baixa sozinho e o lucro aparece na hora.'}
          action={canOperate && <div className="flex justify-center gap-2">
            {tab !== 'vendas' && <LinkButton to="/compras/nova" variant="secondary">Comprei</LinkButton>}
            {tab !== 'compras' && <LinkButton to="/vendas/nova">Vendi</LinkButton>}
          </div>} />
      )}
      {visible.length > 0 && (
        <ListCard>
          {visible.map((r) => <MovementRow key={`${r.kind}-${r.id}`} row={r} />)}
        </ListCard>
      )}
      {ready && <LimitNotice count={Math.max(counts.vendas, counts.compras)} />}
    </div>
  )
}

function MovementRow({ row: r }: { row: Row }) {
  const sale = r.kind === 'sale'
  const cancelled = r.status === 'cancelled'
  const open = r.status === 'confirmed' && toCents(r.balance) > 0
  return (
    <li className="min-w-0">
      <ListRow to={sale ? `/vendas/${r.id}` : `/compras/${r.id}`} icon={sale ? ICONS.in : ICONS.out} iconTone={sale ? 'in' : 'out'} muted={cancelled}
        title={r.items_summary || (sale ? 'Venda' : 'Compra')}
        subtitle={`${sale ? 'Venda' : 'Compra'} · ${formatDate(r.date)}${r.contact_name ? ` · ${r.contact_name}` : ''}`}
        right={<>
          <p className={`font-semibold tabular ${cancelled ? 'text-stone-400 line-through' : sale ? 'text-brand-700' : 'text-stone-900'}`}>
            {sale ? '+' : '−'} <Money value={r.total} />
          </p>
          <div className="mt-0.5 flex items-center justify-end gap-1">
            {open && <span className="text-[13px] font-medium text-amber-700">falta <Money value={r.balance} /></span>}
            {(cancelled || r.status === 'draft') && <StatusBadge status={r.status} balance={r.balance} />}
          </div>
        </>} />
    </li>
  )
}
