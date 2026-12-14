import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router'
import { cancelPurchase, confirmPurchase, discardPurchaseDraft, getPurchase, savePurchase } from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate, formatDateTime, today } from '../lib/dates'
import { errorMessage } from '../lib/errors'
import { centsToDecimal, centsToInput, formatCents, parseMoneyToCents, toCents } from '../lib/money'
import type { PurchaseItem } from '../lib/types'
import { CancelModal } from '../components/CancelModal'
import { PaymentChoice, effectivePayMode, type PayState } from '../components/PaymentChoice'
import { ContactSelect, OperationSummary, PaymentModal, PaymentsList, StatusBadge, newClientRef, useInvalidateAll } from '../components/ops'
import { Alert, Button, Card, ErrorState, Field, Input, LinkButton, ListCard, Loading, Money, MoneyInput, PageHeader, SectionTitle, StickyActions, Textarea } from '../components/ui'
import { CategorySelect } from './Inventory'

interface ItemRow { key: string; name: string; quantity: string; unit_cost: string; listed_price: string; category_id: string }
const emptyRow = (): ItemRow => ({ key: crypto.randomUUID(), name: '', quantity: '1', unit_cost: '', listed_price: '', category_id: '' })

function rowFromItem(i: PurchaseItem & { listed_price?: string | null; category_id?: string | null }): ItemRow {
  return {
    key: i.id, name: i.name, quantity: String(i.quantity), unit_cost: centsToInput(toCents(i.unit_cost)),
    listed_price: i.listed_price ? centsToInput(toCents(i.listed_price)) : '', category_id: i.category_id ?? '',
  }
}

export function PurchaseFormPage() {
  const { id: draftId } = useParams()
  const draft = useQuery({ queryKey: ['purchase', draftId], queryFn: () => getPurchase(draftId!), enabled: Boolean(draftId) })
  if (draftId && draft.isLoading) return <Loading />
  if (draftId && (draft.error || !draft.data)) return <ErrorState error={draft.error} />
  if (draft.data && draft.data.purchase.status !== 'draft') return <Alert>Só rascunhos podem ser editados.</Alert>
  return <PurchaseForm draft={draft.data} />
}

