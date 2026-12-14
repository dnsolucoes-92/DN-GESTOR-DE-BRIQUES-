import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Link } from 'react-router'
import { errorMessage } from '../lib/errors'
import { formatCents, formatMoney } from '../lib/money'
import { ICONS, Icon } from './icons'

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'danger-soft'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white shadow-sm shadow-brand-900/20 hover:bg-brand-800 disabled:bg-stone-300 disabled:shadow-none',
  secondary: 'bg-white text-stone-800 ring-1 ring-stone-200 ring-inset hover:bg-stone-50 disabled:text-stone-400',
  danger: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-stone-300',
  'danger-soft': 'bg-red-50 text-red-700 hover:bg-red-100 disabled:text-stone-400',
  ghost: 'text-stone-700 hover:bg-stone-200/60 disabled:text-stone-400',
}
const BTN = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:active:scale-100'

export function Button({ variant = 'primary', loading, children, className = '', disabled, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button {...rest} disabled={disabled || loading} aria-busy={loading || undefined} className={`${BTN} ${VARIANTS[variant]} ${className}`}>
      {loading && <Spinner small />}
      {children}
    </button>
  )
}

export function LinkButton({ to, children, variant = 'primary', className = '' }: { to: string; children: ReactNode; variant?: Variant; className?: string }) {
  return <Link to={to} className={`${BTN} ${VARIANTS[variant]} ${className}`}>{children}</Link>
}

export function Spinner({ small }: { small?: boolean }) {
  return <span role="status" aria-label="Carregando" className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${small ? 'size-4' : 'size-6'}`} />
}

/** Esqueleto no formato de uma lista de cartões: a tela não "pisca" em branco. */
export function Loading({ label = 'Carregando…', rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-3 py-2">
      <div className="skeleton h-24 w-full rounded-2xl" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-card">
          <div className="skeleton size-10 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-2"><div className="skeleton h-3.5 w-2/3" /><div className="skeleton h-3 w-1/3" /></div>
          <div className="skeleton h-4 w-16" />
        </div>
      ))}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-800 ring-1 ring-red-200 ring-inset">
      <p className="font-semibold">Não foi possível carregar.</p>
      <p className="mt-1">{errorMessage(error)}</p>
      {onRetry && <Button variant="secondary" className="mt-3" onClick={onRetry}>Tentar novamente</Button>}
    </div>
  )
}

export function Alert({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'info' | 'warning' | 'success' }) {
  const tones = {
    error: 'bg-red-50 text-red-800 ring-red-200',
    info: 'bg-sky-50 text-sky-900 ring-sky-200',
    warning: 'bg-amber-50 text-amber-900 ring-amber-200',
    success: 'bg-brand-50 text-brand-900 ring-brand-200',
  }
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl px-3.5 py-2.5 text-sm ring-1 ring-inset ${tones[tone]}`}>{children}</div>
}

