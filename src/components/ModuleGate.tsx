import type { ReactNode } from 'react'
import { useBusiness } from '../lib/business'
import { EmptyState, LinkButton } from './ui'

/** Módulo desligado: a página some do menu; o acesso direto explica como ligar. */
export function ModuleGate({ module, label, children }: { module: 'expenses' | 'contacts'; label: string; children: ReactNode }) {
  const { modules, canAdmin } = useBusiness()
  if (modules[module]) return children
  return (
    <EmptyState title={`${label} está desligado`}
      description={canAdmin ? 'Ligue este módulo em Configurações se quiser usá-lo. Nenhum dado é perdido ao ligar ou desligar.' : 'Peça a um administrador do negócio para ligar este módulo.'}
      action={canAdmin ? <LinkButton to="/configuracoes" variant="secondary">Ir para Configurações</LinkButton> : undefined} />
  )
}
