import { describe, expect, it } from 'vitest'
import { errorMessage } from './errors'

describe('errorMessage', () => {
  it('mantém mensagens de negócio', () => {
    expect(errorMessage({ message: 'Estoque insuficiente para "Mesa".', code: 'P0001' })).toBe('Estoque insuficiente para "Mesa".')
  })
  it('traduz erros de rede e permissão', () => {
    expect(errorMessage(new TypeError('Failed to fetch'))).toMatch(/Sem conexão/)
    expect(errorMessage({ message: 'permission denied for table sales', code: '42501' })).toMatch(/permissão/)
  })
  it('traduz unicidade', () => {
    expect(errorMessage({ message: 'duplicate key', code: '23505' })).toMatch(/Já existe/)
  })
})
