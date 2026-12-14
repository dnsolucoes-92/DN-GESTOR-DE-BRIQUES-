import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { cancelSale, confirmSale, discardSaleDraft, getSale, listInventory, saveSale } from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate, formatDateTime, today } from '../lib/dates'
import { errorMessage } from '../lib/errors'
import { centsToDecimal, centsToInput, formatCents, parseMoneyToCents, toCents } from '../lib/money'
import type { InventoryItem } from '../lib/types'
import { CancelModal } from '../components/CancelModal'
import { PaymentChoice, effectivePayMode, type PayState } from '../components/PaymentChoice'
import { ContactSelect, OperationSummary, PaymentModal, PaymentsList, StatusBadge, newClientRef, useInvalidateAll } from '../components/ops'
import { Alert, Button, Card, ErrorState, Field, Input, LinkButton, Loading, Money, MoneyInput, PageHeader, SectionTitle, SignedMoney, StickyActions, Textarea } from '../components/ui'

interface Line { lotId: string; quantity: string; price: string }

export function SaleFormPage() {
  const { id: draftId } = useParams()
  const { business } = useBusiness()
  const draft = useQuery({ queryKey: ['sale', draftId], queryFn: () => getSale(draftId!), enabled: Boolean(draftId) })
  const stock = useQuery({ queryKey: ['inventory', business.id], queryFn: () => listInventory(business.id) })
  if ((draftId && draft.isLoading) || stock.isLoading) return <Loading />
  if (draftId && (draft.error || !draft.data)) return <ErrorState error={draft.error} />
  if (stock.error || !stock.data) return <ErrorState error={stock.error} onRetry={() => stock.refetch()} />
  if (draft.data && draft.data.sale.status !== 'draft') return <Alert>Só rascunhos podem ser editados.</Alert>
  return <SaleForm draft={draft.data} stock={stock.data} />
}

