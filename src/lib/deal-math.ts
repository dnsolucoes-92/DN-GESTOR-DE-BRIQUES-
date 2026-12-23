/**
 * Motor de cálculo de um negócio (compra e revenda de um bem).
 * Tudo em CENTAVOS inteiros; percentuais devolvidos com 2 casas (number) ou null
 * quando o denominador é zero/desconhecido — nunca "Infinity" nem resultado fictício.
 */

export interface DealInput {
  /** Valor de aquisição (o que pagou/pretende pagar). null = ainda não sabe. */
  acquisition: number | null
  /** Investimentos (manutenção, peças, frete). Realizados ou previstos, conforme o uso. */
  investments: number
  /** Preço esperado de venda. null = não definido. */
  salePrice: number | null
  /** Despesas da venda (taxa de plataforma, frete de entrega). */
  sellingCosts?: number
}

export interface DealEstimate {
  totalCost: number | null
  result: number | null
  /** Resultado ÷ receita da venda × 100. */
  marginPct: number | null
  /** Resultado ÷ custo total × 100. */
  roiPct: number | null
}

const pct = (num: number, den: number) => den > 0 ? Math.round((num / den) * 10_000) / 100 : null

export function estimateDeal(d: DealInput): DealEstimate {
  const totalCost = d.acquisition == null ? null : d.acquisition + d.investments
  if (totalCost == null || d.salePrice == null) return { totalCost, result: null, marginPct: null, roiPct: null }
  const result = d.salePrice - totalCost - (d.sellingCosts ?? 0)
  return { totalCost, result, marginPct: pct(result, d.salePrice), roiPct: pct(result, totalCost) }
}

export interface MinPriceInput {
  totalCost: number
  /** Despesas fixas da venda (frete, anúncio). */
  fixedCosts?: number
  /** Lucro mínimo desejado. */
  minProfit?: number
  /** Taxa percentual sobre o preço (ex.: 12 para 12% de comissão). */
  feePct?: number
}

/**
 * Menor preço que cobre custo + despesas fixas + lucro mínimo depois da taxa percentual:
 * (custo + fixas + lucro) ÷ (1 − taxa). Arredonda para CIMA (nunca fica abaixo do mínimo).
 * null se a taxa for ≥ 100% ou inválida.
 */
export function minimumPrice(i: MinPriceInput): number | null {
  const fee = i.feePct ?? 0
  if (!Number.isFinite(fee) || fee < 0 || fee >= 100) return null
  const base = i.totalCost + (i.fixedCosts ?? 0) + (i.minProfit ?? 0)
  if (base <= 0) return 0
  const feeBps = Math.round(fee * 100) // em centésimos de ponto percentual, sem float no denominador
  return Math.ceil((base * 10_000) / (10_000 - feeBps))
}

/** Formata percentual pt-BR ("42,86%"), ou "—". */
export function formatPct(v: number | null): string {
  return v == null ? '—' : `${v.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`
}
