export type PeriodKey = 'today' | '7d' | '30d' | 'month' | 'prev_month' | 'custom'

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  today: 'Hoje',
  '7d': 'Últimos 7 dias',
  '30d': 'Últimos 30 dias',
  month: 'Este mês',
  prev_month: 'Mês anterior',
  custom: 'Personalizado',
}

/** Data local no formato ISO (YYYY-MM-DD), sem conversão para UTC. */
export function toISODate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function today(): string {
  return toISODate(new Date())
}

export function periodRange(key: Exclude<PeriodKey, 'custom'>, now = new Date()): { from: string; to: string } {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = toISODate(d)
  switch (key) {
    case 'today':
      return { from: end, to: end }
    case '7d':
      return { from: toISODate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 6)), to: end }
    case '30d':
      return { from: toISODate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 29)), to: end }
    case 'month':
      return { from: toISODate(new Date(d.getFullYear(), d.getMonth(), 1)), to: end }
    case 'prev_month':
      return {
        from: toISODate(new Date(d.getFullYear(), d.getMonth() - 1, 1)),
        to: toISODate(new Date(d.getFullYear(), d.getMonth(), 0)),
      }
  }
}

/** "2026-11-20" -> "20/11/2026" (sem fuso horário). */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

/** Data de um instante (timestamptz) no fuso de São Paulo, o mesmo usado na cobrança. */
export function formatInstantDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso))
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}
