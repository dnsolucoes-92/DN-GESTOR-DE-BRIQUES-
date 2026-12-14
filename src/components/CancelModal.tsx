import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { errorMessage } from '../lib/errors'
import { toCents } from '../lib/money'
import { useInvalidateAll } from './ops'
import { Alert, Button, Field, Modal, Money, Textarea } from './ui'

export function CancelModal({ open, onClose, kind, paid, onConfirm }: {
  open: boolean; onClose: () => void; kind: 'sale' | 'purchase'; paid: string
  onConfirm: (args: { reason: string; reverse: boolean; returnToStock: boolean }) => Promise<void>
}) {
  const invalidate = useInvalidateAll()
  const [reason, setReason] = useState('')
  const [reverse, setReverse] = useState(false)
  const [returnToStock, setReturnToStock] = useState(true)
  const hasPayments = toCents(paid) > 0
  const mutation = useMutation({
    mutationFn: () => onConfirm({ reason, reverse, returnToStock }),
    onSuccess: () => { invalidate(); onClose() },
  })
  const label = kind === 'sale' ? 'venda' : 'compra'

  return (
    <Modal open={open} onClose={onClose} title={`Cancelar ${label}`}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-stone-600">
          A {label} continuará no histórico como cancelada.{' '}
          {kind === 'purchase' && 'As mercadorias desta compra serão retiradas do estoque (só é possível se nenhuma unidade saiu).'}
        </p>
        {kind === 'sale' && (
          <label className="flex items-start gap-2.5 rounded-xl bg-stone-50 p-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={returnToStock} onChange={(e) => setReturnToStock(e.target.checked)} />
            <span>Devolver as mercadorias ao estoque</span>
          </label>
        )}
        {hasPayments && (
          <label className="flex items-start gap-2.5 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset">
            <input type="checkbox" className="mt-0.5 size-4 accent-amber-700" checked={reverse} onChange={(e) => setReverse(e.target.checked)} />
            <span>Desfazer os <strong><Money value={paid} /></strong> já {kind === 'sale' ? 'recebidos' : 'pagos'} (obrigatório para cancelar)</span>
          </label>
        )}
        <Field label="Motivo" optional>{(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}</Field>
        {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onClose}>Voltar</Button>
          <Button variant="danger" loading={mutation.isPending} disabled={hasPayments && !reverse} onClick={() => mutation.mutate()}>Cancelar {label}</Button>
        </div>
      </div>
    </Modal>
  )
}
