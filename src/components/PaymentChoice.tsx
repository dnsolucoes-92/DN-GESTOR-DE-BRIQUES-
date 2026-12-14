import { formatCents } from '../lib/money'
import { Field, Input, MoneyInput } from './ui'
import { MethodSelect } from './ops'

export type PayMode = 'all' | 'part' | 'later'
export interface PayState { mode: PayMode; amount: string; method: string; date: string }

export function effectivePayMode(mode: PayMode, totalCents: number): PayMode {
  return totalCents === 0 ? 'later' : mode
}

/** Escolha rápida: tudo agora / parte agora / depois. */
export function PaymentChoice({ value, onChange, totalCents, kind, error }: {
  value: PayState; onChange: (v: PayState) => void; totalCents: number; kind: 'sale' | 'purchase'; error?: string
}) {
  const verb = kind === 'sale' ? 'Recebeu' : 'Pagou'
  const options: { mode: PayMode; label: string; hint: string }[] = [
    { mode: 'all', label: `${verb} tudo`, hint: 'à vista' },
    { mode: 'part', label: `${verb} uma parte`, hint: 'entrada' },
    { mode: 'later', label: kind === 'sale' ? 'Vai receber depois' : 'Vai pagar depois', hint: 'fiado' },
  ]
  // Com total zero não há o que lançar: a escolha fica visível e ativa, e os
  // campos de valor aparecem assim que houver itens (o envio usa effectivePayMode).
  const empty = totalCents === 0
  const title = kind === 'sale' ? 'Recebimento' : 'Pagamento'

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-base font-semibold text-stone-900">{title}</legend>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={title}>
        {options.map((o) => {
          const on = value.mode === o.mode
          return (
            <button key={o.mode} type="button" role="radio" aria-checked={on} onClick={() => onChange({ ...value, mode: o.mode })}
              className={`relative flex min-h-16 flex-col items-start justify-center rounded-xl px-3 py-2 text-left text-[13px] leading-tight font-semibold transition active:scale-[0.98] sm:text-sm ${on ? 'bg-brand-50 text-brand-900 ring-2 ring-brand-600' : 'bg-white text-stone-800 ring-1 ring-stone-200 hover:ring-stone-300'}`}>
              {o.label}
              <span className={`mt-0.5 text-xs font-medium ${on ? 'text-brand-700' : 'text-stone-500'}`}>{o.hint}</span>
              {on && <span aria-hidden className="absolute top-1.5 right-1.5 grid size-4 place-items-center rounded-full bg-brand-600 text-[10px] text-white">✓</span>}
            </button>
          )
        })}
      </div>
      {empty && value.mode !== 'later' && <p className="text-[13px] text-stone-600">O valor aparece aqui quando você adicionar as peças.</p>}
      {!empty && value.mode !== 'later' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {value.mode === 'part'
            ? <Field label="Valor" error={error}>{(id) => <MoneyInput id={id} value={value.amount} onChange={(e) => onChange({ ...value, amount: e.target.value })} />}</Field>
            : <div className="flex flex-col gap-1.5"><span className="text-sm font-medium text-stone-800">Valor</span><span className="flex min-h-11 items-center text-lg font-bold tabular">{formatCents(totalCents)}</span></div>}
          <Field label="Forma" optional>{(id) => <MethodSelect id={id} value={value.method} onChange={(m) => onChange({ ...value, method: m })} />}</Field>
          <Field label="Data">{(id) => <Input id={id} type="date" value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value })} />}</Field>
        </div>
      )}
    </fieldset>
  )
}
