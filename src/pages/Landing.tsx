import '@fontsource-variable/bricolage-grotesque'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Icon, ICONS, Logo } from '../components/icons'
import { BRAND } from '../lib/brand'
import { usePlan } from '../lib/billing'
import { LEGAL } from '../lib/legal'
import { initAnalytics, track } from '../lib/analytics'
import { formatCents, parseMoneyToCents } from '../lib/money'

/**
 * Página de venda (visitantes sem login). Tudo o que ela promete existe no app
 * e foi conferido no código: teste sem cartão, Pix/boleto/cartão, sem
 * fidelidade, dados em São Paulo, equipe com papéis, histórico imutável.
 * Não usar depoimentos ou números inventados.
 */

const SIGNUP = '/cadastro'
const PER_DAY = 'menos de R$ 1,70 por dia'

const SEGMENTS = ['Brique e desapego', 'Móveis', 'Celulares e eletrônicos', 'Eletrodomésticos', 'Motos e bikes', 'Brechó e calçados', 'Ferramentas', 'Feira e bazar']

/** Revela o bloco ao entrar na tela (sem efeito se o navegador não suportar ou pedir menos movimento). */
function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') { setShown(true); return }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setShown(true); io.disconnect() } }, { rootMargin: '0px 0px -8% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <div ref={ref} style={{ transitionDelay: `${delay}ms` }} className={`reveal ${shown ? 'is-in' : ''} ${className}`}>{children}</div>
}

function Cta({ children, variant = 'primary', where, className = '' }: { children?: ReactNode; variant?: 'primary' | 'light'; where: string; className?: string }) {
  const { TRIAL_DAYS } = usePlan()
  children ??= `Testar grátis por ${TRIAL_DAYS} dias`
  const styles = variant === 'primary'
    ? 'bg-brand-600 text-white shadow-[0_10px_30px_-8px_rgb(37_99_235/0.6)] hover:bg-brand-700'
    : 'bg-white text-brand-900 shadow-float hover:bg-brand-50'
  return (
    <Link to={SIGNUP} onClick={() => track('Lead', { where })}
      className={`group inline-flex min-h-13 items-center justify-center gap-2 rounded-2xl px-6 text-base font-bold transition active:scale-[0.98] ${styles} ${className}`}>
      {children}
      <Icon d={ICONS.chevron} className="size-5 transition group-hover:translate-x-0.5" />
    </Link>
  )
}

