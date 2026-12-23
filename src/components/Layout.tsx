import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { isPlatformAdmin } from '../lib/api'
import { BRAND } from '../lib/brand'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'
import { useBusiness } from '../lib/business'
import { supabase } from '../lib/supabase'
import { plural } from '../lib/text'
import { ICONS, Icon, Logo } from './icons'
import { Modal } from './ui'

type NavItem = {
  to: string; label: string; short?: string; icon: string; module?: 'expenses' | 'contacts'
  /** Outros caminhos que acendem o item (ex.: detalhe de venda acende Movimentações). */
  match?: string[]
}

/** Menu principal: só o que se usa todo dia. */
const MAIN: NavItem[] = [
  { to: '/', label: 'Início', icon: ICONS.home },
  { to: '/oportunidades', label: 'Oportunidades', short: 'Oportun.', icon: ICONS.search },
  { to: '/estoque', label: 'Negócios', icon: ICONS.box },
  { to: '/dinheiro', label: 'Financeiro', icon: ICONS.money },
]
/** Fora do menu principal: rodapé no computador, "Mais" no celular. */
const SECONDARY: NavItem[] = [
  { to: '/movimentacoes', label: 'Compras e vendas', icon: ICONS.moves, match: ['/vendas', '/compras'] },
  { to: '/contatos', label: 'Contatos', module: 'contacts', icon: ICONS.contacts },
  { to: '/configuracoes', label: 'Configurações', icon: ICONS.settings },
]

/** Atalhos do botão "+": as coisas que a pessoa faz no dia a dia, com a diferença explicada. */
const QUICK = [
  { to: '/oportunidades/nova', label: 'Vi uma oportunidade', desc: 'Simule o lucro antes de comprar. Não mexe no estoque', icon: ICONS.search, tone: 'bg-stone-100 text-stone-800' },
  { to: '/vendas/nova', label: 'Vendi', desc: 'Baixa do estoque e mostra o lucro na hora', icon: ICONS.cart, tone: 'bg-brand-50 text-brand-700' },
  { to: '/compras/nova', label: 'Comprei', desc: 'Comprei agora: entra no estoque e controla o que falta pagar', icon: ICONS.bag, tone: 'bg-sky-50 text-sky-700' },
  { to: '/estoque/novo', label: 'Cadastrar peça', desc: 'Já tenho a peça: cadastre falando ou digitando', icon: ICONS.box, tone: 'bg-amber-50 text-amber-700' },
]

