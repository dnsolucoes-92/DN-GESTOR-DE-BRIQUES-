import { useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContact, listContacts, registerPayment, reversePayment } from '../lib/api'
import { useBusiness } from '../lib/business'
import { PERIOD_LABELS, formatDate, periodRange, today, type PeriodKey } from '../lib/dates'
import { errorMessage } from '../lib/errors'
import { centsToDecimal, centsToInput, formatCents, parseMoneyToCents, toCents } from '../lib/money'
import { METHOD_LABELS, STATUS_LABELS, type OperationStatus, type Payment, type PaymentMethod } from '../lib/types'
import { Alert, Badge, Button, Field, Input, Modal, Money, MoneyInput, Select, Textarea } from './ui'

/** Resumo de uma compra/venda: total em destaque, quanto já entrou/saiu e o que falta. */
export function OperationSummary({ kind, total, paid, balance, extra }: { kind: 'sale' | 'purchase'; total: string; paid: string; balance: string; extra?: ReactNode }) {
  const open = toCents(balance) > 0
  return (
    <section className="mb-4 rounded-2xl bg-white p-4 shadow-card">
      <p className="text-[13px] font-medium text-stone-600">Total</p>
      <p className="text-3xl font-bold tracking-tight tabular"><Money value={total} /></p>
      <div className="mt-3 grid grid-cols-2 gap-3 border-t border-stone-100 pt-3">
        <div><p className="text-[13px] text-stone-600">{kind === 'sale' ? 'Recebido' : 'Pago'}</p><p className="font-semibold"><Money value={paid} /></p></div>
        <div><p className="text-[13px] text-stone-600">{kind === 'sale' ? 'A receber' : 'A pagar'}</p><p className={`font-semibold ${open ? 'text-amber-700' : 'text-stone-900'}`}><Money value={balance} /></p></div>
      </div>
      {extra}
    </section>
  )
}

/** Invalida todos os dados do negócio após uma mutação (volume pequeno; prioriza consistência). */
export function useInvalidateAll() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries()
}

export function newClientRef(): string {
  return crypto.randomUUID()
}

export function StatusBadge({ status, balance }: { status: OperationStatus; balance?: string }) {
  if (status === 'cancelled') return <Badge tone="red">{STATUS_LABELS.cancelled}</Badge>
  if (status === 'draft') return <Badge tone="amber">{STATUS_LABELS.draft}</Badge>
  if (balance !== undefined && Number(balance) > 0) return <Badge tone="blue">Pendente</Badge>
  return <Badge tone="green">Quitada</Badge>
}

export function MethodSelect({ value, onChange, id }: { value: string; onChange: (v: string) => void; id?: string }) {
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Não informar</option>
      {(Object.keys(METHOD_LABELS) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
    </Select>
  )
}

export function ContactSelect({ value, onChange, label }: { value: string; onChange: (id: string) => void; label: string }) {
  const { business, canOperate } = useBusiness()
  const qc = useQueryClient()
  const contacts = useQuery({ queryKey: ['contacts', business.id], queryFn: () => listContacts(business.id) })
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const create = useMutation({
    mutationFn: () => createContact(business.id, { name: name.trim(), phone: phone.trim() || null }),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ['contacts'] })
      onChange(c.id)
      setCreating(false); setName(''); setPhone('')
    },
  })

  return (
    <Field label={label} optional>
      {(id) => creating ? (
        <div className="flex flex-col gap-2 rounded-lg border border-stone-200 bg-stone-50 p-3">
          <Input aria-label="Nome do contato" placeholder="Nome" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
          <Input aria-label="Telefone" placeholder="Telefone (opcional)" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} inputMode="tel" />
          {create.error && <Alert>{errorMessage(create.error)}</Alert>}
          <div className="flex gap-2">
            <Button type="button" onClick={() => create.mutate()} loading={create.isPending} disabled={!name.trim()}>Salvar contato</Button>
            <Button type="button" variant="ghost" onClick={() => setCreating(false)}>Cancelar</Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={contacts.isLoading}>
            <option value="">{contacts.isLoading ? 'Carregando…' : 'Não identificado'}</option>
            {contacts.data?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ''}</option>)}
          </Select>
          {canOperate && <Button type="button" variant="secondary" onClick={() => setCreating(true)} className="shrink-0">+ Novo</Button>}
        </div>
      )}
    </Field>
  )
}

