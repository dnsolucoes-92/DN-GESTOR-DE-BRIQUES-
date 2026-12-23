import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { updateInventoryItem } from '../lib/api'
import { estimateDeal, formatPct, minimumPrice } from '../lib/deal-math'
import { errorMessage } from '../lib/errors'
import { centsToDecimal, formatCents, parseMoneyToCents, toCents } from '../lib/money'
import type { InventoryItem } from '../lib/types'
import { useInvalidateAll } from './ops'
import { Alert, Badge, Button, Card, Field, Input, Modal, MoneyInput, SectionTitle, SignedMoney } from './ui'

/** Estado operacional derivado dos dados (sem coluna paralela que possa divergir). */
export function dealStage(i: InventoryItem): { label: string; tone: 'green' | 'blue' | 'amber' | 'neutral' } {
  if (i.archived_at) return { label: 'Arquivado', tone: 'neutral' }
  if (i.quantity_on_hand <= 0) return { label: 'Vendido / baixado', tone: 'green' }
  if (i.listed_price != null || i.suggested_price != null) return { label: 'À venda', tone: 'blue' }
  return { label: 'Em preparação', tone: 'amber' }
}

export function PricingCard({ item: i, canOperate }: { item: InventoryItem; canOperate: boolean }) {
  const [calc, setCalc] = useState(false)
  const cost = i.unit_total_cost == null ? null : toCents(i.unit_total_cost)
  const price = i.listed_price ?? i.suggested_price
  const e = estimateDeal({ acquisition: cost, investments: 0, salePrice: price == null ? null : toCents(price) })
  const minCents = i.min_price == null ? null : toCents(i.min_price)
  const belowMin = minCents != null && price != null && toCents(price) < minCents
  const stage = dealStage(i)

  return (
    <Card className="mb-4">
      <SectionTitle action={<Badge tone={stage.tone}>{stage.label}</Badge>}>Preço e resultado</SectionTitle>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm md:grid-cols-4">
        <div><dt className="text-stone-600">Resultado por unidade</dt><dd className="font-semibold">{e.result == null ? '—' : <SignedMoney cents={e.result} />}</dd></div>
        <div><dt className="text-stone-600">Margem sobre a venda</dt><dd className="font-semibold">{formatPct(e.marginPct)}</dd></div>
        <div><dt className="text-stone-600">Retorno sobre o custo</dt><dd className="font-semibold">{formatPct(e.roiPct)}</dd></div>
        <div><dt className="text-stone-600">Preço mínimo</dt><dd className="font-semibold">{minCents == null ? 'Não definido' : formatCents(minCents)}</dd></div>
      </dl>
      {belowMin && <div className="mt-3"><Alert tone="warning">O preço de venda está abaixo do seu preço mínimo.</Alert></div>}
      {e.result == null && <p className="mt-3 text-[13px] text-stone-600">{cost == null ? 'Informe o custo de aquisição para ver o resultado.' : 'Defina o preço de venda para ver o resultado.'}</p>}
      {canOperate && !i.archived_at && cost != null && i.quantity_on_hand > 0 && (
        <Button variant="secondary" className="mt-3" onClick={() => setCalc(true)}>Calcular preço mínimo</Button>
      )}
      {calc && cost != null && <MinPriceModal item={i} unitCost={cost} onClose={() => setCalc(false)} />}
    </Card>
  )
}

function MinPriceModal({ item, unitCost, onClose }: { item: InventoryItem; unitCost: number; onClose: () => void }) {
  const invalidate = useInvalidateAll()
  const [fee, setFee] = useState('')
  const [fixed, setFixed] = useState('')
  const [profit, setProfit] = useState('')
  const feePct = fee.trim() === '' ? 0 : Number(fee.replace(',', '.'))
  const feeOk = Number.isFinite(feePct) && feePct >= 0 && feePct < 100
  const fixedC = fixed.trim() === '' ? 0 : parseMoneyToCents(fixed)
  const profitC = profit.trim() === '' ? 0 : parseMoneyToCents(profit)
  const valid = feeOk && fixedC != null && profitC != null
  const min = valid ? minimumPrice({ totalCost: unitCost, fixedCosts: fixedC!, minProfit: profitC!, feePct }) : null
  const save = useMutation({
    mutationFn: (value: string | null) => updateInventoryItem(item.id, { min_price: value }),
    onSuccess: () => { invalidate(); onClose() },
  })
  function submit(e: FormEvent) {
    e.preventDefault()
    if (min != null) save.mutate(centsToDecimal(min))
  }
  return (
    <Modal open title="Preço mínimo" onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-stone-600">Custo desta peça: <strong>{formatCents(unitCost)}</strong>. O mínimo cobre o custo, as despesas da venda e o lucro que você não abre mão, já descontando a taxa.</p>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Taxa (%)" optional error={feeOk ? undefined : 'Entre 0 e 99'}>{(id) => <Input id={id} inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="0" />}</Field>
          <Field label="Despesas" optional error={fixedC == null ? 'Inválido' : undefined}>{(id) => <MoneyInput id={id} value={fixed} onChange={(e) => setFixed(e.target.value)} />}</Field>
          <Field label="Lucro mínimo" optional error={profitC == null ? 'Inválido' : undefined}>{(id) => <MoneyInput id={id} value={profit} onChange={(e) => setProfit(e.target.value)} />}</Field>
        </div>
        <p className="rounded-xl bg-stone-50 px-4 py-3 text-center" aria-live="polite">
          <span className="block text-[13px] text-stone-600">Venda por no mínimo</span>
          <span className="text-2xl font-bold tabular">{min == null ? '—' : formatCents(min)}</span>
        </p>
        {save.error && <Alert>{errorMessage(save.error)}</Alert>}
        <Button type="submit" disabled={min == null} loading={save.isPending}>Guardar como preço mínimo</Button>
        {item.min_price != null && <Button type="button" variant="ghost" onClick={() => save.mutate(null)}>Remover preço mínimo</Button>}
      </form>
    </Modal>
  )
}
