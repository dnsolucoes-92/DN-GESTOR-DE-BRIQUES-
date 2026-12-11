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
  it('traduz exclusão bloqueada por uso (FK) só quando é exclusão', () => {
    expect(errorMessage({ code: '23503', message: 'update or delete on table "categories" violates foreign key constraint' })).toMatch(/em uso/)
    expect(errorMessage({ code: '23503', message: 'insert or update on table "x" violates foreign key constraint' })).not.toMatch(/em uso/)
  })
  it('assinatura inativa (PT402) mostra a mensagem do servidor', () => {
    expect(errorMessage({ code: 'PT402', message: 'A assinatura deste negócio não está ativa.' })).toBe('A assinatura deste negócio não está ativa.')
  })
  it('RLS em inserção sugere verificar a assinatura', () => {
    expect(errorMessage({ code: '42501', message: 'new row violates row-level security policy for table "categories"' })).toMatch(/assinatura/)
  })
})
