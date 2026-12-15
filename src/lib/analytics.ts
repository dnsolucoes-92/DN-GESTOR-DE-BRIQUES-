/**
 * Medição de anúncios (Meta Pixel e Google Analytics 4), preparada e DESLIGADA
 * por padrão: os scripts só carregam quando VITE_META_PIXEL_ID e/ou
 * VITE_GA4_ID estão definidos no build. Sem eles, track() não faz nada.
 *
 * Também guarda a origem da visita (utm_* da URL do anúncio) para registrar
 * no cadastro, o que permite saber qual campanha trouxe cada cliente.
 *
 * Atenção (LGPD): ao ligar o Pixel/GA, atualizar a Política de Privacidade e
 * avaliar um aviso de cookies.
 */

type Fbq = ((...args: unknown[]) => void) & { queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown }
declare global {
  interface Window { fbq?: Fbq; _fbq?: Fbq; dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void }
}

const PIXEL_ID = (import.meta.env.VITE_META_PIXEL_ID as string | undefined)?.trim()
const GA4_ID = (import.meta.env.VITE_GA4_ID as string | undefined)?.trim()
const UTM_KEY = 'briques.utm'
const UTM_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const

let started = false

function loadScript(src: string) {
  const s = document.createElement('script')
  s.async = true
  s.src = src
  document.head.appendChild(s)
}

/** Carrega os scripts configurados (uma vez) e registra a visualização da página. */
export function initAnalytics() {
  if (started || typeof window === 'undefined') return
  started = true
  captureUtm()
  if (PIXEL_ID && /^\d+$/.test(PIXEL_ID)) {
    const fbq: Fbq = function (...args: unknown[]) { (fbq.queue as unknown[]).push(args) } as Fbq
    fbq.queue = []
    fbq.loaded = true
    fbq.version = '2.0'
    window.fbq = window._fbq = fbq
    loadScript('https://connect.facebook.net/en_US/fbevents.js')
    fbq('init', PIXEL_ID)
    fbq('track', 'PageView')
  }
  if (GA4_ID && /^G-[A-Z0-9]+$/.test(GA4_ID)) {
    window.dataLayer = window.dataLayer ?? []
    window.gtag = function (...args: unknown[]) { window.dataLayer!.push(args) }
    loadScript(`https://www.googletagmanager.com/gtag/js?id=${GA4_ID}`)
    window.gtag('js', new Date())
    window.gtag('config', GA4_ID)
  }
}

/** Eventos de conversão: 'Lead' (clicou para testar) e 'CompleteRegistration' (criou a conta). */
export function track(event: 'Lead' | 'CompleteRegistration', params?: Record<string, string>) {
  window.fbq?.('track', event, params)
  window.gtag?.('event', event === 'Lead' ? 'generate_lead' : 'sign_up', params)
}

/** Guarda os utm_* da primeira visita com anúncio (não sobrescreve com visitas sem utm). */
export function captureUtm() {
  try {
    const q = new URLSearchParams(window.location.search)
    const utm: Record<string, string> = {}
    for (const k of UTM_FIELDS) {
      const v = q.get(k)?.trim()
      if (v) utm[k] = v.slice(0, 100)
    }
    if (Object.keys(utm).length) localStorage.setItem(UTM_KEY, JSON.stringify(utm))
  } catch { /* navegação privada sem localStorage: ignora */ }
}

/** utm_* guardados, para ir junto no cadastro. */
export function storedUtm(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(UTM_KEY) ?? '{}') as Record<string, unknown>
    const out: Record<string, string> = {}
    for (const k of UTM_FIELDS) if (typeof raw[k] === 'string') out[k] = (raw[k] as string).slice(0, 100)
    return out
  } catch { return {} }
}