/** Registra recebimento (venda) ou pagamento (compra) com o saldo como sugestão. */
export function PaymentModal({ open, onClose, saleId, purchaseId, balance }: {
  open: boolean; onClose: () => void; saleId?: string; purchaseId?: string; balance: string
}) {
  const invalidate = useInvalidateAll()
  const balanceCents = toCents(balance)
  const [amount, setAmount] = useState(centsToInput(balanceCents))
  const [paidOn, setPaidOn] = useState(today())
  const [method, setMethod] = useState('')
  const [notes, setNotes] = useState('')
  const [clientRef] = useState(newClientRef)
  const [fieldError, setFieldError] = useState<string>()
  const isSale = Boolean(saleId)

  const mutation = useMutation({
    mutationFn: (cents: number) => registerPayment({ saleId, purchaseId }, {
      amount: centsToDecimal(cents), paid_on: paidOn, method: method || null, notes: notes || null, client_ref: clientRef,
    }),
    onSuccess: () => { invalidate(); onClose() },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    const cents = parseMoneyToCents(amount)
    if (cents == null || cents <= 0) return setFieldError('Informe um valor maior que zero.')
    if (cents > balanceCents) return setFieldError(`O valor não pode passar do saldo (${formatCents(balanceCents)}).`)
    setFieldError(undefined)
    mutation.mutate(cents)
  }

  return (
    <Modal open={open} onClose={onClose} title={isSale ? 'Registrar recebimento' : 'Registrar pagamento'}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p className="rounded-xl bg-stone-50 px-3.5 py-2.5 text-sm text-stone-700">Saldo pendente: <strong><Money value={balance} /></strong></p>
        <Field label="Valor" error={fieldError}>{(id) => <MoneyInput id={id} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Data">{(id) => <Input id={id} type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required />}</Field>
          <Field label="Forma" optional>{(id) => <MethodSelect id={id} value={method} onChange={setMethod} />}</Field>
        </div>
        <Field label="Observação" optional>{(id) => <Input id={id} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />}</Field>
        {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={mutation.isPending}>Registrar</Button>
        </div>
      </form>
    </Modal>
  )
}

export function PaymentsList({ payments, canOperate }: { payments: Payment[]; canOperate: boolean }) {
  const invalidate = useInvalidateAll()
  const [reversing, setReversing] = useState<Payment | null>(null)
  const [reason, setReason] = useState('')
  const mutation = useMutation({
    mutationFn: () => reversePayment(reversing!.id, reason),
    onSuccess: () => { invalidate(); setReversing(null); setReason('') },
  })

  if (payments.length === 0) return <p className="text-sm text-stone-600">Nenhum valor lançado ainda.</p>
  return (
    <>
      <ul className="divide-y divide-stone-100">
        {payments.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <div className={p.reversed ? 'text-stone-400' : ''}>
              <p><Money value={p.amount} className={p.reversed ? 'line-through' : 'font-medium'} /> · {formatDate(p.paid_on)}{p.method && ` · ${METHOD_LABELS[p.method]}`}</p>
              {p.notes && <p className="text-[13px] text-stone-600">{p.notes}</p>}
              {p.reversed && <p className="text-[13px] text-red-700">Desfeito{p.reversal_reason ? `: ${p.reversal_reason}` : ''}</p>}
            </div>
            {canOperate && !p.reversed && (
              <Button variant="ghost" className="min-h-9 px-2 text-xs text-stone-600" onClick={() => { mutation.reset(); setReversing(p) }}>Desfazer</Button>
            )}
          </li>
        ))}
      </ul>
      <Modal open={Boolean(reversing)} onClose={() => setReversing(null)} title="Desfazer lançamento">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-stone-600">
            O lançamento de <strong><Money value={reversing?.amount} /></strong> continuará no histórico, marcado como desfeito, e o valor volta para o saldo pendente.
          </p>
          <Field label="Motivo" optional>{(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}</Field>
          {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <Button variant="ghost" onClick={() => setReversing(null)}>Voltar</Button>
            <Button variant="danger" loading={mutation.isPending} onClick={() => mutation.mutate()}>Desfazer lançamento</Button>
          </div>
        </div>
      </Modal>
    </>
  )
}

export interface Period { key: PeriodKey; from: string; to: string }

export function usePeriod(initial: Exclude<PeriodKey, 'custom'> = 'month') {
  return useState<Period>(() => ({ key: initial, ...periodRange(initial) }))
}

export function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select raised aria-label="Período" className="w-auto font-semibold" value={value.key} onChange={(e) => {
        const key = e.target.value as PeriodKey
        onChange(key === 'custom' ? { ...value, key } : { key, ...periodRange(key) })
      }}>
        {(Object.keys(PERIOD_LABELS) as PeriodKey[]).map((k) => <option key={k} value={k}>{PERIOD_LABELS[k]}</option>)}
      </Select>
      {value.key === 'custom' && (
        <>
          <Input raised aria-label="De" type="date" className="w-auto" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} />
          <span className="text-sm text-stone-600">até</span>
          <Input raised aria-label="Até" type="date" className="w-auto" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
        </>
      )}
    </div>
  )
}
