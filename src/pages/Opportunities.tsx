import { useMutation, useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ICONS } from '../components/icons'
import { newClientRef, useInvalidateAll } from '../components/ops'
import {
  Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Input, LimitNotice, LinkButton, ListCard, ListRow, Loading,
  Modal, Money, MoneyInput, PageHeader, SectionTitle, SignedMoney, Stat, StickyActions, Tabs, Textarea,
} from '../components/ui'
import {
  addOpportunityOffer, convertOpportunity, discardOpportunity, getOpportunity, listOpportunities, reopenOpportunity,
  saveOpportunity,
} from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate, formatDateTime, today } from '../lib/dates'
import { estimateDeal, formatPct, minimumPrice } from '../lib/deal-math'
import { errorMessage } from '../lib/errors'
import { centsToDecimal, centsToInput, formatCents, parseMoneyToCents, toCents } from '../lib/money'
import { OPPORTUNITY_LABELS, type Opportunity, type OpportunityStatus } from '../lib/types'
import { CategorySelect, CostRowsEditor, optionalMoney, type CostRow } from './Inventory'

const cents = (v: string | null | undefined) => (v == null ? null : toCents(v))

/** Preço de compra considerado na simulação: o que pretende pagar, senão o anunciado. */
function buyPrice(o: Pick<Opportunity, 'target_price' | 'asking_price'>) {
  return cents(o.target_price) ?? cents(o.asking_price)
}

function estimateOf(o: Pick<Opportunity, 'target_price' | 'asking_price' | 'expected_costs' | 'expected_sale_price'>) {
  return estimateDeal({ acquisition: buyPrice(o), investments: toCents(o.expected_costs), salePrice: cents(o.expected_sale_price) })
}

const STATUS_TONE: Record<OpportunityStatus, 'blue' | 'amber' | 'neutral' | 'red' | 'green'> = {
  watching: 'neutral', negotiating: 'blue', acquired: 'green', discarded: 'red',
}

type TabKey = 'open' | 'acquired' | 'discarded'
const TAB_STATUSES: Record<TabKey, OpportunityStatus[]> = {
  open: ['watching', 'negotiating'], acquired: ['acquired'], discarded: ['discarded'],
}

export function OpportunitiesListPage() {
  const { business, canOperate } = useBusiness()
  const [tab, setTab] = useState<TabKey>('open')
  const q = useQuery({ queryKey: ['opportunities', business.id, tab], queryFn: () => listOpportunities(business.id, TAB_STATUSES[tab]) })

  return (
    <div>
      <PageHeader title="Oportunidades" subtitle="Bens que você viu à venda e está avaliando. Nada aqui é estoque nem dinheiro até você comprar."
        actions={canOperate && <LinkButton to="/oportunidades/nova">Nova oportunidade</LinkButton>} />
      <Tabs label="Situação" value={tab} onChange={setTab}
        tabs={[{ key: 'open', label: 'Em aberto' }, { key: 'acquired', label: 'Comprados' }, { key: 'discarded', label: 'Descartados' }]} />
      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && q.data.length === 0 && (
        <EmptyState icon={ICONS.search}
          title={tab === 'open' ? 'Nenhuma oportunidade em aberto' : tab === 'acquired' ? 'Nenhuma oportunidade comprada ainda' : 'Nenhuma oportunidade descartada'}
          description={tab === 'open' ? 'Viu algo para revender? Anote aqui e veja quanto pode lucrar antes de fechar negócio.' : undefined}
          action={tab === 'open' && canOperate && <LinkButton to="/oportunidades/nova">Registrar oportunidade</LinkButton>} />
      )}
      {q.data && q.data.length > 0 && (
        <ListCard>
          {q.data.map((o) => {
            const e = estimateOf(o)
            return (
              <li key={o.id}>
                <ListRow to={`/oportunidades/${o.id}`} icon={ICONS.search} iconTone={o.status === 'discarded' ? 'neutral' : 'in'} muted={o.status === 'discarded'}
                  title={o.name}
                  subtitle={<><Badge tone={STATUS_TONE[o.status]}>{OPPORTUNITY_LABELS[o.status]}</Badge>{' '}
                    {o.asking_price != null && <>Anunciado <Money value={o.asking_price} /></>}</>}
                  right={e.result != null
                    ? <><p className="text-[12px] text-stone-500">resultado estimado</p><SignedMoney cents={e.result} className="font-semibold" /></>
                    : <p className="text-[13px] text-stone-500">sem estimativa</p>} />
              </li>
            )
          })}
        </ListCard>
      )}
      {q.data && <LimitNotice count={q.data.length} />}
    </div>
  )
}

