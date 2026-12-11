import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { addCost, adjustStock, createCategory, getInventoryItem, listCategories, listCostAdditions, listInventory, listMembers, listMovements, registerInventoryItem, reverseCost, updateInventoryItem } from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate, formatDateTime, today } from '../lib/dates'
import { errorMessage } from '../lib/errors'
import { centsToDecimal, centsToInput, formatCents, parseMoneyToCents, toCents } from '../lib/money'
import { daysInStock, expectedProfitCents, isStale, salePrice, STALE_DAYS } from '../lib/inventory'
import { MOVEMENT_LABELS, type CostAddition, type InventoryItem } from '../lib/types'
import { newClientRef, useInvalidateAll } from '../components/ops'
import { VoiceItemEntry } from '../components/VoiceItemEntry'
import { parsedNotes, type ParsedItem } from '../lib/voice-parse'
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Input, LimitNotice, LinkButton, Loading, Modal, Money, MoneyInput, PageHeader, Select, Textarea } from '../components/ui'

/** Converte um campo de preço opcional; undefined = inválido. */
function optionalMoney(input: string): string | null | undefined {
  if (!input.trim()) return null
  const cents = parseMoneyToCents(input)
  return cents == null ? undefined : centsToDecimal(cents)
}

export function CategorySelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { business, canOperate } = useBusiness()
  const qc = useQueryClient()
  const cats = useQuery({ queryKey: ['categories', business.id], queryFn: () => listCategories(business.id) })
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const create = useMutation({
    mutationFn: () => createCategory(business.id, name.trim()),
    onSuccess: (c) => { qc.invalidateQueries({ queryKey: ['categories'] }); onChange(c.id); setAdding(false); setName('') },
  })
  return (
    <Field label="Categoria" optional error={create.error ? errorMessage(create.error) : undefined}>
      {(id) => adding ? (
        <div className="flex gap-2">
          <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Nova categoria" autoFocus />
          <Button type="button" onClick={() => create.mutate()} loading={create.isPending} disabled={!name.trim()}>OK</Button>
          <Button type="button" variant="ghost" onClick={() => setAdding(false)}>✕</Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="">Sem categoria</option>
            {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          {canOperate && <Button type="button" variant="secondary" className="shrink-0" onClick={() => setAdding(true)}>+ Nova</Button>}
        </div>
      )}
    </Field>
  )
}

const FILTERS = [
  { key: 'disponiveis', label: 'Disponíveis' },
  { key: 'paradas', label: 'Paradas' },
  { key: 'vendidas', label: 'Vendidas' },
] as const
type FilterKey = typeof FILTERS[number]['key']

