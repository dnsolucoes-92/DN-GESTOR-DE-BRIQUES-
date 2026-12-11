import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useBusiness } from '../lib/business'
import { supabase } from '../lib/supabase'
import { Modal } from './ui'

const ICONS = {
  home: 'M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  moves: 'M7 20V4M7 4L3.5 7.5M7 4l3.5 3.5M17 4v16M17 20l-3.5-3.5M17 20l3.5-3.5',
  money: 'M3 6h18v12H3zM3 10h18M7 15h3',
  cart: 'M3 3h2l2 12h12l2-8H6M9 20a1 1 0 100-2 1 1 0 000 2zm9 0a1 1 0 100-2 1 1 0 000 2z',
  bag: 'M4 7h16l-1 13H5zM8 7V5a4 4 0 018 0v2',
  plus: 'M12 5v14M5 12h14',
  menu: 'M4 6h16M4 12h16M4 18h16',
  contacts: 'M16 19v-1a4 4 0 00-8 0v1M12 11a3 3 0 100-6 3 3 0 000 6z',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
}

type NavItem = {
  to: string; label: string; short?: string; icon: string; module?: 'expenses' | 'contacts'
  /** Outros caminhos que acendem o item (ex.: detalhe de venda acende Movimentações). */
  match?: string[]
}

/** Menu principal: só o que se usa todo dia. */
const MAIN: NavItem[] = [
  { to: '/', label: 'Início', icon: ICONS.home },
  { to: '/estoque', label: 'Estoque', icon: ICONS.box },
  { to: '/movimentacoes', label: 'Movimentações', short: 'Movimentos', icon: ICONS.moves, match: ['/vendas', '/compras'] },
  { to: '/dinheiro', label: 'Dinheiro', icon: ICONS.money },
]
/** Fora do menu principal: rodapé no computador, "Mais" no celular. */
const SECONDARY: NavItem[] = [
  { to: '/contatos', label: 'Contatos', module: 'contacts', icon: ICONS.contacts },
  { to: '/configuracoes', label: 'Configurações', icon: ICONS.settings },
]

/** Atalhos do botão "+": as três coisas que a pessoa faz no dia a dia. */
const QUICK = [
  { to: '/vendas/nova', label: 'Vendi', desc: 'Baixa do estoque e mostra o lucro na hora', icon: ICONS.cart },
  { to: '/compras/nova', label: 'Comprei', desc: 'O que pagou e o que ainda deve ao vendedor', icon: ICONS.bag },
  { to: '/estoque/novo', label: 'Cadastrar peça', desc: 'Falando ou digitando, com os gastos para deixar vendável', icon: ICONS.box },
]

