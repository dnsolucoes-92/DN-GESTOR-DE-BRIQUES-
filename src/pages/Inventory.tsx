import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'
import { adjustStock, createCategory, createInventoryItem, getInventoryItem, listCategories, listInventory, listMembers, listMovements, updateInventoryItem } from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate, formatDateTime, today } from '../lib/dates'
import { errorMessage } from '../lib/errors'
import { centsToDecimal, centsToInput, formatCents, parseMoneyToCents, toCents } from '../lib/money'
import { MOVEMENT_LABELS, type InventoryItem } from '../lib/types'
import { useInvalidateAll } from '../components/ops'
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

export function InventoryListPage() {
  const { business, canOperate } = useBusiness()
  const [search, setSearch] = useState('')
  const [showEmpty, setShowEmpty] = useState(false)
  const q = useQuery({ queryKey: ['inventory', business.id], queryFn: () => listInventory(business.id) })

  const items = useMemo(() => {
    const term = search.trim().toLowerCase()
    return (q.data ?? []).filter((i) =>
      (showEmpty || i.quantity_on_hand > 0) &&
      (!term || i.name.toLowerCase().includes(term) || i.category_name?.toLowerCase().includes(term)))
  }, [q.data, search, showEmpty])

  const totals = useMemo(() => items.reduce((acc, i) => ({
    units: acc.units + i.quantity_on_hand, cost: acc.cost + toCents(i.stock_value),
  }), { units: 0, cost: 0 }), [items])

  return (
    <div>
      <PageHeader title="Estoque" subtitle={q.data && `${totals.units} unidade(s) em estoque · custo ${formatCents(totals.cost)}`}
        actions={canOperate && <LinkButton to="/estoque/novo">Adicionar mercadoria</LinkButton>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input type="search" aria-label="Buscar" placeholder="Buscar por nome ou categoria" className="max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-stone-600">
          <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} className="size-4 accent-brand-700" />
          Mostrar sem saldo
        </label>
      </div>
      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && items.length === 0 && (
        q.data.length === 0
          ? <EmptyState title="Seu estoque está vazio" description="Registre uma compra ou adicione mercadorias que você já tem."
              action={canOperate && <div className="flex justify-center gap-2"><LinkButton to="/compras/nova" variant="secondary">Registrar compra</LinkButton><LinkButton to="/estoque/novo">Adicionar mercadoria</LinkButton></div>} />
          : <EmptyState title="Nada encontrado" description="Ajuste a busca ou mostre as mercadorias sem saldo." />
      )}
      {items.length > 0 && (
        <ul className="grid gap-2">
          {items.map((i) => <InventoryRow key={i.id} item={i} />)}
        </ul>
      )}
      {q.data && <LimitNotice count={q.data.length} />}
    </div>
  )
}