export function InventoryListPage() {
  const { business, canOperate } = useBusiness()
  const [params, setParams] = useSearchParams()
  const filter: FilterKey = FILTERS.find((f) => f.key === params.get('filtro'))?.key ?? 'disponiveis'
  const [search, setSearch] = useState('')
  const q = useQuery({ queryKey: ['inventory', business.id], queryFn: () => listInventory(business.id) })
  const now = today()

  const counts = useMemo(() => {
    const all = q.data ?? []
    return {
      disponiveis: all.filter((i) => i.quantity_on_hand > 0).length,
      paradas: all.filter((i) => isStale(i, now)).length,
      vendidas: all.filter((i) => i.quantity_on_hand === 0).length,
    }
  }, [q.data, now])

  const items = useMemo(() => {
    const term = search.trim().toLowerCase()
    const list = (q.data ?? []).filter((i) =>
      (filter === 'disponiveis' ? i.quantity_on_hand > 0 : filter === 'paradas' ? isStale(i, now) : i.quantity_on_hand === 0) &&
      (!term || i.name.toLowerCase().includes(term) || i.category_name?.toLowerCase().includes(term)))
    // Paradas: as mais antigas primeiro (as que mais precisam de atenção).
    return filter === 'paradas' ? [...list].sort((a, b) => a.acquired_on.localeCompare(b.acquired_on)) : list
  }, [q.data, search, filter, now])

  const totals = useMemo(() => items.reduce((acc, i) => ({
    units: acc.units + i.quantity_on_hand,
    cost: acc.cost + toCents(i.stock_value),
    potential: acc.potential + toCents(i.potential_value),
  }), { units: 0, cost: 0, potential: 0 }), [items])

  return (
    <div>
      <PageHeader title="Estoque"
        subtitle={q.data && filter !== 'vendidas' && <>{totals.units} unidade(s) · custo {formatCents(totals.cost)}{totals.potential > 0 && <> · pode virar {formatCents(totals.potential)}</>}</>}
        actions={canOperate && <LinkButton to="/estoque/novo">Cadastrar peça</LinkButton>} />
      <div role="tablist" aria-label="Filtro do estoque" className="mb-3 flex gap-1 rounded-lg bg-stone-200/60 p-1">
        {FILTERS.map((f) => (
          <button key={f.key} role="tab" aria-selected={filter === f.key} title={f.key === 'paradas' ? `Há mais de ${STALE_DAYS} dias no estoque` : undefined}
            onClick={() => setParams(f.key === 'disponiveis' ? {} : { filtro: f.key }, { replace: true })}
            className={`flex-1 rounded-md px-2 py-1.5 text-sm font-medium ${filter === f.key ? 'bg-white shadow-xs' : 'text-stone-600'}`}>
            {f.label}{q.data && <span className="ml-1 text-xs text-stone-500 tabular">{counts[f.key]}</span>}
          </button>
        ))}
      </div>
      <div className="mb-4">
        <Input type="search" aria-label="Buscar" placeholder="Buscar por nome ou categoria" className="max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && items.length === 0 && (
        q.data.length === 0
          ? <EmptyState title="Seu estoque está vazio" description="Cadastre as peças que você tem — dá para falar em vez de digitar."
              action={canOperate && <div className="flex justify-center gap-2"><LinkButton to="/compras/nova" variant="secondary">Registrar compra</LinkButton><LinkButton to="/estoque/novo">Cadastrar peça</LinkButton></div>} />
          : search.trim()
            ? <EmptyState title="Nada encontrado" description="Tente outro nome ou categoria." />
            : <EmptyState title={filter === 'paradas' ? `Nenhuma peça parada há mais de ${STALE_DAYS} dias` : filter === 'vendidas' ? 'Nenhuma peça vendida ainda' : 'Nenhuma peça disponível'} />
      )}
      {items.length > 0 && (
        <ul className="grid gap-2">
          {items.map((i) => <InventoryRow key={i.id} item={i} today={now} canSell={canOperate} />)}
        </ul>
      )}
      {q.data && <LimitNotice count={q.data.length} />}
    </div>
  )
}

