import { describe, expect, it } from 'vitest'
import { formatDate, formatInstantDate, periodRange } from './dates'

describe('periodRange', () => {
  const now = new Date(2026, 2, 15) // 15/03/2026
  it('hoje', () => expect(periodRange('today', now)).toEqual({ from: '2026-03-15', to: '2026-03-15' }))
  it('7 dias inclui hoje', () => expect(periodRange('7d', now)).toEqual({ from: '2026-03-09', to: '2026-03-15' }))
  it('30 dias', () => expect(periodRange('30d', now)).toEqual({ from: '2026-02-14', to: '2026-03-15' }))
  it('este mês', () => expect(periodRange('month', now)).toEqual({ from: '2026-03-01', to: '2026-03-15' }))
  it('mês anterior (fevereiro)', () => expect(periodRange('prev_month', now)).toEqual({ from: '2026-02-01', to: '2026-02-28' }))
  it('mês anterior na virada do ano', () =>
    expect(periodRange('prev_month', new Date(2026, 0, 10))).toEqual({ from: '2025-12-01', to: '2025-12-31' }))
})

describe('formatDate', () => {
  it('não sofre com fuso', () => expect(formatDate('2026-01-01')).toBe('01/01/2026'))
  it('vazio', () => expect(formatDate(null)).toBe('—'))
})

describe('formatInstantDate', () => {
  it('usa o fuso de São Paulo, não o UTC', () => {
    expect(formatInstantDate('2026-12-25T02:40:00Z')).toBe('24/12/2026')
    expect(formatInstantDate('2026-12-25T03:00:00Z')).toBe('25/12/2026')
    expect(formatInstantDate(null)).toBe('—')
  })
})