function InventoryRow({ item: i }: { item: InventoryItem }) {
  const price = i.listed_price ?? i.suggested_price
  return (
    <li>
      <Link to={`/estoque/${i.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3 hover:border-stone-300">
        <div className="min-w-0">
          <p className="truncate font-medium">{i.name}</p>
          <p className="truncate text-xs text-stone-500">
            {i.category_name && <>{i.category_name} · </>}
            Custo {i.unit_cost == null ? 'não informado' : <Money value={i.unit_cost} />} · {formatDate(i.acquired_on)}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-semibold tabular">{i.quantity_on_hand} un.</p>
          {price ? <p className="text-xs text-stone-500">Venda <Money value={price} /></p> : i.quantity_on_hand === 0 && <Badge>Sem saldo</Badge>}
        </div>
      </Link>
    </li>
  )
}

export function InventoryNewPage() {
  const { business } = useBusiness()
  const navigate = useNavigate()
  const invalidate = useInvalidateAll()
  const [form, setForm] = useState({ name: '', quantity: '1', unit_cost: '', listed_price: '', category_id: '', acquired_on: today(), description: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }))

  const mutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => createInventoryItem(business.id, data),
    onSuccess: (id) => { invalidate(); navigate(`/estoque/${id}`, { replace: true }) },
  })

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
    setErrors(errs)
    if (Object.keys(errs).length) return
    mutation.mutate({
      name: form.name.trim(), quantity: qty, unit_cost: cost, listed_price: price,
      category_id: form.category_id || null, acquired_on: form.acquired_on, description: form.description || null,
    })
  }

  return (
    <div className="max-w-xl">
      <PageHeader title="Adicionar mercadoria" back="/estoque"
        subtitle="Para mercadorias que você já tem. Se acabou de comprar, prefira registrar uma compra (assim o valor a pagar fica controlado)." />
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label="Nome" error={errors.name}>{(id) => <Input id={id} value={form.name} onChange={(e) => set('name')(e.target.value)} maxLength={160} placeholder="Ex.: Bicicleta Caloi aro 26" autoFocus />}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantidade" error={errors.quantity}>{(id) => <Input id={id} type="number" min={1} step={1} inputMode="numeric" value={form.quantity} onChange={(e) => set('quantity')(e.target.value)} />}</Field>
            <Field label="Custo por unidade" optional error={errors.unit_cost} hint="Quanto você pagou, se souber.">{(id) => <MoneyInput id={id} value={form.unit_cost} onChange={(e) => set('unit_cost')(e.target.value)} />}</Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Preço de venda" optional error={errors.listed_price}>{(id) => <MoneyInput id={id} value={form.listed_price} onChange={(e) => set('listed_price')(e.target.value)} />}</Field>
            <Field label="Data de entrada">{(id) => <Input id={id} type="date" value={form.acquired_on} onChange={(e) => set('acquired_on')(e.target.value)} />}</Field>
          </div>
          <CategorySelect value={form.category_id} onChange={set('category_id')} />
          <Field label="Descrição" optional>{(id) => <Textarea id={id} value={form.description} onChange={(e) => set('description')(e.target.value)} maxLength={4000} />}</Field>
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

export function InventoryDetailPage() {
  const { id = '' } = useParams()
  const { business, canOperate } = useBusiness()
  const item = useQuery({ queryKey: ['inventory-item', id], queryFn: () => getInventoryItem(id) })
  const moves = useQuery({ queryKey: ['movements', id], queryFn: () => listMovements(id) })
  const members = useQuery({ queryKey: ['members', business.id], queryFn: () => listMembers(business.id) })
  const who = (userId: string) => members.data?.find((m) => m.user_id === userId)?.email ?? 'ex-membro'
  const [editing, setEditing] = useState(false)
  const [adjusting, setAdjusting] = useState(false)

  if (item.isLoading) return <Loading />
  if (item.error || !item.data) return <ErrorState error={item.error} onRetry={() => item.refetch()} />
  const i = item.data

  return (
    <div className="max-w-3xl">
      <PageHeader title={i.name} back="/estoque"
        subtitle={<>{i.category_name && <>{i.category_name} · </>}{i.origin === 'purchase' ? <>Entrada por <Link className="underline" to={`/compras/${i.purchase_id}`}>compra</Link>{i.supplier_name && ` de ${i.supplier_name}`}</> : 'Entrada avulsa'} em {formatDate(i.acquired_on)}</>}
        actions={canOperate && !i.archived_at && <>
          <Button variant="secondary" onClick={() => setEditing(true)}>Editar</Button>
          <Button variant="secondary" onClick={() => setAdjusting(true)}>Ajustar estoque</Button>
          {i.quantity_on_hand > 0 && <LinkButton to={`/vendas/nova?item=${i.id}`}>Vender</LinkButton>}
        </>} />
      {i.archived_at && <div className="mb-4"><Alert tone="warning">Mercadoria arquivada em {formatDateTime(i.archived_at)}.</Alert></div>}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card><p className="text-xs text-stone-500">Em estoque</p><p className="text-lg font-semibold tabular">{i.quantity_on_hand} de {i.quantity_initial} un.</p></Card>
        <Card><p className="text-xs text-stone-500">Custo por unidade</p><p className="text-lg font-semibold">{i.unit_cost == null ? <span className="text-amber-700">Não informado</span> : <Money value={i.unit_cost} />}</p></Card>
        <Card><p className="text-xs text-stone-500">Preço anunciado</p><p className="text-lg font-semibold"><Money value={i.listed_price} /></p></Card>
        <Card><p className="text-xs text-stone-500">Preço sugerido</p><p className="text-lg font-semibold"><Money value={i.suggested_price} /></p></Card>
      </div>
      {(i.description || i.notes) && <Card className="mb-4"><p className="text-sm whitespace-pre-line text-stone-700">{i.description}</p>{i.notes && <p className="mt-2 text-sm text-stone-500">{i.notes}</p>}</Card>}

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
    </div>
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