interface OppForm {
  name: string; category_id: string; asking_price: string; target_price: string; expected_costs: string
  expected_sale_price: string; listing_url: string; notes: string
}
const emptyForm = (): OppForm => ({ name: '', category_id: '', asking_price: '', target_price: '', expected_costs: '', expected_sale_price: '', listing_url: '', notes: '' })
const toInput = (v: string | null) => centsToInput(v == null ? null : toCents(v))

/** Simulação ao vivo do negócio (mesmas fórmulas usadas no resto do app). */
function EstimatePanel({ buy, costs, sale }: { buy: number | null; costs: number; sale: number | null }) {
  const e = estimateDeal({ acquisition: buy, investments: costs, salePrice: sale })
  const min = e.totalCost != null ? minimumPrice({ totalCost: e.totalCost }) : null
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-live="polite">
      <Stat label="Custo total" value={e.totalCost == null ? '—' : formatCents(e.totalCost)} hint="compra + investimentos" />
      <Stat label="Resultado estimado" value={e.result == null ? '—' : <SignedMoney cents={e.result} />} tone={e.result != null && e.result < 0 ? 'negative' : undefined} />
      <Stat label="Margem sobre a venda" value={formatPct(e.marginPct)} />
      <Stat label="Retorno sobre o custo" value={formatPct(e.roiPct)} hint={min != null ? <>empata em {formatCents(min)}</> : undefined} />
    </div>
  )
}

export function OpportunityFormPage() {
  const { id } = useParams()
  const editing = Boolean(id)
  const { business } = useBusiness()
  const existing = useQuery({ queryKey: ['opportunity', id], queryFn: () => getOpportunity(id!), enabled: editing })
  if (editing && existing.isLoading) return <Loading />
  if (editing && (existing.error || !existing.data)) return <ErrorState error={existing.error} onRetry={() => existing.refetch()} />
  const o = existing.data?.opportunity
  const initial: OppForm = o ? {
    name: o.name, category_id: o.category_id ?? '', asking_price: toInput(o.asking_price), target_price: toInput(o.target_price),
    expected_costs: toCents(o.expected_costs) ? toInput(o.expected_costs) : '', expected_sale_price: toInput(o.expected_sale_price),
    listing_url: o.listing_url ?? '', notes: o.notes ?? '',
  } : emptyForm()
  return <OpportunityForm key={id ?? 'new'} businessId={business.id} id={id} initial={initial} />
}