export function EmptyState({ title, description, action, icon = ICONS.box }: { title: string; description?: string; action?: ReactNode; icon?: string }) {
  return (
    <div className="animate-enter rounded-2xl bg-white px-6 py-10 text-center shadow-card">
      <span className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-700"><Icon d={icon} className="size-6" /></span>
      <p className="font-semibold text-stone-900">{title}</p>
      {description && <p className="mx-auto mt-1 max-w-md text-sm text-stone-600">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions, back }: { title: string; subtitle?: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      {/* Sem min-w-0: o título nunca quebra no meio da palavra; as ações descem de linha. */}
      <div className="flex-1">
        {back && (
          <Link to={back} className="-ml-1.5 mb-2 inline-flex items-center gap-0.5 rounded-lg py-1 pr-2 pl-1 text-sm font-medium text-stone-600 hover:bg-stone-200/60 hover:text-stone-900">
            <Icon d={ICONS.back} className="size-4" /> Voltar
          </Link>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-balance break-words text-stone-950">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-stone-600">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl bg-white p-4 shadow-card ${className}`}>{children}</section>
}

/** Título de seção dentro de cartões e páginas. */
export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="text-base font-semibold text-stone-900">{children}</h2>
      {action}
    </div>
  )
}

export function Field({ label, hint, error, children, optional }: { label: string; hint?: string; error?: string; optional?: boolean; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-stone-800">
        {label} {optional && <span className="font-normal text-stone-500">(opcional)</span>}
      </label>
      {children(id)}
      {hint && !error && <p className="text-[13px] text-stone-600">{hint}</p>}
      {error && <p className="text-[13px] font-medium text-red-700">{error}</p>}
    </div>
  )
}

/** Usa w-full por padrão, a menos que o chamador defina uma largura própria. */
function withWidth(base: string, extra = '') {
  return /(^|\s)w-/.test(extra) ? `${base} ${extra}` : `w-full ${base} ${extra}`
}

const inputBase = 'min-h-11 rounded-xl border-0 px-3.5 py-2 text-base text-stone-900 ring-1 ring-inset transition placeholder:text-stone-400 hover:ring-stone-300 focus:bg-white focus:ring-2 focus:ring-brand-600 focus:outline-none disabled:opacity-60 sm:text-sm'
/** Dentro de cartões: campo cinza. Sobre o fundo da página (`raised`): campo branco com sombra. */
const inputCls = `${inputBase} bg-stone-100 ring-transparent`
const raisedCls = `${inputBase} bg-white shadow-card ring-stone-200/70`

export function Input({ raised, ...props }: InputHTMLAttributes<HTMLInputElement> & { raised?: boolean }) {
  return <input {...props} className={withWidth(raised ? raisedCls : inputCls, props.className)} />
}

export function MoneyInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-sm font-medium text-stone-500">R$</span>
      <input {...props} inputMode="decimal" autoComplete="off" placeholder={props.placeholder ?? '0,00'} className={withWidth(`${inputCls} tabular pl-10`, props.className)} />
    </div>
  )
}

export function Select({ raised, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { raised?: boolean }) {
  return <select {...props} className={withWidth(`${raised ? raisedCls : inputCls} pr-8`, props.className)} />
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={2} {...props} className={withWidth(`${inputCls} py-2.5`, props.className)} />
}

export function Money({ value, className = '' }: { value: string | number | null | undefined; className?: string }) {
  return <span className={`tabular whitespace-nowrap ${className}`}>{value == null ? '—' : formatMoney(value)}</span>
}

/** Cor pelo sinal: positivo verde, negativo vermelho, zero neutro. */
function toneClass(cents: number, neutral = 'text-stone-900') {
  return cents > 0 ? 'text-brand-700' : cents < 0 ? 'text-red-600' : neutral
}

/** Valor com cor pelo sinal (saldo, lucro). */
export function SignedMoney({ cents, className = '' }: { cents: number; className?: string }) {
  return <span className={`tabular whitespace-nowrap ${toneClass(cents)} ${className}`}>{formatCents(cents)}</span>
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'green' | 'amber' | 'red' | 'blue' }) {
  const tones = {
    neutral: 'bg-stone-100 text-stone-700', green: 'bg-brand-50 text-brand-800',
    amber: 'bg-amber-50 text-amber-800', red: 'bg-red-50 text-red-700', blue: 'bg-sky-50 text-sky-800',
  }
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${tones[tone]}`}>{children}</span>
}

export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      className="sheet mx-0 mt-auto mb-0 max-h-[92dvh] w-full max-w-none rounded-t-3xl bg-white p-0 shadow-float sm:m-auto sm:w-[min(32rem,calc(100vw-2rem))] sm:rounded-3xl"
    >
      {open && (
        <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div aria-hidden className="mx-auto -mt-2 mb-3 h-1 w-10 rounded-full bg-stone-300 sm:hidden" />
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 className="text-lg font-bold tracking-tight">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Fechar" className="-m-1 grid size-9 place-items-center rounded-full bg-stone-100 text-stone-600 hover:bg-stone-200">✕</button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  )
}

export function Stat({ label, value, hint, tone, icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'positive' | 'negative' | 'warning'; icon?: string }) {
  const color = tone === 'positive' ? 'text-brand-700' : tone === 'negative' ? 'text-red-600' : tone === 'warning' ? 'text-amber-700' : 'text-stone-950'
  return (
    <div className="flex h-full flex-col rounded-2xl bg-white p-4 shadow-card">
      <p className="flex items-center gap-1.5 text-[13px] font-medium text-stone-600">{icon && <Icon d={icon} className="size-4 text-stone-400" />}{label}</p>
      <p className={`mt-1 text-xl font-bold tracking-tight tabular ${color}`}>{value}</p>
      {hint && <p className="mt-1 text-[13px] leading-snug text-stone-600">{hint}</p>}
    </div>
  )
}

/** Abas no estilo "pílula" que rolam de lado quando não cabem. */
export function Tabs<K extends string>({ tabs, value, onChange, label }: {
  tabs: readonly { key: K; label: string; count?: number; title?: string }[]; value: K; onChange: (k: K) => void; label: string
}) {
  return (
    <div role="tablist" aria-label={label} className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:px-0">
      {tabs.map((t) => {
        const on = t.key === value
        return (
          <button key={t.key} role="tab" type="button" aria-selected={on} title={t.title} onClick={() => onChange(t.key)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap transition ${on ? 'bg-stone-900 text-white shadow-sm' : 'bg-white text-stone-700 shadow-card hover:bg-stone-50'}`}>
            {t.label}
            {t.count != null && <span className={`rounded-full px-1.5 text-xs tabular ${on ? 'bg-white/20' : 'bg-stone-100 text-stone-600'}`}>{t.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** Linha de lista no estilo extrato: ícone redondo, texto e valor à direita. */
export function ListRow({ to, icon, iconTone = 'neutral', title, subtitle, right, muted }: {
  to?: string; icon?: string; iconTone?: 'in' | 'out' | 'neutral' | 'warn'; title: ReactNode; subtitle?: ReactNode; right?: ReactNode; muted?: boolean
}) {
  const tones = { in: 'bg-brand-50 text-brand-700', out: 'bg-stone-100 text-stone-700', neutral: 'bg-stone-100 text-stone-600', warn: 'bg-amber-50 text-amber-700' }
  const body = (
    <>
      {icon && <span aria-hidden className={`grid size-10 shrink-0 place-items-center rounded-full ${tones[iconTone]}`}><Icon d={icon} className="size-[18px]" /></span>}
      <div className="min-w-0 flex-1">
        <div className={`line-clamp-2 font-medium break-words ${muted ? 'text-stone-500' : 'text-stone-900'}`}>{title}</div>
        {subtitle && <div className="mt-0.5 text-[13px] text-stone-600">{subtitle}</div>}
      </div>
      {right && <div className="shrink-0 text-right">{right}</div>}
    </>
  )
  const cls = 'flex items-center gap-3 px-4 py-3'
  return to
    ? <Link to={to} className={`${cls} transition hover:bg-stone-50 active:bg-stone-100`}>{body}</Link>
    : <div className={cls}>{body}</div>
}

/** Agrupa ListRows num cartão com divisórias. */
export function ListCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <ul className={`divide-y divide-stone-100 overflow-hidden rounded-2xl bg-white shadow-card ${className}`}>{children}</ul>
}

/** Barra de ações que acompanha a rolagem no celular (acima do menu inferior). */
export function StickyActions({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[5] -mx-4 bg-gradient-to-t from-canvas from-70% to-canvas/0 px-4 pt-5 pb-1 lg:bottom-0 lg:mx-0 lg:px-0 lg:pb-4">
      {children}
    </div>
  )
}

export function LimitNotice({ count, limit = 500 }: { count: number; limit?: number }) {
  if (count < limit) return null
  return <p className="mt-2 text-[13px] text-stone-600">Mostrando os {limit} registros mais recentes.</p>
}