function SaleForm({ draft, stock }: { draft?: Awaited<ReturnType<typeof getSale>>; stock: InventoryItem[] }) {
  const { business } = useBusiness()
  const navigate = useNavigate()
  const invalidate = useInvalidateAll()
  const [params] = useSearchParams()
  const byId = useMemo(() => new Map(stock.map((i) => [i.id, i])), [stock])
  const priceOf = (i?: InventoryItem) => centsToInput(i?.listed_price ? toCents(i.listed_price) : i?.suggested_price ? toCents(i.suggested_price) : null)

  const [clientRef] = useState(newClientRef)
  const [lines, setLines] = useState<Line[]>(() => {
    if (draft) return draft.items.map((i) => ({ lotId: i.inventory_item_id, quantity: String(i.quantity), price: centsToInput(toCents(i.unit_price)) }))
    const pre = params.get('item')
    const lot = pre ? byId.get(pre) : undefined
    return lot && lot.quantity_on_hand > 0 ? [{ lotId: lot.id, quantity: '1', price: priceOf(lot) }] : []
  })
  const [search, setSearch] = useState('')
  const [discount, setDiscount] = useState(draft && toCents(draft.sale.discount) > 0 ? centsToInput(toCents(draft.sale.discount)) : '')
  const [contactId, setContactId] = useState(draft?.sale.contact_id ?? '')
  const [date, setDate] = useState(draft?.sale.sale_date ?? today())
  const [notes, setNotes] = useState(draft?.sale.notes ?? '')
  const [pay, setPay] = useState<PayState>({ mode: 'all', amount: '', method: '', date: today() })
  const [errors, setErrors] = useState<Record<string, string>>({})

  const available = useMemo(() => {
    const term = search.trim().toLowerCase()
    const used = new Set(lines.map((l) => l.lotId))
    return stock.filter((i) => i.quantity_on_hand > 0 && !used.has(i.id) && (!term || i.name.toLowerCase().includes(term))).slice(0, 8)
  }, [stock, search, lines])

  const subtotalCents = lines.reduce((acc, l) => {
    const q = Number(l.quantity); const p = parseMoneyToCents(l.price)
    return Number.isInteger(q) && q > 0 && p != null ? acc + q * p : acc
  }, 0)
  const discountCents = parseMoneyToCents(discount) ?? 0
  const totalCents = Math.max(0, subtotalCents - discountCents)
  const costCents = lines.reduce((acc, l) => {
    const lot = byId.get(l.lotId); const q = Number(l.quantity)
    return lot?.unit_total_cost != null && Number.isInteger(q) ? acc + q * toCents(lot.unit_total_cost) : acc
  }, 0)

  const mutation = useMutation({
    mutationFn: ({ data, confirm }: { data: Record<string, unknown>; confirm: boolean }) => saveSale(business.id, data, confirm, draft?.sale.id),
    onSuccess: (id) => { invalidate(); navigate(`/vendas/${id}`, { replace: true }) },
  })

  function submit(confirm: boolean) {
    const errs: Record<string, string> = {}
    if (lines.length === 0) errs.items = 'Adicione pelo menos uma mercadoria.'
    const items = lines.map((l) => {
      const lot = byId.get(l.lotId)
      const qty = Number(l.quantity)
      const price = parseMoneyToCents(l.price)
      if (!Number.isInteger(qty) || qty <= 0) errs[`${l.lotId}.quantity`] = 'Quantidade inválida.'
      else if (confirm && lot && qty > lot.quantity_on_hand) errs[`${l.lotId}.quantity`] = `Disponível: ${lot.quantity_on_hand}.`
      if (price == null) errs[`${l.lotId}.price`] = 'Informe o preço.'
      return { inventory_item_id: l.lotId, quantity: qty, unit_price: price == null ? null : centsToDecimal(price) }
    })
    if (discount.trim() && parseMoneyToCents(discount) == null) errs.discount = 'Valor inválido.'
    else if (discountCents > subtotalCents) errs.discount = 'O desconto não pode ser maior que o valor dos itens.'
    let payment: Record<string, unknown> | null = null
    const payMode = effectivePayMode(pay.mode, totalCents)
    if (confirm && payMode !== 'later') {
      const cents = payMode === 'all' ? totalCents : parseMoneyToCents(pay.amount)
      if (payMode === 'part' && (cents == null || cents <= 0 || cents > totalCents)) errs.payment = 'Informe um valor entre zero e o total.'
      else if (cents) payment = { amount: centsToDecimal(cents), method: pay.method || null, paid_on: pay.date, client_ref: clientRef }
    }
    setErrors(errs)
    if (Object.keys(errs).length) return
    mutation.mutate({
      confirm,
      data: { client_ref: draft ? undefined : clientRef, contact_id: contactId || null, sale_date: date, notes: notes || null,
        discount: centsToDecimal(discountCents), items, payment },
    })
  }

  const update = (lotId: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => l.lotId === lotId ? { ...l, ...patch } : l))

  return (
    <form className="max-w-3xl" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); submit(true) }}>
      <PageHeader title={draft ? 'Continuar venda' : 'Registrar venda'} back="/movimentacoes?tipo=vendas" subtitle="As peças saem do estoque e o lucro aparece na hora." />
      <div className="flex flex-col gap-4">
        <Card>
          <SectionTitle>O que você vendeu</SectionTitle>
          {lines.length > 0 && (
            <ul className="mb-4 flex flex-col gap-3">
              {lines.map((l) => {
                const lot = byId.get(l.lotId)
                return (
                  <li key={l.lotId} className="rounded-xl bg-stone-50 p-3 [&_input]:bg-white">
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium">{lot?.name ?? 'Mercadoria indisponível'}</p>
                        <p className="text-[13px] text-stone-600">{lot ? `${lot.quantity_on_hand} ${lot.quantity_on_hand === 1 ? 'disponível' : 'disponíveis'} · custo ${lot.unit_total_cost == null ? 'não informado' : formatCents(toCents(lot.unit_total_cost))}` : ''}</p>
                      </div>
                      <Button type="button" variant="ghost" aria-label={`Remover ${lot?.name ?? 'item'}`} onClick={() => setLines((ls) => ls.filter((x) => x.lotId !== l.lotId))}>✕</Button>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Quantidade" error={errors[`${l.lotId}.quantity`]}>{(id) => <Input id={id} type="number" min={1} max={lot?.quantity_on_hand} step={1} inputMode="numeric" value={l.quantity} onChange={(e) => update(l.lotId, { quantity: e.target.value })} />}</Field>
                      <Field label="Preço por unidade" error={errors[`${l.lotId}.price`]}>{(id) => <MoneyInput id={id} value={l.price} onChange={(e) => update(l.lotId, { price: e.target.value })} />}</Field>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          <Field label={lines.length ? 'Adicionar outra mercadoria' : 'Buscar mercadoria no estoque'} error={errors.items}>
            {(id) => <Input id={id} type="search" placeholder="Digite o nome" value={search} onChange={(e) => setSearch(e.target.value)} />}
          </Field>
          {available.length > 0 ? (
            <ul className="mt-2 divide-y divide-stone-100 overflow-hidden rounded-xl ring-1 ring-stone-200">
              {available.map((i) => (
                <li key={i.id}>
                  <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left text-sm hover:bg-stone-50 active:bg-stone-100"
                    onClick={() => { setLines((ls) => [...ls, { lotId: i.id, quantity: '1', price: priceOf(i) }]); setSearch('') }}>
                    <span className="min-w-0"><span className="block truncate font-medium">{i.name}</span><span className="block text-[13px] text-stone-600">{i.quantity_on_hand} un. · entrou em {formatDate(i.acquired_on)}</span></span>
                    <span className="shrink-0 font-semibold text-brand-700">+ Adicionar</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-stone-600">
              {stock.some((i) => i.quantity_on_hand > 0) ? 'Nenhuma mercadoria disponível com esse nome.' : <>Não há mercadorias disponíveis. <Link to="/estoque/novo" className="text-brand-700 underline">Adicionar ao estoque</Link>.</>}
            </p>
          )}

          <div className="mt-4 flex flex-col gap-2 border-t border-stone-100 pt-3 text-sm">
            <p className="flex justify-between text-stone-700"><span>Itens</span><span className="tabular">{formatCents(subtotalCents)}</span></p>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="discount" className="text-stone-700">Desconto</label>
              <div className="w-36"><MoneyInput id="discount" value={discount} onChange={(e) => setDiscount(e.target.value)} /></div>
            </div>
            {errors.discount && <p className="text-right text-[13px] font-medium text-red-700">{errors.discount}</p>}
          </div>
        </Card>

        <Card>
          <div className="grid gap-3 sm:grid-cols-2">
            <ContactSelect label="Comprador" value={contactId} onChange={setContactId} />
            <Field label="Data da venda">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
          </div>
          <div className="mt-3"><Field label="Observações" optional>{(id) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />}</Field></div>
        </Card>

        <Card><PaymentChoice kind="sale" value={pay} onChange={setPay} totalCents={totalCents} error={errors.payment} /></Card>

        {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
        <StickyActions>
          <div className="rounded-2xl bg-white p-3 shadow-float ring-1 ring-stone-900/5">
            <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
              <span className="text-sm font-medium text-stone-600">Total</span>
              <span className="text-right">
                <span className="block text-xl font-bold tabular">{formatCents(totalCents)}</span>
                {lines.length > 0 && costCents > 0 && <span className="block text-[13px] text-stone-600">lucro <SignedMoney cents={totalCents - costCents} className="font-semibold" /></span>}
              </span>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" className="shrink-0" loading={mutation.isPending && !mutation.variables?.confirm} disabled={mutation.isPending} onClick={() => submit(false)}>Terminar depois</Button>
              <Button type="submit" className="flex-1" loading={mutation.isPending && mutation.variables?.confirm} disabled={mutation.isPending}>Confirmar venda</Button>
            </div>
          </div>
        </StickyActions>
      </div>
    </form>
  )
}

export function SaleDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { canOperate } = useBusiness()
  const invalidate = useInvalidateAll()
  const q = useQuery({ queryKey: ['sale', id], queryFn: () => getSale(id) })
  const [paying, setPaying] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const confirm = useMutation({ mutationFn: () => confirmSale(id), onSuccess: invalidate })
  const discard = useMutation({ mutationFn: () => discardSaleDraft(id), onSuccess: () => { invalidate(); navigate('/movimentacoes?tipo=vendas', { replace: true }) } })

  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const { sale: s, items, payments } = q.data
  const costCents = items.reduce((a, i) => a + toCents(i.cost_total), 0)
  const unknownCost = items.some((i) => i.unit_cost == null)

  return (
    <div className="max-w-3xl">
      <PageHeader title={`Venda de ${formatDate(s.sale_date)}`} back="/movimentacoes?tipo=vendas"
        subtitle={<span className="inline-flex items-center gap-2"><StatusBadge status={s.status} balance={s.balance} />{s.contact_name && <>Comprador: {s.contact_name}</>}</span>}
        actions={canOperate && s.status === 'draft' && <>
          <LinkButton to={`/vendas/${s.id}/editar`} variant="secondary">Editar</LinkButton>
          <Button variant="ghost" loading={discard.isPending} onClick={() => window.confirm('Descartar esta venda não confirmada?') && discard.mutate()}>Descartar</Button>
          <Button loading={confirm.isPending} onClick={() => confirm.mutate()}>Confirmar venda</Button>
        </>} />
      {(confirm.error || discard.error) && <div className="mb-4"><Alert>{errorMessage(confirm.error ?? discard.error)}</Alert></div>}
      {s.status === 'cancelled' && <div className="mb-4"><Alert tone="warning">Cancelada em {formatDateTime(s.cancelled_at)}{s.cancel_reason && ` — ${s.cancel_reason}`}. {s.returned_to_stock ? 'Mercadorias devolvidas ao estoque.' : 'Mercadorias não voltaram ao estoque.'}</Alert></div>}

      <OperationSummary kind="sale" total={s.total} paid={s.paid} balance={s.balance}
        extra={canOperate && s.status === 'confirmed' && toCents(s.balance) > 0 && <Button className="mt-4 w-full" onClick={() => setPaying(true)}>Registrar recebimento</Button>} />

      <Card className="mb-4">
        <SectionTitle>Itens</SectionTitle>
        <ul className="divide-y divide-stone-100">
          {items.map((i) => (
            <li key={i.id} className="flex justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <Link to={`/estoque/${i.inventory_item_id}`} className="font-medium hover:underline">{i.quantity} × {i.description}</Link>
                <p className="text-[13px] text-stone-600">
                  <Money value={i.unit_price} /> cada
                  {toCents(i.discount_share) > 0 && <> · desconto <Money value={i.discount_share} /></>}
                  {s.status !== 'draft' && <> · custo {i.cost_total == null ? 'não informado' : <Money value={i.cost_total} />}</>}
                </p>
              </div>
              <Money value={i.net_total} className="font-semibold" />
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-col gap-1 border-t border-stone-100 pt-2 text-sm">
          {toCents(s.discount) > 0 && <p className="flex justify-between text-stone-700"><span>Desconto</span><span>− <Money value={s.discount} /></span></p>}
          {s.status !== 'draft' && <p className="flex justify-between font-semibold"><span>Lucro{unknownCost && ' (há itens sem custo)'}</span><SignedMoney cents={toCents(s.total) - costCents} /></p>}
        </div>
        {s.notes && <p className="mt-3 text-sm whitespace-pre-line text-stone-600">{s.notes}</p>}
      </Card>

      {s.status !== 'draft' && <Card className="mb-4"><SectionTitle>Recebimentos</SectionTitle><PaymentsList payments={payments} canOperate={canOperate} /></Card>}

      {canOperate && s.status === 'confirmed' && (
        <Button variant="danger-soft" className="mt-2 w-full" onClick={() => setCancelling(true)}>Cancelar venda</Button>
      )}

      {paying && <PaymentModal open onClose={() => setPaying(false)} saleId={s.id} balance={s.balance} />}
      {cancelling && <CancelModal open onClose={() => setCancelling(false)} kind="sale" paid={s.paid}
        onConfirm={({ reason, reverse, returnToStock }) => cancelSale(s.id, reason, returnToStock, reverse)} />}
    </div>
  )
}