function QuickAdd({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  return (
    <Modal open={open} onClose={onClose} title="O que aconteceu?">
      <ul className="flex flex-col gap-2">
        {QUICK.map((q) => (
          <li key={q.to}>
            <button type="button" onClick={() => { onClose(); navigate(q.to) }}
              className="flex w-full items-center gap-3 rounded-xl border border-stone-200 px-4 py-3 text-left hover:border-brand-600 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"><Icon d={q.icon} /></span>
              <span><span className="block font-semibold text-stone-900">{q.label}</span><span className="block text-sm text-stone-500">{q.desc}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}

function useSecondaryItems() {
  const { modules } = useBusiness()
  return SECONDARY.filter((i) => !i.module || modules[i.module])
}

/** Item ativo pelo caminho, incluindo os caminhos extras de `match`. */
function useIsActive() {
  const { pathname } = useLocation()
  return (i: NavItem) => {
    const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`)
    return i.to === '/' ? pathname === '/' : under(i.to) || (i.match ?? []).some(under)
  }
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  )
}

const MOBILE_NAV: (NavItem | 'plus')[] = [MAIN[0], MAIN[1], 'plus', MAIN[2], MAIN[3]]

export function Layout() {
  const { business, businesses, select, canOperate } = useBusiness()
  const secondary = useSecondaryItems()
  const isActive = useIsActive()
  const [quick, setQuick] = useState(false)
  const navCls = (i: NavItem) =>
    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${isActive(i) ? 'bg-brand-50 text-brand-800' : 'text-stone-600 hover:bg-stone-100'}`

  return (
    <div className="min-h-dvh lg:flex">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-stone-200 bg-white p-4 lg:flex lg:sticky lg:top-0 lg:h-dvh">
        <p className="px-3 text-xs font-semibold tracking-wide text-brand-700 uppercase">Organizador de Briques</p>
        <BusinessSwitcher current={business.id} businesses={businesses} onSelect={select} />
        {canOperate && (
          <button type="button" onClick={() => setQuick(true)} aria-haspopup="dialog"
            className="mt-4 flex items-center justify-center gap-2 rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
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
          <button onClick={() => supabase.auth.signOut()} className="rounded-lg px-3 py-2 text-left text-sm text-stone-500 hover:bg-stone-100">Sair</button>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-stone-200 bg-white/95 px-4 py-2 backdrop-blur lg:hidden">
          <BusinessSwitcher current={business.id} businesses={businesses} onSelect={select} compact />
          <Link to="/mais" aria-label="Mais opções: configurações, contatos e sair" className="-mr-2 rounded-lg p-2 text-stone-600 hover:bg-stone-100"><Icon d={ICONS.menu} /></Link>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-5 pb-28 lg:px-8 lg:pb-10">
          <BillingBanner />
          <Outlet />
        </main>
      </div>

      <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        {MOBILE_NAV.map((i) => i === 'plus' ? (
          <div key="plus" className="flex items-center justify-center">
            {canOperate && (
              <button type="button" onClick={() => setQuick(true)} aria-label="Novo: vendi, comprei ou cadastrar peça" aria-haspopup="dialog"
                className="-mt-5 grid size-14 place-items-center rounded-full bg-brand-700 text-white shadow-lg ring-4 ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden><path d={ICONS.plus} /></svg>
              </button>
            )}
          </div>
        ) : (
          <Link key={i.to} to={i.to} aria-current={isActive(i) ? 'page' : undefined}
            className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${isActive(i) ? 'text-brand-700' : 'text-stone-500'}`}>
            <Icon d={i.icon} />{i.short ?? i.label}
          </Link>
        ))}
      </nav>
      {canOperate && <QuickAdd open={quick} onClose={() => setQuick(false)} />}
    </div>
  )
}

function BillingBanner() {
  const { billing, canAdmin } = useBusiness()
  const plural = (n: number) => `${n} ${n === 1 ? 'dia' : 'dias'}`
  const cta = canAdmin
    ? <Link to="/configuracoes#assinatura" className="font-semibold underline underline-offset-2">Assinar agora</Link>
    : <span>Peça ao proprietário do negócio para assinar.</span>

  if (billing.phase === 'locked') {
    return (
      <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        <strong>Modo somente consulta.</strong> A assinatura deste negócio não está ativa: seus dados continuam aqui, mas novas operações estão bloqueadas. {cta}
      </div>
    )
  }
  if (billing.phase === 'grace') {
    return (
      <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <strong>Pagamento pendente.</strong> Faltam {plural(billing.daysLeft)} para o negócio entrar em modo somente consulta. {canAdmin && <Link to="/configuracoes#assinatura" className="font-semibold underline underline-offset-2">Ver fatura</Link>}
      </div>
    )
  }
  if (billing.phase === 'trial' && !billing.subscribed) {
    return (
      <div role="status" className="mb-4 rounded-xl border border-brand-100 bg-brand-50 px-4 py-2.5 text-sm text-brand-800">
        Teste grátis: {billing.daysLeft <= 1 ? 'termina hoje' : `faltam ${plural(billing.daysLeft)}`}. {cta}
      </div>
    )
  }
  return null
}

export function MorePage() {
  const more = useSecondaryItems()
  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold">Mais</h1>
      <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
        {more.map((i) => (
          <li key={i.to}><NavLink to={i.to} className="flex items-center gap-3 px-4 py-3 text-stone-800"><Icon d={i.icon} />{i.label}</NavLink></li>
        ))}
        <li><button onClick={() => supabase.auth.signOut()} className="w-full px-4 py-3 text-left text-stone-500">Sair</button></li>
      </ul>
    </div>
  )
}

function BusinessSwitcher({ current, businesses, onSelect, compact }: {
  current: string; businesses: { business: { id: string; name: string } }[]; onSelect: (id: string) => void; compact?: boolean
}) {
  if (businesses.length === 1) {
    return <p className={`truncate font-semibold ${compact ? '' : 'mt-1 px-3 text-lg'}`}>{businesses[0].business.name}</p>
  }
  return (
    <select aria-label="Negócio" value={current} onChange={(e) => onSelect(e.target.value)}
      className={`max-w-full truncate rounded-lg border border-stone-200 bg-white px-2 py-1 font-semibold ${compact ? '' : 'mt-2'}`}>
      {businesses.map((b) => <option key={b.business.id} value={b.business.id}>{b.business.name}</option>)}
    </select>
  )
}