function InventoryRow({ item: i, today: now, canSell }: { item: InventoryItem; today: string; canSell: boolean }) {
  const price = salePrice(i)
  const available = i.quantity_on_hand > 0
  const profit = available ? expectedProfitCents(i) : null
  const days = daysInStock(i.acquired_on, now)
  const stale = isStale(i, now)
  return (
    <li className="flex min-w-0 items-stretch rounded-xl border border-stone-200 bg-white hover:border-stone-300">
      <Link to={`/estoque/${i.id}`} className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="line-clamp-2 font-medium break-words">{i.name}</p>
          <p className="text-xs text-stone-500">
            {i.category_name && <>{i.category_name} · </>}
            Custo {i.unit_total_cost == null ? 'não informado' : <Money value={i.unit_total_cost} />}
            {available && <> · <span className={stale ? 'font-medium text-amber-700' : ''}>{days === 0 ? 'entrou hoje' : `${days} dia${days === 1 ? '' : 's'} parada`}</span></>}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-semibold tabular">{available ? `${i.quantity_on_hand} un.` : <Badge>Sem saldo</Badge>}</p>
          {price && <p className="text-xs text-stone-500">Venda <Money value={price} /></p>}
          {profit != null && <p className={`text-xs font-medium tabular ${profit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>Lucro {formatCents(profit)}</p>}
        </div>
      </Link>
      {canSell && available && !i.archived_at && (
        <div className="flex items-center border-l border-stone-100 pr-3 pl-2">
          <LinkButton to={`/vendas/nova?item=${i.id}`} variant="secondary" className="px-3">Vender</LinkButton>
        </div>
      )}
    </li>
  )
}

interface CostRow { key: string; description: string; amount: string }
const emptyCostRow = (): CostRow => ({ key: crypto.randomUUID(), description: '', amount: '' })

export interface NewItemForm {
  name: string; quantity: string; unit_cost: string; listed_price: string; category_id: string
  acquired_on: string; description: string; notes: string
}
const emptyNewItem = (): NewItemForm => ({ name: '', quantity: '1', unit_cost: '', listed_price: '', category_id: '', acquired_on: today(), description: '', notes: '' })

export function InventoryNewPage() {
  const { business } = useBusiness()
  const navigate = useNavigate()
  const invalidate = useInvalidateAll()
  const [form, setForm] = useState<NewItemForm>(emptyNewItem)
  const [costs, setCosts] = useState<CostRow[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [voice, setVoice] = useState<ParsedItem | null>(null)
  const set = (k: keyof NewItemForm) => (v: string) => setForm((f) => ({ ...f, [k]: v }))

  /** Preenche só o que a frase trouxe; o resto do formulário fica como está. */
  function applyVoice(p: ParsedItem) {
    setForm((f) => {
      const notes = parsedNotes(p, formatCents)
      return {
        ...f,
        name: p.name ?? f.name,
        quantity: String(p.quantity),
        unit_cost: p.unitCostCents != null ? centsToInput(p.unitCostCents) : f.unit_cost,
        listed_price: p.listedPriceCents != null ? centsToInput(p.listedPriceCents) : f.listed_price,
        notes: notes ? [f.notes.trim(), notes].filter(Boolean).join('\n') : f.notes,
      }
    })
    if (p.costAdditions.length) {
      setCosts(p.costAdditions.slice(0, 20).map((c) => ({ key: crypto.randomUUID(), description: c.description.slice(0, 200), amount: centsToInput(c.cents) })))
    }
    setErrors({})
    setVoice(p)
  }

  const mutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => registerInventoryItem(business.id, data),
    onSuccess: (id) => { invalidate(); navigate(`/estoque/${id}`, { replace: true }) },
  })

  // Prévia: custo por unidade = aquisição + gastos ÷ quantidade (mesma conta do servidor).
  const qtyPreview = Number(form.quantity)
  const acquisitionCents = parseMoneyToCents(form.unit_cost)
  const extrasCents = costs.reduce((acc, c) => acc + (parseMoneyToCents(c.amount) ?? 0), 0)
  const priceCents = parseMoneyToCents(form.listed_price)
  const unitTotalCents = Number.isInteger(qtyPreview) && qtyPreview > 0 && (acquisitionCents != null || extrasCents > 0)
    ? (acquisitionCents ?? 0) + Math.round(extrasCents / qtyPreview) : null

  function submit(e: FormEvent) {
    e.preventDefault()
    const errs: Record<string, string> = {}
    const qty = Number(form.quantity)
    const cost = optionalMoney(form.unit_cost)
    const price = optionalMoney(form.listed_price)
    if (!form.name.trim()) errs.name = 'Informe o nome.'
    if (!Number.isInteger(qty) || qty <= 0) errs.quantity = 'Informe uma quantidade inteira maior que zero.'
    if (cost === undefined) errs.unit_cost = 'Valor inválido.'
    if (price === undefined) errs.listed_price = 'Valor inválido.'
    const filled = costs.filter((c) => c.description.trim() || c.amount.trim())
    const additions: { description: string; amount: string }[] = []
    for (const c of filled) {
      const cents = parseMoneyToCents(c.amount)
      if (!c.description.trim() || !cents || cents <= 0) { errs.costs = 'Cada gasto precisa de descrição e valor maior que zero.'; break }
      additions.push({ description: c.description.trim(), amount: centsToDecimal(cents) })
    }
    setErrors(errs)
    if (Object.keys(errs).length) return
    mutation.mutate({
      name: form.name.trim(), quantity: qty, unit_cost: cost, listed_price: price,
      category_id: form.category_id || null, acquired_on: form.acquired_on, description: form.description || null,
      notes: form.notes.trim() || null, cost_additions: additions,
    })
  }

  return (
    <div className="max-w-xl">
      <PageHeader title="Adicionar mercadoria" back="/estoque"
        subtitle="Cadastre o que você tem para vender. Se comprou de alguém e ainda vai pagar, prefira registrar uma compra (assim o valor a pagar fica controlado)." />
      <VoiceItemEntry onParsed={applyVoice} />
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {voice && (
            <Alert tone="success">
              {voice.name ? 'Preenchemos os campos abaixo. ' : 'Não entendi o nome da mercadoria; preencha abaixo. '}
              Confira antes de salvar.
              {voice.costWasTotal && voice.unitCostCents != null && <> O valor pago foi dividido pelas {voice.quantity} unidades ({formatCents(voice.unitCostCents)} cada).</>}
              {voice.plannedCosts.length > 0 && <> Gastos que você ainda vai fazer ficaram nas observações (não entram no custo até você lançá-los).</>}
            </Alert>
          )}
          <Field label="Nome" error={errors.name}>{(id) => <Input id={id} value={form.name} onChange={(e) => set('name')(e.target.value)} maxLength={160} placeholder="Ex.: Bicicleta Caloi aro 26" />}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantidade" error={errors.quantity}>{(id) => <Input id={id} type="number" min={1} step={1} inputMode="numeric" value={form.quantity} onChange={(e) => set('quantity')(e.target.value)} />}</Field>
            <Field label="Custo por unidade" optional error={errors.unit_cost} hint="Quanto você pagou, se souber.">{(id) => <MoneyInput id={id} value={form.unit_cost} onChange={(e) => set('unit_cost')(e.target.value)} />}</Field>
          </div>
          <CostRowsEditor rows={costs} onChange={setCosts} error={errors.costs} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Preço de venda" optional error={errors.listed_price}>{(id) => <MoneyInput id={id} value={form.listed_price} onChange={(e) => set('listed_price')(e.target.value)} />}</Field>
            <Field label="Data de entrada">{(id) => <Input id={id} type="date" value={form.acquired_on} onChange={(e) => set('acquired_on')(e.target.value)} />}</Field>
          </div>
          {unitTotalCents != null && (
            <p className="rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-700" aria-live="polite">
              Custo total por unidade: <strong className="tabular">{formatCents(unitTotalCents)}</strong>
              {priceCents != null && acquisitionCents != null && <> · Lucro previsto: <strong className={`tabular ${priceCents - unitTotalCents >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatCents(priceCents - unitTotalCents)}</strong></>}
            </p>
          )}
          <CategorySelect value={form.category_id} onChange={set('category_id')} />
          <Field label="Descrição" optional>{(id) => <Textarea id={id} value={form.description} onChange={(e) => set('description')(e.target.value)} maxLength={4000} />}</Field>
          <Field label="Observações" optional hint="Só para você: preço mínimo, gastos previstos, de quem comprou…">{(id) => <Textarea id={id} rows={2} value={form.notes} onChange={(e) => set('notes')(e.target.value)} maxLength={2000} />}</Field>
          {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
          <div className="flex justify-end gap-2">
            <LinkButton to="/estoque" variant="ghost">Cancelar</LinkButton>
            <Button type="submit" loading={mutation.isPending}>Salvar</Button>
          </div>
        </form>
      </Card>
    </div>
  )
}

