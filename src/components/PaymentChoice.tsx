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
  const options: { mode: PayMode; label: string }[] = [
    { mode: 'all', label: `${verb} tudo` },
    { mode: 'part', label: `${verb} uma parte` },
    { mode: 'later', label: kind === 'sale' ? 'Vai receber depois' : 'Vai pagar depois' },
  ]
  // Com total zero só faz sentido "depois"; a escolha do usuário é preservada
  // e volta a valer assim que houver itens (não altera o estado).
  const mode = effectivePayMode(value.mode, totalCents)

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium text-stone-700">{kind === 'sale' ? 'Recebimento' : 'Pagamento'}</legend>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={kind === 'sale' ? 'Recebimento' : 'Pagamento'}>
        {options.map((o) => (
          <button key={o.mode} type="button" role="radio" aria-checked={mode === o.mode}
            disabled={totalCents === 0 && o.mode !== 'later'}
            onClick={() => onChange({ ...value, mode: o.mode })}
            className={`rounded-lg border px-2 py-2 text-xs font-medium sm:text-sm disabled:opacity-40 ${mode === o.mode ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-stone-300 text-stone-600'}`}>
            {o.label}
          </button>
        ))}
      </div>
      {mode !== 'later' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {mode === 'part'
            ? <Field label="Valor" error={error}>{(id) => <MoneyInput id={id} value={value.amount} onChange={(e) => onChange({ ...value, amount: e.target.value })} />}</Field>
            : <div className="flex flex-col gap-1"><span className="text-sm font-medium text-stone-700">Valor</span><span className="py-2 font-semibold tabular">{formatCents(totalCents)}</span></div>}
          <Field label="Forma" optional>{(id) => <MethodSelect id={id} value={value.method} onChange={(m) => onChange({ ...value, method: m })} />}</Field>
          <Field label="Data">{(id) => <Input id={id} type="date" value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value })} />}</Field>
        </div>
      )}
    </fieldset>
  )
}