function PurchaseForm({ draft }: { draft?: Awaited<ReturnType<typeof getPurchase>> }) {
  const { business } = useBusiness()
  const navigate = useNavigate()
  const invalidate = useInvalidateAll()
  const [clientRef] = useState(newClientRef)
  const [contactId, setContactId] = useState(draft?.purchase.contact_id ?? '')
  const [date, setDate] = useState(draft?.purchase.purchase_date ?? today())
  const [notes, setNotes] = useState(draft?.purchase.notes ?? '')
  const [rows, setRows] = useState<ItemRow[]>(() => draft?.items.length ? draft.items.map(rowFromItem) : [emptyRow()])
  const [pay, setPay] = useState<PayState>({ mode: 'all', amount: '', method: '', date: today() })
  const [errors, setErrors] = useState<Record<string, string>>({})

  const totalCents = useMemo(() => rows.reduce((acc, r) => {
    const q = Number(r.quantity); const c = parseMoneyToCents(r.unit_cost)
    return Number.isInteger(q) && q > 0 && c != null ? acc + q * c : acc
  }, 0), [rows])

  const mutation = useMutation({
    mutationFn: ({ data, confirm }: { data: Record<string, unknown>; confirm: boolean }) => savePurchase(business.id, data, confirm, draft?.purchase.id),
    onSuccess: (id) => { invalidate(); navigate(`/compras/${id}`, { replace: true }) },
  })

  const update = (key: string, patch: Partial<ItemRow>) => setRows((rs) => rs.map((r) => r.key === key ? { ...r, ...patch } : r))

  function submit(confirm: boolean) {
    const errs: Record<string, string> = {}
    const items = rows.map((r, idx) => {
      const qty = Number(r.quantity)
      const cost = parseMoneyToCents(r.unit_cost)
      const listed = r.listed_price.trim() ? parseMoneyToCents(r.listed_price) : null
      if (!r.name.trim()) errs[`${r.key}.name`] = 'Informe o nome.'
      if (!Number.isInteger(qty) || qty <= 0) errs[`${r.key}.quantity`] = 'Quantidade inválida.'
      if (cost == null) errs[`${r.key}.unit_cost`] = 'Informe o valor (pode ser 0).'
      if (r.listed_price.trim() && listed == null) errs[`${r.key}.listed_price`] = 'Valor inválido.'
      return {
        name: r.name.trim(), quantity: qty, unit_cost: cost == null ? null : centsToDecimal(cost),
        listed_price: listed == null ? null : centsToDecimal(listed), category_id: r.category_id || null, position: idx,
      }
    })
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
      data: { client_ref: draft ? undefined : clientRef, contact_id: contactId || null, purchase_date: date, notes: notes || null, items, payment },
    })
  }

  return (
    <form className="max-w-3xl" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); submit(true) }}>
      <PageHeader title={draft ? 'Continuar compra' : 'Registrar compra'} back="/movimentacoes?tipo=compras" subtitle="As peças entram no estoque com o valor que você pagou." />
      <div className="flex flex-col gap-4">
        <Card>
          <SectionTitle>O que você comprou</SectionTitle>
          <ul className="flex flex-col gap-3">
            {rows.map((r, idx) => (
              <li key={r.key} className="flex flex-col gap-3 rounded-xl bg-stone-50 p-3 [&_input]:bg-white [&_select]:bg-white">
                <div className="flex items-end gap-2">
                  <div className="flex-1"><Field label={`Item ${idx + 1}`} error={errors[`${r.key}.name`]}>{(id) => <Input id={id} value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} maxLength={160} placeholder="Ex.: Geladeira Brastemp" />}</Field></div>
                  {rows.length > 1 && <Button type="button" variant="ghost" aria-label={`Remover item ${idx + 1}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>✕</Button>}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Field label="Quantidade" error={errors[`${r.key}.quantity`]}>{(id) => <Input id={id} type="number" min={1} step={1} inputMode="numeric" value={r.quantity} onChange={(e) => update(r.key, { quantity: e.target.value })} />}</Field>
                  <Field label="Valor pago por unidade" error={errors[`${r.key}.unit_cost`]}>{(id) => <MoneyInput id={id} value={r.unit_cost} onChange={(e) => update(r.key, { unit_cost: e.target.value })} />}</Field>
                  <Field label="Preço de venda" optional error={errors[`${r.key}.listed_price`]}>{(id) => <MoneyInput id={id} value={r.listed_price} onChange={(e) => update(r.key, { listed_price: e.target.value })} />}</Field>
                </div>
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium text-stone-600">Categoria</summary>
                  <div className="mt-2"><CategorySelect value={r.category_id} onChange={(v) => update(r.key, { category_id: v })} /></div>
                </details>
              </li>
            ))}
          </ul>
          <Button type="button" variant="secondary" className="mt-3 w-full" onClick={() => setRows((rs) => [...rs, emptyRow()])}>+ Adicionar item</Button>
        </Card>

        <Card>
          <div className="grid gap-3 sm:grid-cols-2">
            <ContactSelect label="Fornecedor" value={contactId} onChange={setContactId} />
            <Field label="Data da compra">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
          </div>
          <div className="mt-3"><Field label="Observações" optional>{(id) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />}</Field></div>
        </Card>

        <Card><PaymentChoice kind="purchase" value={pay} onChange={setPay} totalCents={totalCents} error={errors.payment} /></Card>

        {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
        <StickyActions>
          <div className="rounded-2xl bg-white p-3 shadow-float ring-1 ring-stone-900/5">
            <p className="mb-2 flex items-baseline justify-between px-1"><span className="text-sm font-medium text-stone-600">Total</span><span className="text-xl font-bold tabular">{formatCents(totalCents)}</span></p>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" className="shrink-0" loading={mutation.isPending && !mutation.variables?.confirm} disabled={mutation.isPending} onClick={() => submit(false)}>Terminar depois</Button>
              <Button type="submit" className="flex-1" loading={mutation.isPending && mutation.variables?.confirm} disabled={mutation.isPending}>Confirmar compra</Button>
            </div>
          </div>
        </StickyActions>
      </div>
    </form>
  )
}

export function PurchaseDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { canOperate } = useBusiness()
  const invalidate = useInvalidateAll()
  const q = useQuery({ queryKey: ['purchase', id], queryFn: () => getPurchase(id) })
  const [paying, setPaying] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const confirm = useMutation({ mutationFn: () => confirmPurchase(id), onSuccess: invalidate })
  const discard = useMutation({ mutationFn: () => discardPurchaseDraft(id), onSuccess: () => { invalidate(); navigate('/movimentacoes?tipo=compras', { replace: true }) } })

  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const { purchase: p, items, payments } = q.data

  return (
    <div className="max-w-3xl">
      <PageHeader title={`Compra de ${formatDate(p.purchase_date)}`} back="/movimentacoes?tipo=compras"
        subtitle={<span className="inline-flex items-center gap-2"><StatusBadge status={p.status} balance={p.balance} />{p.contact_name && <>Fornecedor: {p.contact_name}</>}</span>}
        actions={canOperate && p.status === 'draft' && <>
          <LinkButton to={`/compras/${p.id}/editar`} variant="secondary">Editar</LinkButton>
          <Button variant="ghost" loading={discard.isPending} onClick={() => window.confirm('Descartar esta compra não confirmada?') && discard.mutate()}>Descartar</Button>
          <Button loading={confirm.isPending} onClick={() => confirm.mutate()}>Confirmar compra</Button>
        </>} />
      {(confirm.error || discard.error) && <div className="mb-4"><Alert>{errorMessage(confirm.error ?? discard.error)}</Alert></div>}
      {p.status === 'cancelled' && <div className="mb-4"><Alert tone="warning">Cancelada em {formatDateTime(p.cancelled_at)}{p.cancel_reason && ` — ${p.cancel_reason}`}.</Alert></div>}

      <OperationSummary kind="purchase" total={p.total} paid={p.paid} balance={p.balance}
        extra={canOperate && p.status === 'confirmed' && toCents(p.balance) > 0 && <Button className="mt-4 w-full" onClick={() => setPaying(true)}>Registrar pagamento</Button>} />

      <SectionTitle>Itens</SectionTitle>
      <ListCard className="mb-4">
        {items.map((i) => (
          <li key={i.id} className="flex justify-between gap-3 px-4 py-3 text-sm">
            <span className="min-w-0"><span className="font-medium">{i.quantity} × {i.name}</span><span className="block text-[13px] text-stone-600"><Money value={i.unit_cost} /> cada</span></span>
            <Money value={i.total} className="font-semibold" />
          </li>
        ))}
      </ListCard>
      {p.notes && <Card className="mb-4"><p className="text-sm whitespace-pre-line text-stone-700">{p.notes}</p></Card>}

      {p.status !== 'draft' && <Card className="mb-4"><SectionTitle>Pagamentos</SectionTitle><PaymentsList payments={payments} canOperate={canOperate} /></Card>}

      {canOperate && p.status === 'confirmed' && (
        <Button variant="danger-soft" className="mt-2 w-full" onClick={() => setCancelling(true)}>Cancelar compra</Button>
      )}

      {paying && <PaymentModal open onClose={() => setPaying(false)} purchaseId={p.id} balance={p.balance} />}
      {cancelling && <CancelModal open onClose={() => setCancelling(false)} kind="purchase" paid={p.paid}
        onConfirm={({ reason, reverse }) => cancelPurchase(p.id, reason, reverse)} />}
    </div>
  )
}