function CostRowsEditor({ rows, onChange, error }: { rows: CostRow[]; onChange: (rows: CostRow[]) => void; error?: string }) {
  const update = (key: string, patch: Partial<CostRow>) => onChange(rows.map((r) => r.key === key ? { ...r, ...patch } : r))
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium text-stone-700">Gastos para deixar vendável <span className="font-normal text-stone-400">(opcional)</span></legend>
      <p className="text-xs text-stone-500">Conserto, peças, limpeza… Entram no custo da mercadoria, não nas despesas.</p>
      {rows.map((r, idx) => (
        <div key={r.key} className="flex gap-2">
          <Input aria-label={`Descrição do gasto ${idx + 1}`} value={r.description} onChange={(e) => update(r.key, { description: e.target.value })} maxLength={200} placeholder="Ex.: pneus novos" />
          <MoneyInput aria-label={`Valor do gasto ${idx + 1}`} value={r.amount} onChange={(e) => update(r.key, { amount: e.target.value })} className="w-32" />
          <Button type="button" variant="ghost" aria-label={`Remover gasto ${idx + 1}`} onClick={() => onChange(rows.filter((x) => x.key !== r.key))}>✕</Button>
        </div>
      ))}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      {rows.length < 20 && <Button type="button" variant="secondary" className="self-start" onClick={() => onChange([...rows, emptyCostRow()])}>+ Adicionar gasto</Button>}
    </fieldset>
  )
}

