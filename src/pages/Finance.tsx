import { useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { cancelExpense, createExpense, listCostAdditionsInPeriod, listExpenses, listPayments, listPurchases, listSales } from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate, today } from '../lib/dates'
import { errorMessage } from '../lib/errors'
import { centsToDecimal, formatCents, parseMoneyToCents, toCents } from '../lib/money'
import { EXPENSE_LABELS, METHOD_LABELS, type Expense, type ExpenseCategory, type Purchase, type Sale } from '../lib/types'
import { ModuleGate } from '../components/ModuleGate'
import { PeriodPicker, useInvalidateAll, usePeriod } from '../components/ops'
import { ICONS } from '../components/icons'
import { Alert, Badge, Button, EmptyState, ErrorState, Field, Input, LimitNotice, ListCard, ListRow, Loading, Modal, Money, MoneyInput, PageHeader, Select, SignedMoney, Tabs, Textarea } from '../components/ui'

const TABS = [
  { key: 'receber', label: 'A receber' },
  { key: 'pagar', label: 'A pagar' },
  { key: 'movimentos', label: 'Extrato' },
  { key: 'despesas', label: 'Despesas' },
] as const

/** Dinheiro: quem te deve, a quem você deve, o que entrou/saiu e (se ligado) as despesas. */
export function FinancePage() {
  const { modules } = useBusiness()
  const [params, setParams] = useSearchParams()
  const tabs = TABS.filter((t) => t.key !== 'despesas' || modules.expenses)
  const asked = params.get('aba')
  // aba=despesas com o módulo desligado mostra a explicação de como ligar (link antigo /despesas).
  const tab = asked === 'despesas' ? 'despesas' : tabs.find((t) => t.key === asked)?.key ?? 'receber'
  return (
    <div>
      <PageHeader title="Financeiro" subtitle="Quem te deve, a quem você deve e tudo o que entrou e saiu" />
      <Tabs label="Dinheiro" tabs={tabs} value={tab} onChange={(k) => setParams({ aba: k }, { replace: true })} />
      {tab === 'receber' && <OpenBalances kind="sale" />}
      {tab === 'pagar' && <OpenBalances kind="purchase" />}
      {tab === 'movimentos' && <Movements />}
      {tab === 'despesas' && <ModuleGate module="expenses" label="Despesas"><ExpensesPanel /></ModuleGate>}
    </div>
  )
}

function OpenBalances({ kind }: { kind: 'sale' | 'purchase' }) {
  const { business } = useBusiness()
  const q = useQuery({
    queryKey: [kind === 'sale' ? 'sales' : 'purchases', business.id, 'open'],
    queryFn: (): Promise<(Sale | Purchase)[]> => kind === 'sale' ? listSales(business.id, { openOnly: true }) : listPurchases(business.id, { openOnly: true }),
  })
  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const total = q.data.reduce((a, o) => a + toCents(o.balance), 0)
  if (q.data.length === 0) return <EmptyState icon={ICONS.receive} title={kind === 'sale' ? 'Nada a receber' : 'Nada a pagar'} description={kind === 'sale' ? 'Ninguém te deve: todas as vendas estão quitadas.' : 'Você não deve nada: todas as compras estão quitadas.'} />
  return (
    <>
      <div className="mb-4 rounded-2xl bg-white p-4 shadow-card">
        <p className="text-[13px] font-medium text-stone-600">{kind === 'sale' ? 'Total a receber' : 'Total a pagar'}</p>
        <p className={`text-3xl font-bold tracking-tight tabular ${kind === 'sale' ? 'text-amber-700' : 'text-stone-950'}`}>{formatCents(total)}</p>
        <p className="mt-1 text-[13px] text-stone-600">{q.data.length === 1 ? '1 operação em aberto' : `${q.data.length} operações em aberto`}</p>
      </div>
      <ListCard>
        {q.data.map((o) => {
          const date = 'sale_date' in o ? o.sale_date : o.purchase_date
          return (
            <li key={o.id}>
              <ListRow to={`/${kind === 'sale' ? 'vendas' : 'compras'}/${o.id}`} icon={kind === 'sale' ? ICONS.in : ICONS.out} iconTone="warn"
                title={o.contact_name ?? (kind === 'sale' ? 'Comprador não identificado' : 'Fornecedor não identificado')}
                subtitle={<span className="line-clamp-1">{formatDate(date)} · {o.items_summary}</span>}
                right={<><p className="font-semibold text-amber-700"><Money value={o.balance} /></p><p className="text-[13px] text-stone-600">de <Money value={o.total} /></p></>} />
            </li>
          )
        })}
      </ListCard>
      <LimitNotice count={q.data.length} />
    </>
  )
}