function Eyebrow({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return (
    <p className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-semibold ${dark ? 'bg-white/10 text-brand-100 ring-1 ring-white/15' : 'bg-brand-50 text-brand-800 ring-1 ring-brand-100'}`}>
      {children}
    </p>
  )
}

function H2({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <h2 className={`font-display text-[2rem] leading-[1.08] font-extrabold tracking-tight text-balance sm:text-5xl ${className}`}>{children}</h2>
}

// ---------------------------------------------------------------- Topo

function TopBar() {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  return (
    <header className={`fixed inset-x-0 top-0 z-30 transition ${scrolled ? 'bg-white/85 shadow-card backdrop-blur-xl' : ''}`}>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
        <a href="#topo" className="flex items-center gap-2.5">
          <Logo className="size-8" />
          <span className={`font-display text-[17px] font-bold tracking-tight ${scrolled ? 'text-stone-900' : 'text-white'}`}>{BRAND.name}</span>
        </a>
        <nav className={`ml-auto hidden items-center gap-6 text-sm font-medium md:flex ${scrolled ? 'text-stone-600' : 'text-white/80'}`}>
          <a href="#como-funciona" className="hover:opacity-70">Como funciona</a>
          <a href="#recursos" className="hover:opacity-70">Recursos</a>
          <a href="#preco" className="hover:opacity-70">Preço</a>
          <a href="#duvidas" className="hover:opacity-70">Dúvidas</a>
        </nav>
        <div className="ml-auto flex items-center gap-2 md:ml-6">
          <Link to="/entrar" className={`rounded-xl px-3 py-2 text-sm font-semibold ${scrolled ? 'text-stone-700 hover:bg-stone-100' : 'text-white hover:bg-white/10'}`}>Entrar</Link>
          <Link to={SIGNUP} onClick={() => track('Lead', { where: 'topo' })}
            className="hidden rounded-xl bg-brand-500 px-4 py-2 text-sm font-bold text-white hover:bg-brand-600 sm:inline-flex">Testar grátis</Link>
        </div>
      </div>
    </header>
  )
}

// ---------------------------------------------------------------- Celular de demonstração

function PhoneMock() {
  const rows: { icon: string; tone: string; title: string; sub: string; value: string; pos: boolean }[] = [
    { icon: ICONS.out, tone: 'bg-brand-50 text-brand-700', title: 'Vendi: Geladeira Frost Free', sub: 'Hoje · Pix', value: '+ R$ 1.150,00', pos: true },
    { icon: ICONS.in, tone: 'bg-stone-100 text-stone-700', title: 'Comprei: Sofá 3 lugares', sub: 'Ontem · Dinheiro', value: '− R$ 300,00', pos: false },
    { icon: ICONS.receive, tone: 'bg-amber-50 text-amber-700', title: 'Recebi: Carlos (fiado)', sub: 'Ontem · 2ª parcela', value: '+ R$ 150,00', pos: true },
  ]
  return (
    <div className="relative mx-auto w-[290px] sm:w-[310px]">
      <div className="absolute -inset-10 -z-10 rounded-full bg-brand-500/30 blur-3xl" aria-hidden />
      <div className="rounded-[2.6rem] bg-stone-950 p-2.5 shadow-[0_40px_80px_-20px_rgb(0_0_0/0.6)] ring-1 ring-white/10">
        <div className="relative overflow-hidden rounded-[2.1rem] bg-canvas text-stone-900">
          <div className="absolute top-2 left-1/2 z-10 h-5 w-24 -translate-x-1/2 rounded-full bg-stone-950" aria-hidden />
          <div className="px-4 pt-10 pb-4">
            <p className="text-lg font-bold tracking-tight text-stone-900">Início</p>
            <div className="hero-surface mt-3 rounded-2xl p-4 text-white">
              <p className="text-[11px] text-white/70">Lucro em dezembro</p>
              <p className="mt-0.5 text-[28px] leading-tight font-bold tabular">R$ 2.348,00</p>
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/15 pt-3 text-[11px]">
                <div><p className="text-white/60">Vendido</p><p className="font-semibold tabular">R$ 7.920,00</p></div>
                <div><p className="text-white/60">Investido</p><p className="font-semibold tabular">R$ 4.610,00</p></div>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-1 text-center text-[10px] font-medium text-stone-700">
              {[['Vendi', ICONS.bag], ['Comprei', ICONS.cart], ['Nova peça', ICONS.plus], ['Receber', ICONS.receive]].map(([l, d]) => (
                <div key={l} className="flex flex-col items-center gap-1">
                  <span className="grid size-10 place-items-center rounded-full bg-white text-brand-700 shadow-card"><Icon d={d} className="size-[18px]" /></span>{l}
                </div>
              ))}
            </div>
            <div className="mt-3 rounded-2xl bg-white p-1 shadow-card">
              {rows.map((r) => (
                <div key={r.title} className="flex items-center gap-2.5 p-2">
                  <span className={`grid size-8 place-items-center rounded-full ${r.tone}`}><Icon d={r.icon} className="size-4" /></span>
                  <div className="min-w-0 flex-1"><p className="truncate text-[11px] font-semibold">{r.title}</p><p className="text-[10px] text-stone-500">{r.sub}</p></div>
                  <p className={`text-[11px] font-semibold tabular ${r.pos ? 'text-brand-700' : 'text-stone-700'}`}>{r.value}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {/* Selos flutuantes */}
      <div className="float-a absolute top-[290px] -left-20 hidden rounded-2xl bg-white px-3 py-2 shadow-float sm:block">
        <p className="text-[11px] text-stone-500">Lucro nesta venda</p>
        <p className="text-sm font-bold text-brand-700 tabular">+ R$ 650,00</p>
      </div>
      <div className="float-b absolute -right-14 bottom-10 hidden rounded-2xl bg-white px-3 py-2 shadow-float sm:block">
        <p className="text-[11px] text-stone-500">Carlos ainda te deve</p>
        <p className="text-sm font-bold text-amber-700 tabular">R$ 300,00</p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Seções

function Hero() {
  return (
    <section id="topo" className="hero-surface relative overflow-hidden pt-28 pb-20 text-white sm:pt-36 sm:pb-28">
      <div aria-hidden className="landing-grid absolute inset-0 opacity-40" />
      <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-4 sm:px-6 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="text-center lg:text-left">
          <Eyebrow dark><span className="size-1.5 rounded-full bg-brand-500" />Gestor inteligente de compra e revenda</Eyebrow>
          <h1 className="mt-5 font-display text-[2.6rem] leading-[1.02] font-extrabold tracking-tight text-balance sm:text-6xl lg:text-[4.2rem]">
            Saiba se é <span className="text-highlight">bom negócio</span> antes de comprar.
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-white/80 text-pretty lg:mx-0">
            Avalie a oportunidade, registre o que pagou e o que investiu, e veja o resultado real de cada revenda. Tudo no celular, sem planilha e sem conta de cabeça.
          </p>
          <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center lg:justify-start">
            <Cta where="hero" className="w-full sm:w-auto" />
            <a href="#como-funciona" className="inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl px-5 sm:w-auto font-semibold text-white/90 ring-1 ring-white/25 hover:bg-white/10">Ver como funciona</a>
          </div>
          <ul className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-white/75 lg:justify-start">
            {['Sem cartão de crédito', 'Pronto em 1 minuto', 'Cancela quando quiser'].map((t) => (
              <li key={t} className="flex items-center gap-1.5"><Check className="text-brand-500" />{t}</li>
            ))}
          </ul>
        </div>
        <div>
          <PhoneMock />
          <p className="mt-6 text-center text-xs text-white/50">Tela ilustrativa com valores de exemplo</p>
        </div>
      </div>
    </section>
  )
}

function Check({ className = 'text-brand-600' }: { className?: string }) {
  return <svg viewBox="0 0 20 20" className={`shrink-0 ${/size-/.test(className) ? '' : 'size-4'} ${className}`} fill="currentColor" aria-hidden><path d="M16.7 5.3a1 1 0 010 1.4l-8 8a1 1 0 01-1.4 0l-4-4a1 1 0 111.4-1.4L8 12.6l7.3-7.3a1 1 0 011.4 0z" /></svg>
}

function SegmentStrip() {
  const list = [...SEGMENTS, ...SEGMENTS]
  return (
    <section aria-label="Para quem é" className="border-y border-stone-200 bg-white py-5">
      <p className="sr-only">Feito para: {SEGMENTS.join(', ')}.</p>
      <div className="marquee relative overflow-hidden" aria-hidden>
        <div className="marquee-track flex w-max gap-3">
          {list.map((s, i) => (
            <span key={i} className="rounded-full bg-stone-100 px-4 py-2 text-sm font-semibold whitespace-nowrap text-stone-700">{s}</span>
          ))}
        </div>
      </div>
    </section>
  )
}

function Pains() {
  const pains = [
    { icon: ICONS.money, title: 'Você vende, mas não sabe o lucro de verdade', text: 'Vendeu por R$ 900, pagou R$ 500… e o frete? E a peça que trocou? No fim, sobrou bem menos do que parecia.' },
    { icon: ICONS.contacts, title: 'O fiado se perde na memória', text: '"Te pago semana que vem." Três semanas depois, ninguém lembra quanto faltava, nem você.' },
    { icon: ICONS.clock, title: 'Peça parada é dinheiro parado', text: 'Aquela mercadoria encostada há 60 dias está segurando um dinheiro que podia estar girando.' },
    { icon: ICONS.layers, title: 'Caderno, WhatsApp e planilha', text: 'Cada informação num lugar. Para saber quanto tem em estoque, só contando tudo de novo.' },
  ]
  return (
    <section className="bg-canvas py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="mx-auto max-w-2xl text-center">
          <Eyebrow>O problema</Eyebrow>
          <H2 className="mt-4">Vende bem, mas no fim do mês o dinheiro <span className="text-red-600">some?</span></H2>
          <p className="mt-4 text-lg text-stone-600">Não é falta de venda. É falta de controle, e isso tem conserto.</p>
        </Reveal>
        <div className="mt-12 grid gap-4 sm:grid-cols-2">
          {pains.map((p, i) => (
            <Reveal key={p.title} delay={i * 80}>
              <div className="h-full rounded-3xl bg-white p-6 shadow-card">
                <span className="grid size-11 place-items-center rounded-2xl bg-red-50 text-red-600"><Icon d={p.icon} /></span>
                <h3 className="mt-4 text-lg font-bold tracking-tight">{p.title}</h3>
                <p className="mt-2 text-stone-600">{p.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}

function HowItWorks() {
  const steps = [
    { n: '1', title: 'Viu? Simula.', text: 'Anote a oportunidade com o preço pedido, os gastos previstos e por quanto pretende revender. O resultado estimado aparece na hora.', chip: 'Bicicleta: R$ 500 + R$ 200' },
    { n: '2', title: 'Comprou? Vira negócio.', text: 'Um toque em “Comprei” e o bem entra no estoque com o custo certo. Conserto, frete e peça trocada somam no custo.', chip: '+ R$ 150 de manutenção' },
    { n: '3', title: 'Vendeu? Resultado na tela.', text: 'Escolhe o bem, o preço e como recebeu: à vista, entrada ou fiado. O resultado aparece no mesmo instante.', chip: 'Resultado: R$ 300,00' },
  ]
  return (
    <section id="como-funciona" className="scroll-mt-16 bg-white py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="mx-auto max-w-2xl text-center">
          <Eyebrow>Como funciona</Eyebrow>
          <H2 className="mt-4">Três toques. Nenhuma fórmula.</H2>
          <p className="mt-4 text-lg text-stone-600">Feito para usar com uma mão, no meio da negociação.</p>
        </Reveal>
        <div className="relative mt-14 grid gap-6 lg:grid-cols-3">
          <div aria-hidden className="absolute top-7 right-[16%] left-[16%] hidden h-px bg-gradient-to-r from-brand-200 via-brand-500 to-brand-200 lg:block" />
          {steps.map((s, i) => (
            <Reveal key={s.n} delay={i * 120}>
              <div className="relative text-center">
                <span className="relative mx-auto grid size-14 place-items-center rounded-2xl bg-brand-900 font-display text-2xl font-extrabold text-white shadow-float">{s.n}</span>
                <h3 className="mt-5 text-xl font-bold tracking-tight">{s.title}</h3>
                <p className="mx-auto mt-2 max-w-xs text-stone-600">{s.text}</p>
                <p className="mt-4 inline-block rounded-full bg-brand-50 px-3 py-1.5 text-sm font-semibold text-brand-800">{s.chip}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}

function Features() {
  return (
    <section id="recursos" className="scroll-mt-16 bg-canvas py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="mx-auto max-w-2xl text-center">
          <Eyebrow>Recursos</Eyebrow>
          <H2 className="mt-4">Tudo que um revendedor precisa. <span className="text-stone-400">Nada que atrapalhe.</span></H2>
        </Reveal>
        <div className="mt-12 grid auto-rows-[minmax(0,auto)] gap-4 md:grid-cols-6">
          <Reveal className="md:col-span-4">
            <Bento dark icon={ICONS.money} title="Lucro real de cada peça" text="Custo de compra + conserto + frete contra o preço de venda. Você vê o lucro de cada venda e o do mês, sem fazer conta.">
              <div className="mt-6 grid grid-cols-3 gap-2 text-center">
                {[['Custo', 'R$ 500'], ['Conserto', 'R$ 80'], ['Lucro', 'R$ 320']].map(([l, v], i) => (
                  <div key={l} className={`rounded-2xl p-3 ${i === 2 ? 'bg-brand-500 text-white' : 'bg-white/10'}`}>
                    <p className="text-xs opacity-70">{l}</p><p className="font-bold tabular">{v}</p>
                  </div>
                ))}
              </div>
            </Bento>
          </Reveal>
          <Reveal className="md:col-span-2" delay={80}>
            <Bento icon={ICONS.contacts} title="Fiado sob controle" text="Quem te deve, quanto falta e quando pagou cada parcela. Sem constrangimento na cobrança." />
          </Reveal>
          <Reveal className="md:col-span-2">
            <Bento icon={ICONS.sparkle} title="Cadastro falando" text={'Diga "geladeira Brastemp, paguei 600, vendo por 1.100" e o app preenche para você.'} />
          </Reveal>
          <Reveal className="md:col-span-2" delay={80}>
            <Bento icon={ICONS.clock} title="Peças paradas em alerta" text="Veja há quantos dias cada peça está no estoque e quanto dinheiro está parado." />
          </Reveal>
          <Reveal className="md:col-span-2" delay={160}>
            <Bento icon={ICONS.box} title="Estoque sempre certo" text="Comprou, entra. Vendeu, sai. Quantidade e valor do estoque atualizados sozinhos." />
          </Reveal>
          <Reveal className="md:col-span-3">
            <Bento icon={ICONS.contacts} title="Sócio e equipe juntos" text="Convide quem trabalha com você e escolha o que cada um pode fazer: só ver, registrar ou administrar." />
          </Reveal>
          <Reveal className="md:col-span-3" delay={80}>
            <Bento icon={ICONS.eyeOff} title="Valores escondidos com um toque" text="Vai mostrar o celular para o cliente? Esconda os valores da tela inicial na hora." />
          </Reveal>
        </div>
      </div>
    </section>
  )
}

function Bento({ icon, title, text, dark, children }: { icon: string; title: string; text: string; dark?: boolean; children?: ReactNode }) {
  return (
    <div className={`h-full rounded-3xl p-6 sm:p-7 ${dark ? 'hero-surface text-white' : 'bg-white shadow-card'}`}>
      <span className={`grid size-11 place-items-center rounded-2xl ${dark ? 'bg-white/10 text-brand-200' : 'bg-brand-50 text-brand-700'}`}><Icon d={icon} /></span>
      <h3 className="mt-4 text-xl font-bold tracking-tight">{title}</h3>
      <p className={`mt-2 ${dark ? 'text-white/75' : 'text-stone-600'}`}>{text}</p>
      {children}
    </div>
  )
}

/** Calculadora: mostra o lucro real e quanto "some" quando os gastos extras não são anotados. */
function ProfitCalculator() {
  const [paid, setPaid] = useState('500')
  const [extra, setExtra] = useState('80')
  const [sold, setSold] = useState('900')
  const n = (s: string) => Math.max(0, parseMoneyToCents(s) ?? 0)
  const cost = n(paid) + n(extra)
  const profit = n(sold) - cost
  const naive = n(sold) - n(paid)
  const margin = n(sold) > 0 ? Math.round((profit / n(sold)) * 100) : 0
  const field = (label: string, value: string, set: (v: string) => void) => (
    <label className="block">
      <span className="text-sm font-medium text-white/75">{label}</span>
      <span className="mt-1.5 flex items-center rounded-2xl bg-white/10 ring-1 ring-white/15 focus-within:ring-2 focus-within:ring-brand-500">
        <span className="pl-4 text-white/60">R$</span>
        <input inputMode="decimal" value={value} onChange={(e) => set(e.target.value.replace(/[^\d.,]/g, ''))}
          className="w-full bg-transparent px-2 py-3 text-lg font-semibold text-white tabular outline-none" />
      </span>
    </label>
  )
  return (
    <section className="hero-surface relative overflow-hidden py-20 text-white sm:py-28">
      <div aria-hidden className="landing-grid absolute inset-0 opacity-30" />
      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2">
        <Reveal>
          <Eyebrow dark>Faça o teste</Eyebrow>
          <H2 className="mt-4">Quanto sobrou <span className="text-highlight">de verdade</span> na sua última venda?</H2>
          <p className="mt-4 max-w-md text-lg text-white/75">Coloque os números de uma venda real. É fácil esquecer os gastos extras de cada peça, e é aí que o lucro escapa.</p>
        </Reveal>
        <Reveal delay={120}>
          <div className="rounded-3xl bg-white/5 p-6 ring-1 ring-white/15 backdrop-blur sm:p-8">
            <div className="grid gap-4 sm:grid-cols-3">
              {field('Paguei na peça', paid, setPaid)}
              {field('Conserto e frete', extra, setExtra)}
              {field('Vendi por', sold, setSold)}
            </div>
            <div className="mt-6 rounded-2xl bg-white p-5 text-stone-900">
              <p className="text-sm text-stone-600">Seu lucro real</p>
              <p className={`font-display text-4xl font-extrabold tabular ${profit < 0 ? 'text-red-600' : 'text-brand-700'}`}>{formatCents(profit)}</p>
              <p className="mt-1 text-sm text-stone-600">Margem de {margin}% sobre o preço de venda</p>
              {n(extra) > 0 && (
                <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                  Sem anotar o conserto e o frete, você acharia que lucrou <strong className="tabular">{formatCents(naive)}</strong>. A diferença de{' '}
                  <strong className="tabular">{formatCents(naive - profit)}</strong> some sem você perceber.
                </p>
              )}
            </div>
            <Cta variant="light" where="calculadora" className="mt-6 w-full">Ver o lucro de cada venda</Cta>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

function Comparison() {
  const rows: [string, boolean | string, boolean | string, boolean | string][] = [
    ['Lucro de cada venda na hora', false, 'Se montar a fórmula', true],
    ['Gastos de conserto no custo da peça', false, 'Se lembrar', true],
    ['Quem te deve e quanto falta', 'Se não perder a folha', 'Se atualizar', true],
    ['Peças paradas há muito tempo', false, false, true],
    ['Usar no celular com uma mão', true, false, true],
    ['Sócio vendo os mesmos números', false, 'Arquivo duplicado', true],
    ['Histórico que não se apaga sem querer', false, false, true],
  ]
  const plain = (v: boolean | string) => v === true ? 'sim' : v === false ? 'não' : v.toLowerCase()
  const cell = (v: boolean | string) => v === true
    ? <span className="inline-grid size-7 place-items-center rounded-full bg-brand-500 text-white"><Check className="text-white" /></span>
    : v === false ? <span className="text-xl text-stone-300">—</span> : <span className="text-[13px] text-stone-500">{v}</span>
  return (
    <section className="bg-white py-20 sm:py-28">
      <div className="mx-auto max-w-4xl px-4 sm:px-6">
        <Reveal className="text-center">
          <Eyebrow>Compare</Eyebrow>
          <H2 className="mt-4">Caderno e planilha anotam. <br className="hidden sm:block" />Aqui você enxerga.</H2>
        </Reveal>
        {/* Celular: lista simples, com o app em destaque. */}
        <Reveal delay={100} className="sm:hidden">
          <ul className="mt-10 overflow-hidden rounded-3xl bg-white shadow-card ring-1 ring-stone-200">
            <li className="bg-brand-900 px-4 py-3 text-sm font-bold text-white">Como o {BRAND.name} se compara</li>
            {rows.map(([label, a, b]) => (
              <li key={label} className="flex items-start gap-3 border-t border-stone-100 p-4">
                <span className="mt-0.5 inline-grid size-6 shrink-0 place-items-center rounded-full bg-brand-500"><Check className="size-3.5 text-white" /></span>
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="text-[13px] text-stone-500">Caderno: {plain(a)} · Planilha: {plain(b)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={100} className="hidden sm:block">
          <div className="mt-12 overflow-x-auto rounded-3xl shadow-card ring-1 ring-stone-200">
            <table className="w-full min-w-[560px] text-left">
              <thead>
                <tr className="bg-stone-50 text-sm">
                  <th className="p-4 font-semibold text-stone-500">&nbsp;</th>
                  <th className="p-4 text-center font-semibold text-stone-500">Caderno</th>
                  <th className="p-4 text-center font-semibold text-stone-500">Planilha</th>
                  <th className="bg-brand-900 p-4 text-center font-bold text-white">{BRAND.name}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([label, a, b, c]) => (
                  <tr key={label} className="border-t border-stone-100">
                    <td className="p-4 font-medium">{label}</td>
                    <td className="p-4 text-center">{cell(a)}</td>
                    <td className="p-4 text-center">{cell(b)}</td>
                    <td className="bg-brand-50/60 p-4 text-center">{cell(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

function Pricing() {
  const { PLAN_PRICE_LABEL, TRIAL_DAYS } = usePlan()
  const items = ['Compras, estoque e vendas sem limite de lançamentos', 'Lucro por peça e por mês', 'Controle de fiado e contas a pagar', 'Cadastro de peças falando', 'Sócio e equipe no mesmo negócio', 'Pix, boleto ou cartão. Sem fidelidade']
  const [price, unit] = PLAN_PRICE_LABEL.split('/')
  return (
    <section id="preco" className="scroll-mt-16 bg-canvas py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="mx-auto max-w-2xl text-center">
          <Eyebrow>Preço</Eyebrow>
          <H2 className="mt-4">Um plano. Tudo incluso.</H2>
          <p className="mt-4 text-lg text-stone-600">Uma única venda com o lucro certo já paga o mês inteiro.</p>
        </Reveal>
        <Reveal delay={100}>
          <div className="relative mx-auto mt-12 max-w-md">
            <div aria-hidden className="absolute -inset-1 rounded-[2rem] bg-gradient-to-br from-brand-500 via-brand-700 to-brand-900 opacity-80 blur" />
            <div className="relative rounded-[1.8rem] bg-white p-7 sm:p-9">
              <p className="inline-flex rounded-full bg-brand-500 px-3 py-1 text-xs font-bold tracking-wide text-white uppercase">{TRIAL_DAYS} dias grátis</p>
              <p className="mt-5 flex items-end gap-1.5">
                <span className="font-display text-5xl font-extrabold tracking-tight tabular">{price.trim()}</span>
                <span className="pb-1.5 text-stone-500">/{unit}</span>
              </p>
              <p className="mt-1 text-sm font-medium text-brand-700">É {PER_DAY}.</p>
              <ul className="mt-6 space-y-3">
                {items.map((t) => <li key={t} className="flex items-start gap-2.5"><Check className="mt-1 text-brand-600" /><span>{t}</span></li>)}
              </ul>
              <Cta where="preco" className="mt-8 w-full">Começar meus {TRIAL_DAYS} dias grátis</Cta>
              <p className="mt-3 text-center text-sm text-stone-500">Sem cartão para testar. Você só paga se decidir continuar.</p>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

function Trust() {
  const items = [
    { icon: ICONS.layers, title: 'Servidores no Brasil', text: 'Seus dados ficam em São Paulo, com conexão protegida.' },
    { icon: ICONS.eyeOff, title: 'Só você e sua equipe veem', text: 'Cada negócio é separado. Ninguém de fora acessa os seus números.' },
    { icon: ICONS.clock, title: 'Histórico que não some', text: 'Nada é apagado por engano: um erro é desfeito com registro de quem e quando.' },
    { icon: ICONS.pencil, title: 'Dentro da LGPD', text: 'Termos claros e um canal direto para exercer seus direitos sobre os dados.' },
  ]
  return (
    <section className="bg-white py-20 sm:py-24">
      <div className="mx-auto grid max-w-6xl gap-4 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        {items.map((t, i) => (
          <Reveal key={t.title} delay={i * 80}>
            <div className="h-full rounded-3xl p-5 ring-1 ring-stone-200">
              <span className="grid size-10 place-items-center rounded-xl bg-stone-900 text-white"><Icon d={t.icon} className="size-[18px]" /></span>
              <h3 className="mt-4 font-bold">{t.title}</h3>
              <p className="mt-1 text-sm text-stone-600">{t.text}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  )
}

function Faq() {
  const { PLAN_PRICE_LABEL, TRIAL_DAYS } = usePlan()
  const qs: [string, string][] = [
    ['Preciso instalar alguma coisa?', 'Não. Funciona no navegador do celular ou do computador. Se quiser, adicione um atalho na tela inicial do celular e ele abre como um aplicativo.'],
    ['Preciso de cartão de crédito para testar?', `Não. Você cria a conta com e-mail e senha e usa tudo por ${TRIAL_DAYS} dias, sem cadastrar cartão.`],
    ['O que acontece depois do teste grátis?', `Para continuar registrando, você assina por ${PLAN_PRICE_LABEL}, no Pix, boleto ou cartão. Se não assinar, seus dados continuam guardados para consulta.`],
    ['Posso cancelar quando quiser?', 'Pode. O cancelamento é feito em Configurações, sem multa e sem fidelidade. O acesso continua até o fim do período já pago.'],
    ['Serve para quem vende pouco?', 'Serve. Quem vende pouco é quem mais sente quando uma venda dá prejuízo sem perceber. Dá para começar com uma peça só.'],
    ['Meu sócio pode usar junto?', 'Pode. Você convida pelo e-mail e escolhe o que cada pessoa pode fazer: só consultar, registrar operações ou administrar.'],
    ['E se eu registrar algo errado?', 'É só desfazer. O app guarda o registro do que foi desfeito, então os números sempre batem.'],
  ]
  return (
    <section id="duvidas" className="scroll-mt-16 bg-canvas py-20 sm:py-28">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <Reveal className="text-center">
          <Eyebrow>Dúvidas</Eyebrow>
          <H2 className="mt-4">Perguntas frequentes</H2>
        </Reveal>
        <div className="mt-10 space-y-3">
          {qs.map(([q, a]) => (
            <details key={q} className="faq group rounded-2xl bg-white shadow-card open:shadow-float">
              <summary className="flex cursor-pointer list-none items-center gap-3 p-5 text-left font-semibold">
                <span className="flex-1">{q}</span>
                <span className="grid size-8 place-items-center rounded-full bg-stone-100 transition group-open:rotate-45 group-open:bg-brand-500 group-open:text-white">
                  <Icon d={ICONS.plus} className="size-4" />
                </span>
              </summary>
              <p className="px-5 pb-5 text-stone-600">{a}</p>
            </details>
          ))}
        </div>
        <p className="mt-8 text-center text-stone-600">
          Ficou outra dúvida? Escreva para <a className="font-semibold text-brand-700 underline" href={`mailto:${LEGAL.contactEmail}`}>{LEGAL.contactEmail}</a>
        </p>
      </div>
    </section>
  )
}

function FinalCta() {
  const { TRIAL_DAYS } = usePlan()
  return (
    <section className="bg-white px-4 py-16 sm:px-6 sm:py-24">
      <Reveal>
        <div className="hero-surface relative mx-auto max-w-5xl overflow-hidden rounded-[2rem] px-6 py-14 text-center text-white sm:px-12 sm:py-20">
          <div aria-hidden className="landing-grid absolute inset-0 opacity-30" />
          <div className="relative">
            <H2>Seu próximo lucro merece ser contado <span className="text-highlight">certo</span>.</H2>
            <p className="mx-auto mt-4 max-w-xl text-lg text-white/80">Comece hoje, cadastre a primeira peça em menos de um minuto e veja seu lucro de verdade.</p>
            <Cta variant="light" where="final" className="mt-8 w-full sm:w-auto" />
            <p className="mt-4 text-sm text-white/60">{TRIAL_DAYS} dias grátis · sem cartão · cancela quando quiser</p>
          </div>
        </div>
      </Reveal>
    </section>
  )
}

function Footer() {
  return (
    <footer className="bg-white pb-28 sm:pb-10">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-4 border-t border-stone-200 px-4 pt-8 text-sm text-stone-500 sm:flex-row sm:px-6">
        <div className="flex items-center gap-2"><Logo className="size-6" /><span className="font-semibold text-stone-700">{BRAND.name}</span></div>
        <nav className="flex flex-wrap justify-center gap-x-5 gap-y-2 sm:ml-auto">
          <Link to="/termos" className="hover:text-stone-900">Termos de Uso</Link>
          <Link to="/privacidade" className="hover:text-stone-900">Privacidade</Link>
          <a href={`mailto:${LEGAL.contactEmail}`} className="hover:text-stone-900">Contato</a>
          <Link to="/entrar" className="hover:text-stone-900">Entrar</Link>
        </nav>
      </div>
    </footer>
  )
}

/** Barra fixa no celular, aparece depois do topo. */
function StickyMobileCta() {
  const { TRIAL_DAYS } = usePlan()
  const [show, setShow] = useState(false)
  useEffect(() => {
    const on = () => setShow(window.scrollY > window.innerHeight * 0.8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  return (
    <div className={`fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 transition duration-300 sm:hidden ${show ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-6 opacity-0'}`}>
      <div className="flex items-center gap-3 rounded-2xl bg-white/90 p-2 pl-4 shadow-float ring-1 ring-stone-200 backdrop-blur-xl">
        <p className="flex-1 text-[13px] leading-tight text-stone-600"><strong className="block text-stone-900">{TRIAL_DAYS} dias grátis</strong>sem cartão</p>
        <Link to={SIGNUP} onClick={() => track('Lead', { where: 'barra-celular' })} className="rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white">Começar agora</Link>
      </div>
    </div>
  )
}

export function LandingPage() {
  useEffect(() => {
    document.title = `${BRAND.name} · ${BRAND.tagline}`
    initAnalytics()
  }, [])
  return (
    <div className="bg-white text-stone-900">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:p-2">Pular para o conteúdo</a>
      <TopBar />
      <main id="conteudo">
        <Hero />
        <SegmentStrip />
        <Pains />
        <HowItWorks />
        <Features />
        <ProfitCalculator />
        <Comparison />
        <Pricing />
        <Trust />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
      <StickyMobileCta />
    </div>
  )
}
