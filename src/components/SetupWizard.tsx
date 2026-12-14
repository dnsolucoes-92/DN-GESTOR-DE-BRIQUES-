import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { createBusiness } from '../lib/api'
import { errorMessage } from '../lib/errors'
import { SEGMENTS, normalizeCategories, segmentById } from '../lib/segments'
import { Alert, Button, Field, Input } from './ui'

/**
 * Configuração guiada do negócio em 2 passos:
 *   1. nome + o que compra e vende (segmento);
 *   2. categorias sugeridas (editáveis) e módulos opcionais.
 * Tudo é criado numa única chamada ao servidor (create_business).
 */
export function SetupWizard({ onCreated, onCancel }: { onCreated: (id: string) => void | Promise<void>; onCancel?: () => void }) {
  const [step, setStep] = useState<1 | 2>(1)
  const [name, setName] = useState('')
  const [segment, setSegment] = useState<string>()
  const [categories, setCategories] = useState<string[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [custom, setCustom] = useState('')
  const [moduleExpenses, setModuleExpenses] = useState(false)
  const [moduleContacts, setModuleContacts] = useState(false)

  const mutation = useMutation({
    mutationFn: () => createBusiness({
      name: name.trim(),
      segment: segment ?? null,
      categories: normalizeCategories(categories.filter((c) => selected.has(c))),
      moduleExpenses,
      moduleContacts,
    }),
    onSuccess: onCreated,
  })

  function chooseSegment(id: string) {
    setSegment(id)
    const cats = segmentById(id)?.categories ?? []
    setCategories(cats)
    setSelected(new Set(cats))
  }

  function toggle(cat: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(cat)) next.delete(cat)
      else next.add(cat)
      return next
    })
  }

  function addCustom(e?: FormEvent) {
    e?.preventDefault()
    const [cat] = normalizeCategories([custom])
    if (!cat) return
    const existing = categories.find((c) => c.toLocaleLowerCase('pt-BR') === cat.toLocaleLowerCase('pt-BR'))
    if (!existing) setCategories((prev) => [...prev, cat])
    setSelected((prev) => new Set(prev).add(existing ?? cat))
    setCustom('')
  }

  if (step === 1) {
    return (
      <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); if (name.trim() && segment) setStep(2) }}>
        <StepTitle step={1} title="Seu negócio" subtitle="Leva menos de um minuto. Tudo pode ser mudado depois." />
        <Field label="Nome do negócio">
          {(id) => <Input id={id} required maxLength={120} placeholder="Ex.: Briques do Zé" value={name} onChange={(e) => setName(e.target.value)} autoFocus />}
        </Field>
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-stone-700">O que você compra e vende?</legend>
          <div className="grid grid-cols-2 gap-2">
            {SEGMENTS.map((s) => (
              <label key={s.id}
                className={`cursor-pointer rounded-lg border px-3 py-2 text-left transition-colors has-focus-visible:ring-2 has-focus-visible:ring-brand-600/40 ${segment === s.id ? 'border-brand-600 bg-brand-50' : 'border-stone-200 hover:border-stone-300'}`}>
                <input type="radio" name="segment" value={s.id} checked={segment === s.id} onChange={() => chooseSegment(s.id)} className="sr-only" />
                <span className="block text-sm font-medium">{s.label}</span>
                <span className="block text-[13px] text-stone-600">{s.example}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-2">
          <Button type="submit" disabled={!name.trim() || !segment}>Continuar</Button>
          {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancelar</Button>}
        </div>
      </form>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <StepTitle step={2} title="Organize seu estoque" subtitle="Categorias ajudam a achar mercadorias. Desmarque o que não usa ou crie as suas." />
      <div>
        {categories.length > 0 ? (
          <ul className="flex flex-wrap gap-2" aria-label="Categorias">
            {categories.map((c) => (
              <li key={c}>
                <button type="button" aria-pressed={selected.has(c)} onClick={() => toggle(c)}
                  className={`rounded-full border px-3 py-1 text-sm ${selected.has(c) ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-stone-200 text-stone-400 line-through'}`}>
                  {c}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-stone-500">Nenhuma categoria ainda. Adicione abaixo ou deixe para depois.</p>}
        <form className="mt-3 flex gap-2" onSubmit={addCustom}>
          <Input aria-label="Nova categoria" placeholder="Nova categoria" maxLength={60} value={custom} onChange={(e) => setCustom(e.target.value)} />
          <Button type="submit" variant="secondary" disabled={!custom.trim()}>Adicionar</Button>
        </form>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-stone-700">Quer controlar mais alguma coisa?</legend>
        <p className="-mt-1 mb-1 text-[13px] text-stone-600">Compras, vendas, estoque e o que falta receber/pagar já vêm prontos.</p>
        <Toggle checked={moduleContacts} onChange={setModuleContacts} label="Contatos" hint="Agenda de clientes e fornecedores com histórico." />
        <Toggle checked={moduleExpenses} onChange={setModuleExpenses} label="Despesas" hint="Gastos do negócio (frete, aluguel, anúncios) no resultado." />
      </fieldset>

      {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
      <div className="flex flex-col gap-2">
        <Button onClick={() => mutation.mutate()} loading={mutation.isPending}>Começar a usar</Button>
        <Button variant="ghost" onClick={() => setStep(1)} disabled={mutation.isPending}>Voltar</Button>
      </div>
    </div>
  )
}

function StepTitle({ step, title, subtitle }: { step: number; title: string; subtitle: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-brand-700">Passo {step} de 2</p>
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-stone-500">{subtitle}</p>
    </div>
  )
}

export function Toggle({ checked, onChange, label, hint, disabled }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean
}) {
  return (
    <label className={`flex items-start gap-3 rounded-lg border border-stone-200 px-3 py-2 ${disabled ? 'opacity-60' : 'cursor-pointer hover:border-stone-300'}`}>
      <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-[13px] text-stone-600">{hint}</span>}
      </span>
    </label>
  )
}
