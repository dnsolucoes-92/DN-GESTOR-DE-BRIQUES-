import { describe, expect, it } from 'vitest'
import { daysInStock, expectedProfitCents, isStale, salePrice } from './inventory'

describe('salePrice', () => {
  it('prefere o preço anunciado ao sugerido', () => {
    expect(salePrice({ listed_price: '300.00', suggested_price: '280.00' })).toBe('300.00')
    expect(salePrice({ listed_price: null, suggested_price: '280.00' })).toBe('280.00')
    expect(salePrice({ listed_price: null, suggested_price: null })).toBeNull()
  })
})

describe('expectedProfitCents', () => {
  it('usa o custo total (aquisição + acréscimos): 300 − 200 = 100', () => {
    expect(expectedProfitCents({ unit_cost: '150.00', unit_total_cost: '200.00', listed_price: '300.00', suggested_price: null })).toBe(10000)
  })
  it('pode ser negativo (vendendo abaixo do custo)', () => {
    expect(expectedProfitCents({ unit_cost: '150.00', unit_total_cost: '200.00', listed_price: '150.50', suggested_price: null })).toBe(-4950)
  })
  it('é null sem preço ou sem custo de aquisição', () => {
    expect(expectedProfitCents({ unit_cost: null, unit_total_cost: '50.00', listed_price: '300.00', suggested_price: null })).toBeNull()
    expect(expectedProfitCents({ unit_cost: null, unit_total_cost: null, listed_price: '300.00', suggested_price: null })).toBeNull()
    expect(expectedProfitCents({ unit_cost: '150.00', unit_total_cost: '200.00', listed_price: null, suggested_price: null })).toBeNull()
  })
})

describe('daysInStock / isStale', () => {
  it('conta dias corridos, inclusive atravessando meses', () => {
    expect(daysInStock('2026-12-01', '2026-12-11')).toBe(10)
    expect(daysInStock('2026-11-30', '2026-12-01')).toBe(1)
    expect(daysInStock('2026-12-11', '2026-12-11')).toBe(0)
  })
  it('nunca é negativo e tolera data inválida', () => {
    expect(daysInStock('2026-12-12', '2026-12-11')).toBe(0)
    expect(daysInStock('lixo', '2026-12-11')).toBe(0)
  })
  it('parada = mais de 30 dias e com saldo', () => {
    expect(isStale({ acquired_on: '2026-11-10', quantity_on_hand: 1 }, '2026-12-11')).toBe(true)
    expect(isStale({ acquired_on: '2026-11-11', quantity_on_hand: 1 }, '2026-12-11')).toBe(false)
    expect(isStale({ acquired_on: '2026-01-01', quantity_on_hand: 0 }, '2026-12-11')).toBe(false)
  })
})