function OpportunityForm({ businessId, id, initial }: { businessId: string; id?: string; initial: OppForm }) {
  const navigate = useNavigate()
  const invalidate = useInvalidateAll()
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [clientRef] = useState(newClientRef)
  const set = (k: keyof OppForm) => (v: string) => setForm((f) => ({ ...f, [k]: v }))
  const mutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => saveOpportunity(businessId, data, { id, clientRef: id ? undefined : clientRef }),
    onSuccess: (newId) => { invalidate(); navigate(`/oportunidades/${newId}`, { replace: true }) },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    const errs: Record<string, string> = {}
    const money: Record<string, string | null> = {}
    for (const k of ['asking_price', 'target_price', 'expected_costs', 'expected_sale_price'] as const) {
      const v = optionalMoney(form[k])
      if (v === undefined) errs[k] = 'Valor inválido.'
      else money[k] = v
    }
    if (!form.name.trim()) errs.name = 'Informe o que é o bem.'
    const url = form.listing_url.trim()
    if (url && !/^https?:\/\//i.test(url)) errs.listing_url = 'Cole o link completo, começando com https://'
    setErrors(errs)
    if (Object.keys(errs).length) return
    mutation.mutate({ name: form.name.trim(), category_id: form.category_id || null, ...money, listing_url: url || null, notes: form.notes.trim() || null })
  }

  const buy = parseMoneyToCents(form.target_price) ?? parseMoneyToCents(form.asking_price)
  return (
    <form onSubmit={submit} noValidate className="max-w-2xl">
      <PageHeader title={id ? 'Editar oportunidade' : 'Nova oportunidade'} back={id ? `/oportunidades/${id}` : '/oportunidades'}
        subtitle="Simule antes de comprar: o resultado aparece enquanto você digita." />
      <Card className="mb-4 flex flex-col gap-4">
        <Field label="O que é" error={errors.name}>{(fid) => <Input id={fid} value={form.name} onChange={(e) => set('name')(e.target.value)} maxLength={160} placeholder="Ex.: Bicicleta aro 29" autoFocus={!id} />}</Field>
        <Field label="Categoria" optional>{() => <CategorySelect value={form.category_id} onChange={set('category_id')} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Preço anunciado" optional error={errors.asking_price}>{(fid) => <MoneyInput id={fid} value={form.asking_price} onChange={(e) => set('asking_price')(e.target.value)} />}</Field>
          <Field label="Quanto pretende pagar" optional error={errors.target_price}>{(fid) => <MoneyInput id={fid} value={form.target_price} onChange={(e) => set('target_price')(e.target.value)} />}</Field>
          <Field label="Gastos previstos" optional error={errors.expected_costs} hint="Conserto, peças, frete.">{(fid) => <MoneyInput id={fid} value={form.expected_costs} onChange={(e) => set('expected_costs')(e.target.value)} />}</Field>
          <Field label="Revender por" optional error={errors.expected_sale_price}>{(fid) => <MoneyInput id={fid} value={form.expected_sale_price} onChange={(e) => set('expected_sale_price')(e.target.value)} />}</Field>
        </div>
      </Card>
      <div className="mb-4"><EstimatePanel buy={buy} costs={parseMoneyToCents(form.expected_costs) ?? 0} sale={parseMoneyToCents(form.expected_sale_price)} /></div>
      <Card className="mb-4 flex flex-col gap-4">
        <Field label="Link do anúncio" optional error={errors.listing_url}>{(fid) => <Input id={fid} type="url" inputMode="url" value={form.listing_url} onChange={(e) => set('listing_url')(e.target.value)} maxLength={500} placeholder="https://" />}</Field>
        <Field label="Observações" optional>{(fid) => <Textarea id={fid} value={form.notes} onChange={(e) => set('notes')(e.target.value)} maxLength={2000} rows={3} placeholder="Estado, vendedor, onde fica…" />}</Field>
      </Card>
      {mutation.error && <div className="mb-3"><Alert>{errorMessage(mutation.error)}</Alert></div>}
      <StickyActions><Button type="submit" loading={mutation.isPending} className="w-full text-base">Salvar oportunidade</Button></StickyActions>
    </form>
  )
}

export function OpportunityDetailPage() {
  const { id = '' } = useParams()
  const { canOperate } = useBusiness()
  const q = useQuery({ queryKey: ['opportunity', id], queryFn: () => getOpportunity(id) })
  const [modal, setModal] = useState<null | 'offer' | 'convert' | 'discard'>(null)
  const invalidate = useInvalidateAll()
  const reopen = useMutation({ mutationFn: () => reopenOpportunity(id), onSuccess: invalidate })

  if (q.isLoading) return <Loading />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const { opportunity: o, offers } = q.data
  const open = o.status === 'watching' || o.status === 'negotiating'

  return (
    <div className="max-w-3xl">
      <PageHeader title={o.name} back="/oportunidades"
        subtitle={<><Badge tone={STATUS_TONE[o.status]}>{OPPORTUNITY_LABELS[o.status]}</Badge> · registrada em {formatDate(o.created_at.slice(0, 10))}</>} />

      {o.status === 'acquired' && o.inventory_item_id && (
        <div className="mb-4"><Alert tone="success">Comprado em {formatDateTime(o.acquired_at!)}. <Link className="font-semibold underline" to={`/estoque/${o.inventory_item_id}`}>Ver o negócio</Link></Alert></div>
      )}
      {o.status === 'discarded' && (
        <div className="mb-4"><Alert tone="warning">Descartada{o.discard_reason ? `: ${o.discard_reason}` : '.'}</Alert></div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Preço anunciado" value={<Money value={o.asking_price} />} />
        <Stat label="Pretende pagar" value={<Money value={o.target_price} />} />
        <Stat label="Gastos previstos" value={<Money value={o.expected_costs} />} />
        <Stat label="Revender por" value={<Money value={o.expected_sale_price} />} />
      </div>
      <div className="mb-5"><EstimatePanel buy={buyPrice(o)} costs={toCents(o.expected_costs)} sale={cents(o.expected_sale_price)} /></div>

      {canOperate && open && (
        <div className="mb-5 flex flex-col gap-3">
          <Button className="w-full text-base" onClick={() => setModal('convert')}>Comprei</Button>
          <div className="grid grid-cols-3 gap-2">
            <Button variant="secondary" onClick={() => setModal('offer')}>Proposta</Button>
            <LinkButton variant="secondary" to={`/oportunidades/${o.id}/editar`}>Editar</LinkButton>
            <Button variant="danger-soft" onClick={() => setModal('discard')}>Descartar</Button>
          </div>
        </div>
      )}
      {canOperate && o.status === 'discarded' && (
        <div className="mb-5">
          <Button variant="secondary" loading={reopen.isPending} onClick={() => reopen.mutate()}>Reabrir oportunidade</Button>
          {reopen.error && <div className="mt-2"><Alert>{errorMessage(reopen.error)}</Alert></div>}
        </div>
      )}

      {(o.listing_url || o.notes) && (
        <Card className="mb-4">
          {o.listing_url && <p className="text-sm"><a href={o.listing_url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold break-all text-brand-700 underline">Abrir anúncio</a></p>}
          {o.notes && <p className="mt-2 text-sm whitespace-pre-line text-stone-700">{o.notes}</p>}
        </Card>
      )}

      <Card>
        <SectionTitle>Negociação</SectionTitle>
        {offers.length === 0 ? <p className="text-sm text-stone-600">Nenhuma proposta registrada.</p> : (
          <ul className="divide-y divide-stone-100">
            {offers.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <div>
                  <p className="font-medium">{f.side === 'mine' ? 'Você ofereceu' : 'Vendedor pediu'}</p>
                  <p className="text-[13px] text-stone-600">{formatDateTime(f.created_at)}{f.note && ` · ${f.note}`}</p>
                </div>
                <Money value={f.amount} className="font-semibold" />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {modal === 'offer' && <OfferModal id={o.id} onClose={() => setModal(null)} />}
      {modal === 'discard' && <DiscardModal id={o.id} onClose={() => setModal(null)} />}
      {modal === 'convert' && <ConvertModal opportunity={o} lastOffer={offers.at(-1)?.amount ?? null} onClose={() => setModal(null)} />}
    </div>
  )
}

function OfferModal({ id, onClose }: { id: string; onClose: () => void }) {
  const invalidate = useInvalidateAll()
  const [side, setSide] = useState<'mine' | 'theirs'>('mine')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const m = useMutation({ mutationFn: (value: string) => addOpportunityOffer(id, side, value, note.trim() || null), onSuccess: () => { invalidate(); onClose() } })
  function submit(e: FormEvent) {
    e.preventDefault()
    const c = parseMoneyToCents(amount)
    if (!c || c <= 0) return setError('Informe um valor maior que zero.')
    setError('')
    m.mutate(centsToDecimal(c))
  }
  return (
    <Modal open title="Registrar proposta" onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Tabs label="Quem propôs" value={side} onChange={setSide} tabs={[{ key: 'mine', label: 'Eu ofereci' }, { key: 'theirs', label: 'Vendedor pediu' }]} />
        <Field label="Valor" error={error}>{(fid) => <MoneyInput id={fid} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />}</Field>
        <Field label="Observação" optional>{(fid) => <Input id={fid} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Ex.: à vista no Pix" />}</Field>
        {m.error && <Alert>{errorMessage(m.error)}</Alert>}
        <Button type="submit" loading={m.isPending}>Salvar proposta</Button>
      </form>
    </Modal>
  )
}

function DiscardModal({ id, onClose }: { id: string; onClose: () => void }) {
  const invalidate = useInvalidateAll()
  const [reason, setReason] = useState('')
  const m = useMutation({ mutationFn: () => discardOpportunity(id, reason.trim() || null), onSuccess: () => { invalidate(); onClose() } })
  return (
    <Modal open title="Descartar oportunidade" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-stone-600">Ela sai da lista em aberto, mas fica guardada em “Descartados” e pode ser reaberta.</p>
        <Field label="Motivo" optional>{(fid) => <Input id={fid} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Ex.: preço alto, já vendido" />}</Field>
        {m.error && <Alert>{errorMessage(m.error)}</Alert>}
        <Button variant="danger" loading={m.isPending} onClick={() => m.mutate()}>Descartar</Button>
      </div>
    </Modal>
  )
}

function ConvertModal({ opportunity: o, lastOffer, onClose }: { opportunity: Opportunity; lastOffer: string | null; onClose: () => void }) {
  const navigate = useNavigate()
  const invalidate = useInvalidateAll()
  const [paid, setPaid] = useState(toInput(lastOffer ?? o.target_price ?? o.asking_price))
  const [listed, setListed] = useState(toInput(o.expected_sale_price))
  const [date, setDate] = useState(today())
  const [costs, setCosts] = useState<CostRow[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const m = useMutation({
    mutationFn: (data: Record<string, unknown>) => convertOpportunity(o.id, data),
    onSuccess: (itemId) => { invalidate(); navigate(`/estoque/${itemId}`) },
  })
  function submit(e: FormEvent) {
    e.preventDefault()
    const errs: Record<string, string> = {}
    const paidCents = parseMoneyToCents(paid)
    if (paidCents == null) errs.paid = 'Informe quanto você pagou.'
    const listedValue = optionalMoney(listed)
    if (listedValue === undefined) errs.listed = 'Valor inválido.'
    if (date > today()) errs.date = 'A data não pode ser no futuro.'
    const additions: { description: string; amount: string }[] = []
    for (const c of costs.filter((c) => c.description.trim() || c.amount.trim())) {
      const v = parseMoneyToCents(c.amount)
      if (!c.description.trim() || !v || v <= 0) { errs.costs = 'Cada gasto precisa de descrição e valor maior que zero.'; break }
      additions.push({ description: c.description.trim(), amount: centsToDecimal(v) })
    }
    setErrors(errs)
    if (Object.keys(errs).length) return
    m.mutate({ unit_cost: centsToDecimal(paidCents!), listed_price: listedValue, acquired_on: date, cost_additions: additions })
  }
  return (
    <Modal open title="Comprei!" onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-stone-600">Vira um negócio no seu estoque. Gastos <strong>já feitos</strong> entram no custo; os que ainda vai fazer, lance depois em “Acrescentar custo”.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quanto pagou" error={errors.paid}>{(fid) => <MoneyInput id={fid} value={paid} onChange={(e) => setPaid(e.target.value)} autoFocus />}</Field>
          <Field label="Data" error={errors.date}>{(fid) => <Input id={fid} type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />}</Field>
        </div>
        <Field label="Vender por" optional error={errors.listed}>{(fid) => <MoneyInput id={fid} value={listed} onChange={(e) => setListed(e.target.value)} />}</Field>
        <CostRowsEditor rows={costs} onChange={setCosts} error={errors.costs} />
        {m.error && <Alert>{errorMessage(m.error)}</Alert>}
        <Button type="submit" loading={m.isPending}>Registrar compra</Button>
      </form>
    </Modal>
  )
}
