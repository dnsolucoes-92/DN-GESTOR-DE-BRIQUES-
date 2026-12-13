/**
 * Dados do responsável pelo serviço (controlador, na LGPD), lidos do ambiente
 * de build para não ficarem no repositório. O build de produção exige os dois
 * (vite.config.ts), então nunca se publica um termo sem responsável/contato.
 */
export const LEGAL = {
  controllerName: (import.meta.env.VITE_LEGAL_NAME as string | undefined)?.trim() ?? '',
  contactEmail: (import.meta.env.VITE_LEGAL_EMAIL as string | undefined)?.trim() ?? '',
  /** Mude a versão (e a data) sempre que o texto mudar de forma relevante. */
  version: '2026-12-13',
  updatedAt: '13/12/2026',
}

export const legalConfigured = Boolean(LEGAL.controllerName && LEGAL.contactEmail)