function Movements() {
  const { business } = useBusiness()
  const [period, setPeriod] = usePeriod('month')
  const pays = useQuery({ queryKey: ['payments', business.id, period.from, period.to], queryFn: () => listPayments(business.id, period.from, period.to) })
  const exps = useQuery({ queryKey: ['expenses', business.id, period.from, period.to], queryFn: () => listExpenses(business.id, period.from, period.to) })
  const adds = useQuery({ queryKey: ['cost-additions-period', business.id, period.from, period.to], queryFn: () => listCostAdditionsInPeriod(business.id, period.from, period.to) })

  type Row = { id: string; date: string; label: string; amount: string; dir: 'in' | 'out'; voided: boolean; link?: string; detail?: string }
  const rows: Row[] = [
    ...(pays.data ?? []).map((p) => ({
      id: p.id, date: p.paid_on, amount: p.amount, dir: p.direction, voided: p.reversed,
      label: p.direction === 'in' ? 'Recebimento de venda' : 'Pagamento de compra',
      link: p.sale_id ? `/vendas/${p.sale_id}` : `/compras/${p.purchase_id}`,
      detail: [p.method && METHOD_LABELS[p.method], p.reversed && 'desfeito'].filter(Boolean).join(' · '),
    })),
    ...(exps.data ?? []).map((e) => ({
      id: e.id, date: e.expense_date, amount: e.amount, dir: 'out' as const, voided: Boolean(e.cancelled_at),
      label: `Despesa: ${e.description}`, link: '/dinheiro?aba=despesas', detail: e.cancelled_at ? 'cancelada' : EXPENSE_LABELS[e.category],
    })),
    ...(adds.data ?? []).map((a) => ({
      id: a.id, date: a.occurred_on, amount: a.amount, dir: 'out' as const, voided: Boolean(a.reversed_at),
      label: `Preparação: ${a.description}`, link: `/estoque/${a.inventory_item_id}`,
      detail: [a.item_name, a.reversed_at && 'desfeito'].filter(Boolean).join(' · '),
    })),
  ].sort((a, b) => b.date.localeCompare(a.date))
  const active = rows.filter((r) => !r.voided)
  const inC = active.filter((r) => r.dir === 'in').reduce((a, r) => a + toCents(r.amount), 0)
  const outC = active.filter((r) => r.dir === 'out').reduce((a, r) => a + toCents(r.amount), 0)

  return (
    <>
      <div className="mb-4"><PeriodPicker value={period} onChange={setPeriod} /></div>
      {(pays.isLoading || exps.isLoading || adds.isLoading) && <Loading />}
      {(pays.error || exps.error || adds.error) && <ErrorState error={pays.error ?? exps.error ?? adds.error} onRetry={() => { pays.refetch(); exps.refetch(); adds.refetch() }} />}
      {pays.data && exps.data && adds.data && (
        <>
          <div className="mb-4 rounded-2xl bg-white p-4 shadow-card">
            <p className="text-[13px] font-medium text-stone-600">Saldo do período</p>
            <SignedMoney cents={inC - outC} className="text-3xl font-bold tracking-tight" />
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-stone-100 pt-3 text-sm">
              <p><span className="block text-[13px] text-stone-600">Entradas</span><span className="font-semibold text-brand-700 tabular">+ {formatCents(inC)}</span></p>
              <p><span className="block text-[13px] text-stone-600">Saídas</span><span className="font-semibold text-red-600 tabular">− {formatCents(outC)}</span></p>
            </div>
          </div>
          {rows.length === 0 ? <EmptyState icon={ICONS.money} title="Nenhuma entrada ou saída no período" /> : (
            <ListCard>
              {rows.map((r) => (
                <li key={r.id}>
                  <ListRow to={r.link} icon={r.dir === 'in' ? ICONS.in : ICONS.out} iconTone={r.dir === 'in' ? 'in' : 'out'} muted={r.voided}
                    title={r.label} subtitle={<>{formatDate(r.date)}{r.detail && ` · ${r.detail}`}</>}
                    right={<span className={`font-semibold tabular ${r.voided ? 'text-stone-400 line-through' : r.dir === 'in' ? 'text-brand-700' : 'text-stone-900'}`}>{r.dir === 'in' ? '+' : '−'} {formatCents(toCents(r.amount))}</span>} />
                </li>
              ))}
            </ListCard>
          )}
        </>
      )}
    </>
  )
}

