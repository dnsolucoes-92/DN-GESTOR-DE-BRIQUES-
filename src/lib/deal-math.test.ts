import { describe, expect, it } from 'vitest'
import { estimateDeal, formatPct, minimumPrice } from './deal-math'

describe('estimateDeal', () => {
  it('exemplo da bicicleta: 500 + 150 + 50, vende por 1.000', () => {
    const e = estimateDeal({ acquisition: 50_000, investments: 20_000, salePrice: 100_000 })
    expect(e).toEqual({ totalCost: 70_000, result: 30_000, marginPct: 30, roiPct: 42.86 })
  })
  it('despesas da venda reduzem o resultado', () => {
    expect(estimateDeal({ acquisition: 50_000, investments: 0, salePrice: 100_000, sellingCosts: 10_000 }).result).toBe(40_000)
  })
  it('prejuízo aparece negativo', () => {
    const e = estimateDeal({ acquisition: 80_000, investments: 30_000, salePrice: 100_000 })
    expect(e.result).toBe(-10_000)
    expect(e.marginPct).toBe(-10)
  })
  it('sem custo ou sem preço: não inventa resultado', () => {
    expect(estimateDeal({ acquisition: null, investments: 100, salePrice: 1000 })).toEqual({ totalCost: null, result: null, marginPct: null, roiPct: null })
    expect(estimateDeal({ acquisition: 100, investments: 0, salePrice: null }).result).toBeNull()
  })
  it('denominador zero não gera Infinity', () => {
    const e = estimateDeal({ acquisition: 0, investments: 0, salePrice: 0 })
    expect(e.marginPct).toBeNull()
    expect(e.roiPct).toBeNull()
  })
})

describe('minimumPrice', () => {
  it('(custo + fixas + lucro) ÷ (1 − taxa)', () => {
    // (700 + 50 + 100) / 0,85 = 1000
    expect(minimumPrice({ totalCost: 70_000, fixedCosts: 5_000, minProfit: 10_000, feePct: 15 })).toBe(100_000)
  })
  it('arredonda para cima', () => {
    expect(minimumPrice({ totalCost: 10_000, feePct: 3 })).toBe(10_310) // 10309,27… → 10310
  })
  it('sem taxa = soma simples', () => {
    expect(minimumPrice({ totalCost: 70_000 })).toBe(70_000)
  })
  it('taxa inválida devolve null', () => {
    expect(minimumPrice({ totalCost: 1, feePct: 100 })).toBeNull()
    expect(minimumPrice({ totalCost: 1, feePct: -1 })).toBeNull()
    expect(minimumPrice({ totalCost: 1, feePct: Number.NaN })).toBeNull()
  })
})

describe('formatPct', () => {
  it('formata em pt-BR', () => {
    expect(formatPct(42.86)).toBe('42,86%')
    expect(formatPct(30)).toBe('30%')
    expect(formatPct(null)).toBe('—')
  })
})
