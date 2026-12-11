import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { listPurchases, listSales } from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate } from '../lib/dates'
import { toCents } from '../lib/money'
import type { OperationStatus } from '../lib/types'
import { StatusBadge } from '../components/ops'
import { EmptyState, ErrorState, LimitNotice, LinkButton, Loading, Money, PageHeader } from '../components/ui'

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
      <PageHeader title="Movimentações" subtitle="Tudo o que você comprou e vendeu"
        actions={canOperate && <>
          <LinkButton to="/compras/nova" variant="secondary">Comprei</LinkButton>
          <LinkButton to="/vendas/nova">Vendi</LinkButton>
        </>} />
      <div role="tablist" aria-label="Tipo de movimentação" className="mb-4 flex gap-1 rounded-lg bg-stone-200/60 p-1">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key}
            onClick={() => setParams(t.key === 'todas' ? {} : { tipo: t.key }, { replace: true })}
            className={`flex-1 rounded-md px-2 py-1.5 text-sm font-medium ${tab === t.key ? 'bg-white shadow-xs' : 'text-stone-600'}`}>
            {t.label}{ready && <span className="ml-1 text-xs text-stone-500 tabular">{counts[t.key]}</span>}
          </button>
        ))}
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={() => { sales.refetch(); purchases.refetch() }} />}
      {ready && visible.length === 0 && (
        <EmptyState
          title={tab === 'vendas' ? 'Nenhuma venda registrada' : tab === 'compras' ? 'Nenhuma compra registrada' : 'Nada por aqui ainda'}
          description={tab === 'compras' ? 'Registre o que você comprou para revender: as peças entram no estoque com o custo pago.'
            : 'Quando vender algo do estoque, registre aqui. O estoque baixa sozinho e o lucro aparece na hora.'}
          action={canOperate && <div className="flex justify-center gap-2">
            {tab !== 'vendas' && <LinkButton to="/compras/nova" variant="secondary">Comprei</LinkButton>}
            {tab !== 'compras' && <LinkButton to="/vendas/nova">Vendi</LinkButton>}
          </div>} />
      )}
      {visible.length > 0 && (
        <ul className="grid gap-2">
          {visible.map((r) => <MovementRow key={`${r.kind}-${r.id}`} row={r} />)}
        </ul>
      )}
      {ready && <LimitNotice count={Math.max(counts.vendas, counts.compras)} />}
    </div>
  )
}

function MovementRow({ row: r }: { row: Row }) {
  const sale = r.kind === 'sale'
  const cancelled = r.status === 'cancelled'
  return (
    <li className="min-w-0">
      <Link to={sale ? `/vendas/${r.id}` : `/compras/${r.id}`}
        className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3 hover:border-stone-300">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold ${sale ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-600'}`}>
            {sale ? '↑' : '↓'}
          </span>
          <div className="min-w-0">
            <p className="line-clamp-2 font-medium break-words">{r.items_summary || (sale ? 'Venda' : 'Compra')}</p>
            <p className="text-xs text-stone-500">{sale ? 'Venda' : 'Compra'} · {formatDate(r.date)}{r.contact_name && ` · ${r.contact_name}`}</p>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className={`font-semibold tabular ${cancelled ? 'text-stone-400 line-through' : sale ? 'text-emerald-700' : 'text-stone-900'}`}>
            {sale ? '+' : '−'} <Money value={r.total} />
          </p>
          <div className="mt-0.5 flex items-center justify-end gap-1">
            {r.status === 'confirmed' && toCents(r.balance) > 0 && <span className="text-xs text-stone-500">falta <Money value={r.balance} /></span>}
            <StatusBadge status={r.status} balance={r.balance} />
          </div>
        </div>
      </Link>
    </li>
  )
}
