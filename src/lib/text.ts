/** "1 venda", "2 vendas", "nenhuma venda" — sem o "(s)" de sistema antigo. */
export function plural(n: number, one: string, many: string, zero?: string): string {
  if (n === 0 && zero) return zero
  return `${n} ${n === 1 ? one : many}`
}

/** Como mostrar quem fez um registro: "você" para o próprio usuário, senão o nome antes do @. */
export function personLabel(email: string | null | undefined, isMe: boolean): string {
  if (isMe) return 'você'
  if (!email) return 'ex-membro'
  return email.split('@')[0]
}
