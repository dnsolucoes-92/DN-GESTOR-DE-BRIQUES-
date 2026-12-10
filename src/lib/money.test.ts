import { describe, expect, it } from 'vitest'
import { centsToDecimal, centsToInput, formatMoney, parseMoneyToCents, toCents } from './money'

describe('parseMoneyToCents', () => {
  it.each([
    ['10', 1000],
    ['10,5', 1050],
    ['10,50', 1050],
    ['1.234,56', 123456],
    ['1234.56', 123456],
    ['1234.5', 123450],
    ['1.234', 123400],
    ['1.234.567', 123456700],
    ['R$ 99,90', 9990],
    ['0', 0],
    [' 7 ', 700],
  ])('%s -> %d', (input, cents) => {
    expect(parseMoneyToCents(input)).toBe(cents)
  })

  it.each(['', 'abc', '1,2,3', '10,555', '-5', '1.23.4', '12.3456'])('rejeita %s', (input) => {
    expect(parseMoneyToCents(input)).toBeNull()
  })

  it('evita erro de ponto flutuante', () => {
    expect(parseMoneyToCents('0,29')).toBe(29)
    expect(parseMoneyToCents('1,15')).toBe(115)
  })
})

describe('conversões', () => {
  it('centsToDecimal', () => {
    expect(centsToDecimal(123456)).toBe('1234.56')
    expect(centsToDecimal(5)).toBe('0.05')
    expect(centsToDecimal(-150)).toBe('-1.50')
  })
  it('toCents', () => {
    expect(toCents('1234.56')).toBe(123456)
    expect(toCents('10')).toBe(1000)
    expect(toCents('10.5')).toBe(1050)
    expect(toCents(null)).toBe(0)
    expect(toCents('-3.10')).toBe(-310)
  })
  it('formatMoney', () => {
    expect(formatMoney('1234.5').replace(/\s/g, ' ')).toBe('R$ 1.234,50')
  })
  it('centsToInput', () => {
    expect(centsToInput(1050)).toBe('10,50')
    expect(centsToInput(null)).toBe('')
  })
})