export function InventoryDetailPage() {
  const { id = '' } = useParams()
  const { business, canOperate } = useBusiness()
  const item = useQuery({ queryKey: ['inventory-item', id], queryFn: () => getInventoryItem(id) })
  const moves = useQuery({ queryKey: ['movements', id], queryFn: () => listMovements(id) })
  const members = useQuery({ queryKey: ['members', business.id], queryFn: () => listMembers(business.id) })
  const who = (userId: string) => members.data?.find((m) => m.user_id === userId)?.email ?? 'ex-membro'
  const [editing, setEditing] = useState(false)
  const [adjusting, setAdjusting] = useState(false)
  const [addingCost, setAddingCost] = useState(false)

  if (item.isLoading) return <Loading />
  if (item.error || !item.data) return <ErrorState error={item.error} onRetry={() => item.refetch()} />
  const i = item.data
  const profit = expectedProfitCents(i)

  return (
    <div className="max-w-3xl">
      <PageHeader title={i.name} back="/estoque"
        subtitle={<>{i.category_name && <>{i.category_name} · </>}{i.origin === 'purchase' ? <>Entrada por <Link className="underline" to={`/compras/${i.purchase_id}`}>compra</Link>{i.supplier_name && ` de ${i.supplier_name}`}</> : 'Entrada avulsa'} em {formatDate(i.acquired_on)}</>}
        actions={canOperate && !i.archived_at && <>
          <Button variant="secondary" onClick={() => setEditing(true)}>Editar</Button>
          {i.quantity_on_hand > 0 && <Button variant="secondary" onClick={() => setAddingCost(true)}>Acrescentar custo</Button>}
          <Button variant="secondary" onClick={() => setAdjusting(true)}>Ajustar estoque</Button>
          {i.quantity_on_hand > 0 && <LinkButton to={`/vendas/nova?item=${i.id}`}>Vender</LinkButton>}
        </>} />
      {i.archived_at && <div className="mb-4"><Alert tone="warning">Mercadoria arquivada em {formatDateTime(i.archived_at)}.</Alert></div>}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card><p className="text-xs text-stone-500">Em estoque</p><p className="text-lg font-semibold tabular">{i.quantity_on_hand} de {i.quantity_initial} un.</p></Card>
        <Card>
          <p className="text-xs text-stone-500">Custo total por unidade</p>
          <p className="text-lg font-semibold">{i.unit_total_cost == null ? <span className="text-amber-700">Não informado</span> : <Money value={i.unit_total_cost} />}</p>
          {toCents(i.extra_unit_cost) > 0 && (
            <p className="text-xs text-stone-500">
              {i.unit_cost == null ? 'Aquisição não informada' : <>Aquisição <Money value={i.unit_cost} /></>} + preparação <Money value={centsToDecimal(toCents(i.unit_total_cost) - toCents(i.unit_cost))} />
            </p>
          )}
        </Card>
        <Card>
          <p className="text-xs text-stone-500">Preço de venda</p>
          <p className="text-lg font-semibold"><Money value={salePrice(i)} /></p>
          {i.listed_price == null && i.suggested_price != null && <p className="text-xs text-stone-500">sugerido</p>}
        </Card>
        <Card>
          <p className="text-xs text-stone-500">Lucro previsto por unidade</p>
          {profit == null
            ? <p className="text-sm text-stone-500">{salePrice(i) == null ? 'Defina o preço de venda' : 'Informe o custo de aquisição'}</p>
            : <p className={`text-lg font-semibold tabular ${profit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatCents(profit)}</p>}
        </Card>
      </div>
      {(i.description || i.notes) && <Card className="mb-4"><p className="text-sm whitespace-pre-line text-stone-700">{i.description}</p>{i.notes && <p className="mt-2 text-sm text-stone-500">{i.notes}</p>}</Card>}

      <CostAdditionsCard item={i} canOperate={canOperate} who={who} onAdd={() => setAddingCost(true)} />

      <Card>
        <h2 className="mb-2 font-semibold">Movimentações</h2>
        {moves.isLoading && <Loading />}
        {moves.error && <ErrorState error={moves.error} />}
        <ul className="divide-y divide-stone-100">
          {moves.data?.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div>
                <p>{MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}</p>
                <p className="text-xs text-stone-500">{formatDateTime(m.created_at)} · {who(m.created_by)}{m.reason && ` · ${m.reason}`}</p>
              </div>
              <span className={`font-semibold tabular ${m.quantity > 0 ? 'text-emerald-700' : 'text-red-700'}`}>{m.quantity > 0 ? '+' : ''}{m.quantity}</span>
            </li>
          ))}
        </ul>
      </Card>

      {editing && <EditItemModal item={i} onClose={() => setEditing(false)} />}
      {adjusting && <AdjustModal item={i} onClose={() => setAdjusting(false)} />}
      {addingCost && <AddCostModal item={i} onClose={() => setAddingCost(false)} />}
    </div>
  )
}

function CostAdditionsCard({ item, canOperate, who, onAdd }: { item: InventoryItem; canOperate: boolean; who: (id: string) => string; onAdd: () => void }) {
  const q = useQuery({ queryKey: ['cost-additions', item.id], queryFn: () => listCostAdditions(item.id) })
  const [reversing, setReversing] = useState<CostAddition | null>(null)
  const active = q.data?.filter((a) => !a.reversed_at) ?? []
  const canAdd = canOperate && !item.archived_at && item.quantity_on_hand > 0

  return (
    <Card className="mb-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-semibold">Gastos para deixar vendável</h2>
        {active.length > 0 && <span className="text-sm text-stone-600">Total <Money value={item.cost_additions_total} /></span>}
      </div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && q.data.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-stone-500">Conserto, peças, limpeza… o que você gastar na peça entra no custo dela.</p>
          {canAdd && <Button variant="secondary" onClick={onAdd}>Acrescentar custo</Button>}
        </div>
      )}
      {q.data && q.data.length > 0 && (
        <ul className="divide-y divide-stone-100">
          {q.data.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <p className={a.reversed_at ? 'text-stone-400 line-through' : ''}>{a.description}</p>
                <p className="text-xs text-stone-500">
                  {formatDate(a.occurred_on)} · {who(a.created_by)}{a.units_at_addition > 1 && ` · dividido por ${a.units_at_addition} un.`}
                  {a.reversed_at && <> · estornado em {formatDateTime(a.reversed_at)}{a.reversal_reason && ` (${a.reversal_reason})`}</>}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Money value={a.amount} className={a.reversed_at ? 'text-stone-400 line-through' : 'font-semibold'} />
                {canOperate && !a.reversed_at && <Button variant="ghost" className="text-xs" onClick={() => setReversing(a)}>Estornar</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {reversing && <ReverseCostModal addition={reversing} onClose={() => setReversing(null)} />}
    </Card>
  )
}

function AddCostModal({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const invalidate = useInvalidateAll()
  const [clientRef] = useState(newClientRef)
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [date, setDate] = useState(today())
  const [error, setError] = useState<string>()
  const mutation = useMutation({
    mutationFn: (cents: number) => addCost({ itemId: item.id, amount: centsToDecimal(cents), description: description.trim(), occurredOn: date, clientRef }),
    onSuccess: () => { invalidate(); onClose() },
  })
  const cents = parseMoneyToCents(amount)
  const newUnitCents = cents && cents > 0 ? toCents(item.unit_total_cost) + Math.round(cents / item.quantity_on_hand) : null
  const priceCents = salePrice(item) == null ? null : toCents(salePrice(item))

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!cents || cents <= 0) return setError('Informe um valor maior que zero.')
    if (!description.trim()) return setError('Descreva o gasto (ex.: pneus novos).')
    setError(undefined)
    mutation.mutate(cents)
  }

  return (
    <Modal open onClose={onClose} title="Acrescentar custo">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-stone-600">
          O que você gastou para deixar <strong>{item.name}</strong> pronta para vender. O valor entra no custo da mercadoria
          {item.quantity_on_hand > 1 && <> e é dividido pelas <strong>{item.quantity_on_hand} un.</strong> em estoque</>}.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valor">{(id) => <MoneyInput id={id} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />}</Field>
          <Field label="Data">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
        </div>
        <Field label="Descrição">{(id) => <Input id={id} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="Ex.: troca de pneus" />}</Field>
        {newUnitCents != null && (
          <p className="rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-700" aria-live="polite">
            Novo custo por unidade: <strong className="tabular">{formatCents(newUnitCents)}</strong>
            {priceCents != null && item.unit_cost != null && <> · Lucro previsto: <strong className={`tabular ${priceCents - newUnitCents >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatCents(priceCents - newUnitCents)}</strong></>}
          </p>
        )}
        {(error || mutation.error) && <Alert>{error ?? errorMessage(mutation.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={mutation.isPending}>Acrescentar</Button>
        </div>
      </form>
    </Modal>
  )
}

function ReverseCostModal({ addition, onClose }: { addition: CostAddition; onClose: () => void }) {
  const invalidate = useInvalidateAll()
  const [reason, setReason] = useState('')
  const mutation = useMutation({
    mutationFn: () => reverseCost(addition.id, reason.trim() || null),
    onSuccess: () => { invalidate(); onClose() },
  })
  return (
    <Modal open onClose={onClose} title="Estornar gasto">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-stone-600">O gasto <strong>{addition.description}</strong> (<Money value={addition.amount} />) sai do custo da mercadoria. O registro continua no histórico.</p>
        <Field label="Motivo" optional>{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Ex.: lançado em duplicidade" />}</Field>
        {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="button" variant="danger" loading={mutation.isPending} onClick={() => mutation.mutate()}>Estornar</Button>
        </div>
      </div>
    </Modal>
  )
}

function EditItemModal({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const invalidate = useInvalidateAll()
  const [form, setForm] = useState({
    name: item.name, category_id: item.category_id ?? '', description: item.description ?? '',
    listed_price: centsToInput(item.listed_price == null ? null : toCents(item.listed_price)),
    suggested_price: centsToInput(item.suggested_price == null ? null : toCents(item.suggested_price)),
    unit_cost: '',
  })
  const [error, setError] = useState<string>()
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }))
  const mutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => updateInventoryItem(item.id, data),
    onSuccess: () => { invalidate(); onClose() },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    const listed = optionalMoney(form.listed_price)
    const suggested = optionalMoney(form.suggested_price)
    const cost = optionalMoney(form.unit_cost)
    if (!form.name.trim()) return setError('Informe o nome.')
    if (listed === undefined || suggested === undefined || cost === undefined) return setError('Algum valor está inválido.')
    setError(undefined)
    const data: Record<string, unknown> = {
      name: form.name.trim(), category_id: form.category_id || null, description: form.description || null,
      listed_price: listed, suggested_price: suggested,
    }
    if (item.unit_cost == null && cost != null) data.unit_cost = cost
    mutation.mutate(data)
  }

  return (
    <Modal open onClose={onClose} title="Editar mercadoria">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Nome">{(id) => <Input id={id} value={form.name} onChange={(e) => set('name')(e.target.value)} maxLength={160} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Preço anunciado" optional>{(id) => <MoneyInput id={id} value={form.listed_price} onChange={(e) => set('listed_price')(e.target.value)} />}</Field>
          <Field label="Preço sugerido" optional>{(id) => <MoneyInput id={id} value={form.suggested_price} onChange={(e) => set('suggested_price')(e.target.value)} />}</Field>
        </div>
        {item.unit_cost == null && (
          <Field label="Custo por unidade" optional hint="Depois de informado, o custo não pode ser alterado (preserva o histórico).">
            {(id) => <MoneyInput id={id} value={form.unit_cost} onChange={(e) => set('unit_cost')(e.target.value)} />}
          </Field>
        )}
        <CategorySelect value={form.category_id} onChange={set('category_id')} />
        <Field label="Descrição" optional>{(id) => <Textarea id={id} value={form.description} onChange={(e) => set('description')(e.target.value)} maxLength={4000} />}</Field>
        {(error || mutation.error) && <Alert>{error ?? errorMessage(mutation.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={mutation.isPending}>Salvar</Button>
        </div>
      </form>
    </Modal>
  )
}

function AdjustModal({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const invalidate = useInvalidateAll()
  const [direction, setDirection] = useState<'out' | 'in'>('out')
  const [qty, setQty] = useState('1')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string>()
  const archive = useMutation({
    mutationFn: () => updateInventoryItem(item.id, { archived_at: new Date().toISOString() }),
    onSuccess: () => { invalidate(); onClose() },
  })
  const mutation = useMutation({
    mutationFn: (delta: number) => adjustStock(item.id, delta, reason.trim()),
    onSuccess: () => { invalidate(); onClose() },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    const n = Number(qty)
    if (!Number.isInteger(n) || n <= 0) return setError('Informe uma quantidade inteira maior que zero.')
    if (direction === 'out' && n > item.quantity_on_hand) return setError(`Saldo atual é ${item.quantity_on_hand}.`)
    if (!reason.trim()) return setError('Informe o motivo do ajuste.')
    setError(undefined)
    mutation.mutate(direction === 'out' ? -n : n)
  }

  return (
    <Modal open onClose={onClose} title="Ajustar estoque">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-stone-600">Saldo atual: <strong>{item.quantity_on_hand} un.</strong> O ajuste fica registrado no histórico com o motivo.</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de ajuste">
          {(['out', 'in'] as const).map((d) => (
            <button key={d} type="button" role="radio" aria-checked={direction === d} onClick={() => setDirection(d)}
              className={`rounded-lg border px-3 py-2 text-sm font-medium ${direction === d ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-stone-300 text-stone-600'}`}>
              {d === 'out' ? 'Retirar (perda, defeito…)' : 'Acrescentar'}
            </button>
          ))}
        </div>
        <Field label="Quantidade">{(id) => <Input id={id} type="number" min={1} step={1} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />}</Field>
        <Field label="Motivo">{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Ex.: chegou com defeito" />}</Field>
        {(error || mutation.error || archive.error) && <Alert>{error ?? errorMessage(mutation.error ?? archive.error)}</Alert>}
        <div className="flex flex-wrap justify-between gap-2">
          {item.quantity_on_hand === 0
            ? <Button type="button" variant="ghost" loading={archive.isPending} onClick={() => archive.mutate()}>Arquivar mercadoria</Button>
            : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="submit" loading={mutation.isPending}>Registrar ajuste</Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
