/**
 * Converte erros do Supabase/PostgREST em mensagens compreensíveis.
 * As RPCs já lançam mensagens em português (RAISE EXCEPTION); erros técnicos
 * são traduzidos ou substituídos por uma mensagem genérica — nunca escondidos
 * como sucesso.
 */
export function errorMessage(err: unknown): string {
  if (!err) return 'Ocorreu um erro inesperado.'
  const e = err as { message?: string; code?: string; details?: string }
  const msg = e.message ?? String(err)

  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
    return 'Sem conexão com o servidor. Verifique sua internet e tente novamente.'
  }
  if (e.code === '42501' && /new row violates row-level security/i.test(msg)) {
    return 'Não foi possível salvar: você não tem permissão ou a assinatura deste negócio está vencida (veja Configurações).'
  }
  if (e.code === '42501' && /permission denied|row-level security/i.test(msg)) {
    return 'Você não tem permissão para esta operação.'
  }
  if (/JWT expired|invalid JWT/i.test(msg)) return 'Sua sessão expirou. Entre novamente.'
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou senha incorretos.'
  if (/User already registered/i.test(msg)) return 'Já existe uma conta com este e-mail.'
  if (/Password should be at least/i.test(msg)) return 'A senha deve ter pelo menos 6 caracteres.'
  if (/Email not confirmed/i.test(msg)) return 'Confirme seu e-mail antes de entrar (verifique sua caixa de entrada).'
  if (e.code === 'PT402') return msg // assinatura inativa: a mensagem do banco já orienta o usuário
  if (e.code === '23505') return 'Já existe um registro com estes dados.'
  if (e.code === '23503' && /update or delete on/i.test(msg)) return 'Este registro está em uso e não pode ser excluído.'
  if (e.code === '23514' || e.code === '23502') return 'Algum dado informado é inválido. Revise os campos.'
  return msg
}