function ExpensesPanel() {
  const { business, canOperate } = useBusiness()
  const [period, setPeriod] = usePeriod('month')
  const [adding, setAdding] = useState(false)
  const [cancelling, setCancelling] = useState<Expense | null>(null)
  const q = useQuery({ queryKey: ['expenses', business.id, period.from, period.to], queryFn: () => listExpenses(business.id, period.from, period.to) })
  const total = (q.data ?? []).filter((e) => !e.cancelled_at).reduce((a, e) => a + toCents(e.amount), 0)

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <PeriodPicker value={period} onChange={setPeriod} />
          {q.data && <p className="text-sm text-stone-700">Total no período: <strong className="tabular">{formatCents(total)}</strong></p>}
        </div>
        {canOperate && <Button onClick={() => setAdding(true)}>Registrar despesa</Button>}
      </div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data?.length === 0 && <EmptyState icon={ICONS.receive} title="Nenhuma despesa no período" description="Registre gastos como combustível, frete, manutenção e divulgação. O custo das mercadorias compradas não entra aqui." />}
      {q.data && q.data.length > 0 && (
        <ListCard>
          {q.data.map((e) => (
            <li key={e.id}>
              <ListRow icon={ICONS.out} iconTone="out" muted={Boolean(e.cancelled_at)} title={e.description}
                subtitle={<>{formatDate(e.expense_date)} · {EXPENSE_LABELS[e.category]}{e.cancelled_at && <> · <Badge tone="red">Cancelada</Badge>{e.cancel_reason && ` ${e.cancel_reason}`}</>}</>}
                right={<div className="flex items-center gap-1">
                  <Money value={e.amount} className={e.cancelled_at ? 'text-stone-400 line-through' : 'font-semibold'} />
                  {canOperate && !e.cancelled_at && <Button variant="ghost" className="min-h-9 px-2 text-xs text-red-700" onClick={() => setCancelling(e)}>Cancelar</Button>}
                </div>} />
            </li>
          ))}
        </ListCard>
      )}
      {q.data && <LimitNotice count={q.data.length} />}
      {adding && <ExpenseModal onClose={() => setAdding(false)} />}
      {cancelling && <CancelExpenseModal expense={cancelling} onClose={() => setCancelling(null)} />}
    </div>
  )
}

function ExpenseModal({ onClose }: { onClose: () => void }) {
  const { business } = useBusiness()
  const invalidate = useInvalidateAll()
  const [form, setForm] = useState({ description: '', amount: '', expense_date: today(), category: 'other' as ExpenseCategory, notes: '' })
  const [error, setError] = useState<string>()
  const mutation = useMutation({
    mutationFn: (amount: string) => createExpense(business.id, { ...form, description: form.description.trim(), amount, notes: form.notes || null }),
    onSuccess: () => { invalidate(); onClose() },
  })
  function submit(e: FormEvent) {
    e.preventDefault()
    const cents = parseMoneyToCents(form.amount)
    if (!form.description.trim()) return setError('Informe a descrição.')
    if (cents == null || cents <= 0) return setError('Informe um valor maior que zero.')
    setError(undefined)
    mutation.mutate(centsToDecimal(cents))
  }
  return (
    <Modal open onClose={onClose} title="Registrar despesa">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Descrição">{(id) => <Input id={id} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={200} placeholder="Ex.: Gasolina para buscar mercadoria" autoFocus />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valor">{(id) => <MoneyInput id={id} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />}</Field>
          <Field label="Data">{(id) => <Input id={id} type="date" value={form.expense_date} onChange={(e) => setForm({ ...form, expense_date: e.target.value })} />}</Field>
        </div>
        <Field label="Categoria">{(id) => (
          <Select id={id} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as ExpenseCategory })}>
            {(Object.keys(EXPENSE_LABELS) as ExpenseCategory[]).map((c) => <option key={c} value={c}>{EXPENSE_LABELS[c]}</option>)}
          </Select>
        )}</Field>
        <Field label="Observação" optional>{(id) => <Textarea id={id} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={2000} />}</Field>
        {(error || mutation.error) && <Alert>{error ?? errorMessage(mutation.error)}</Alert>}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={mutation.isPending}>Salvar</Button>
        </div>
      </form>
    </Modal>
  )
}

function CancelExpenseModal({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  const invalidate = useInvalidateAll()
  const [reason, setReason] = useState('')
  const mutation = useMutation({ mutationFn: () => cancelExpense(expense.id, reason), onSuccess: () => { invalidate(); onClose() } })
  return (
    <Modal open onClose={onClose} title="Cancelar despesa">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-stone-600">"{expense.description}" (<Money value={expense.amount} />) continuará no histórico como cancelada e deixará de contar nos resultados.</p>
        <Field label="Motivo" optional>{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}</Field>
        {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button variant="ghost" onClick={onClose}>Voltar</Button>
          <Button variant="danger" loading={mutation.isPending} onClick={() => mutation.mutate()}>Cancelar despesa</Button>
        </div>
      </div>
    </Modal>
  )
}