function QuickAdd({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  return (
    <Modal open={open} onClose={onClose} title="O que aconteceu?">
      <ul className="flex flex-col gap-2">
        {QUICK.map((q) => (
          <li key={q.to}>
            <button type="button" onClick={() => { onClose(); navigate(q.to) }}
              className="flex w-full items-center gap-3.5 rounded-2xl bg-stone-50 px-4 py-3.5 text-left transition hover:bg-stone-100 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-brand-600">
              <span className={`grid size-11 shrink-0 place-items-center rounded-2xl ${q.tone}`}><Icon d={q.icon} /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold text-stone-950">{q.label}</span><span className="block text-sm text-stone-600">{q.desc}</span></span>
              <Icon d={ICONS.chevron} className="size-4 text-stone-400" />
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}

function useSecondaryItems() {
  const { modules } = useBusiness()
  // Só decide se mostra o link; o painel é protegido no servidor.
  const admin = useQuery({ queryKey: ['is-platform-admin'], queryFn: isPlatformAdmin, staleTime: 3_600_000 })
  const items = SECONDARY.filter((i) => !i.module || modules[i.module])
  return admin.data ? [...items, { to: '/admin', label: 'Administração', icon: ICONS.layers }] : items
}

/** Item ativo pelo caminho, incluindo os caminhos extras de `match`. */
function useIsActive() {
  const { pathname } = useLocation()
  return (i: NavItem) => {
    const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`)
    return i.to === '/' ? pathname === '/' : under(i.to) || (i.match ?? []).some(under)
  }
}

const MOBILE_NAV: (NavItem | 'plus')[] = [MAIN[0], MAIN[1], 'plus', MAIN[2], MAIN[3]]

export function Layout() {
  const { business, businesses, select, canOperate } = useBusiness()
  const secondary = useSecondaryItems()
  const isActive = useIsActive()
  const { pathname } = useLocation()
  const [quick, setQuick] = useState(false)
  const navCls = (i: NavItem) =>
    `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${isActive(i) ? 'bg-brand-50 text-brand-800' : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'}`

  return (
    <div className="min-h-dvh lg:flex">
      <aside className="hidden w-64 shrink-0 flex-col bg-white p-4 shadow-card lg:sticky lg:top-0 lg:flex lg:h-dvh">
        <div className="flex items-center gap-2.5 px-2">
          <Logo className="size-9" />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-brand-700">{BRAND.name}</p>
            <BusinessSwitcher current={business.id} businesses={businesses} onSelect={select} />
          </div>
        </div>
        <div className="mt-3 px-2"><TrialChip /></div>
        {canOperate && (
          <button type="button" onClick={() => setQuick(true)} aria-haspopup="dialog"
            className="mt-4 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-700 px-3 text-sm font-semibold text-white shadow-sm shadow-brand-900/20 transition hover:bg-brand-800 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
            <Icon d={ICONS.plus} /> Novo
          </button>
        )}
        <nav className="mt-4 flex flex-col gap-1" aria-label="Principal">
          {MAIN.map((i) => (
            <Link key={i.to} to={i.to} className={navCls(i)} aria-current={isActive(i) ? 'page' : undefined}><Icon d={i.icon} />{i.label}</Link>
          ))}
        </nav>
        <nav className="mt-auto flex flex-col gap-1 border-t border-stone-100 pt-3" aria-label="Conta">
          {secondary.map((i) => (
            <Link key={i.to} to={i.to} className={navCls(i)} aria-current={isActive(i) ? 'page' : undefined}><Icon d={i.icon} />{i.label}</Link>
          ))}
          <button onClick={() => supabase.auth.signOut()} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-stone-500 hover:bg-stone-100"><Icon d={ICONS.logout} />Sair</button>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-canvas/85 px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 backdrop-blur-xl lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <Logo className="size-8" />
            <BusinessSwitcher current={business.id} businesses={businesses} onSelect={select} compact />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <TrialChip />
            <Link to="/mais" aria-label="Mais opções: configurações, contatos e sair" className="grid size-10 place-items-center rounded-full text-stone-700 hover:bg-stone-200/60"><Icon d={ICONS.menu} /></Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-3 pb-32 lg:px-8 lg:pt-8 lg:pb-10">
          <BillingBanner />
          {/* A chave pelo caminho reinicia a animação de entrada a cada tela. */}
          <div key={pathname} className="animate-enter"><Outlet /></div>
        </main>
      </div>

      <nav aria-label="Principal"
        className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-10 grid grid-cols-5 items-center rounded-3xl bg-white/90 px-1 py-1.5 shadow-float ring-1 ring-stone-900/5 backdrop-blur-xl lg:hidden">
        {MOBILE_NAV.map((i) => i === 'plus' ? (
          <div key="plus" className="flex items-center justify-center">
            {canOperate && (
              <button type="button" onClick={() => setQuick(true)} aria-label="Novo: oportunidade, vendi, comprei ou cadastrar peça" aria-haspopup="dialog"
                className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-lg shadow-brand-900/30 transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden><path d={ICONS.plus} /></svg>
              </button>
            )}
          </div>
        ) : (
          <Link key={i.to} to={i.to} aria-current={isActive(i) ? 'page' : undefined}
            className={`flex flex-col items-center gap-0.5 rounded-2xl py-1.5 text-[11px] font-semibold transition ${isActive(i) ? 'text-brand-700' : 'text-stone-500'}`}>
            <span className={`grid h-7 w-12 place-items-center rounded-full transition ${isActive(i) ? 'bg-brand-50' : ''}`}><Icon d={i.icon} /></span>
            {i.short ?? i.label}
          </Link>
        ))}
      </nav>
      {canOperate && <QuickAdd open={quick} onClose={() => setQuick(false)} />}
    </div>
  )
}

/** Teste grátis discreto: um selo pequeno, não uma faixa em toda tela. */
function TrialChip() {
  const { billing, canAdmin } = useBusiness()
  if (billing.phase !== 'trial' || billing.subscribed || billing.daysLeft <= 5) return null
  const label = `${plural(billing.daysLeft, 'dia', 'dias')} grátis`
  const cls = 'inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-brand-800 ring-1 ring-brand-100 ring-inset'
  return canAdmin ? <Link to="/configuracoes#assinatura" aria-label={`Teste grátis: ${plural(billing.daysLeft, 'dia', 'dias')}. Ver assinatura`} className={cls}><Icon d={ICONS.sparkle} className="size-3.5" />{label}</Link> : <span className={cls}>{label}</span>
}

function BillingBanner() {
  const { billing, canAdmin } = useBusiness()
  const cta = canAdmin
    ? <Link to="/configuracoes#assinatura" className="font-semibold underline underline-offset-2">Assinar agora</Link>
    : <span>Peça ao proprietário do negócio para assinar.</span>
  const box = 'mb-4 animate-enter rounded-2xl px-4 py-3 text-sm ring-1 ring-inset'

  if (billing.phase === 'locked') {
    return (
      <div role="alert" className={`${box} bg-red-50 text-red-800 ring-red-200`}>
        <strong>Modo somente consulta.</strong> A assinatura deste negócio não está ativa: seus dados continuam aqui, mas novas operações estão bloqueadas. {cta}
      </div>
    )
  }
  if (billing.phase === 'grace') {
    return (
      <div role="status" className={`${box} bg-amber-50 text-amber-900 ring-amber-200`}>
        <strong>Pagamento pendente.</strong> Faltam {plural(billing.daysLeft, 'dia', 'dias')} para o negócio entrar em modo somente consulta. {canAdmin && <Link to="/configuracoes#assinatura" className="font-semibold underline underline-offset-2">Ver fatura</Link>}
      </div>
    )
  }
  // Só nos últimos dias do teste: antes disso, o selo discreto no topo basta.
  if (billing.phase === 'trial' && !billing.subscribed && billing.daysLeft <= 5) {
    return (
      <div role="status" className={`${box} bg-brand-50 text-brand-900 ring-brand-100`}>
        Teste grátis: {billing.daysLeft <= 1 ? 'termina hoje' : `faltam ${plural(billing.daysLeft, 'dia', 'dias')}`}. {cta}
      </div>
    )
  }
  return null
}

export function MorePage() {
  const { business } = useBusiness()
  const more = useSecondaryItems()
  const row = 'flex w-full items-center gap-3 px-4 py-3.5 text-left font-medium text-stone-800 transition hover:bg-stone-50'
  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold tracking-tight">Mais</h1>
      <div className="mb-4 flex items-center gap-3 rounded-2xl bg-white p-4 shadow-card">
        <Logo className="size-12" />
        <div className="min-w-0">
          <p className="truncate text-lg font-bold">{business.name}</p>
          <p className="text-sm text-stone-600">{BRAND.name}</p>
        </div>
      </div>
      <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl bg-white shadow-card">
        {more.map((i) => (
          <li key={i.to}><Link to={i.to} className={row}><Icon d={i.icon} className="size-5 text-stone-500" /><span className="flex-1">{i.label}</span><Icon d={ICONS.chevron} className="size-4 text-stone-400" /></Link></li>
        ))}
        <li><button onClick={() => supabase.auth.signOut()} className={`${row} text-red-700`}><Icon d={ICONS.logout} className="size-5" />Sair</button></li>
      </ul>
      <p className="mt-4 text-center text-[13px] text-stone-600">
        <Link to="/termos" className="underline underline-offset-2">Termos de Uso</Link> · <Link to="/privacidade" className="underline underline-offset-2">Privacidade</Link>
      </p>
    </div>
  )
}

function BusinessSwitcher({ current, businesses, onSelect, compact }: {
  current: string; businesses: { business: { id: string; name: string } }[]; onSelect: (id: string) => void; compact?: boolean
}) {
  if (businesses.length === 1) {
    return <p className={`truncate font-bold tracking-tight text-stone-950 ${compact ? 'text-base' : 'text-[15px]'}`}>{businesses[0].business.name}</p>
  }
  return (
    <select aria-label="Negócio" value={current} onChange={(e) => onSelect(e.target.value)}
      className="max-w-full truncate rounded-lg border-0 bg-transparent py-0.5 pr-6 pl-0 font-bold tracking-tight text-stone-950 focus:ring-2 focus:ring-brand-600">
      {businesses.map((b) => <option key={b.business.id} value={b.business.id}>{b.business.name}</option>)}
    </select>
  )
}
