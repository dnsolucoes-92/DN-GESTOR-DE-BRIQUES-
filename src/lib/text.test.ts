import { describe, expect, it } from 'vitest'
import { personLabel, plural } from './text'

describe('plural', () => {
  it('singular, plural e zero', () => {
    expect(plural(1, 'venda', 'vendas')).toBe('1 venda')
    expect(plural(2, 'venda', 'vendas')).toBe('2 vendas')
    expect(plural(0, 'venda', 'vendas')).toBe('0 vendas')
    expect(plural(0, 'venda', 'vendas', 'nenhuma venda')).toBe('nenhuma venda')
  })
})

describe('personLabel', () => {
  it('não expõe o e-mail completo', () => {
    expect(personLabel('ana@exemplo.com', true)).toBe('você')
    expect(personLabel('joao.silva@exemplo.com', false)).toBe('joao.silva')
    expect(personLabel(undefined, false)).toBe('ex-membro')
  })
})
