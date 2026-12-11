import { toCents } from './money'
import type { InventoryItem } from './types'

/** Peça é considerada "parada" a partir deste número de dias em estoque. */
export const STALE_DAYS = 30

type PricedItem = Pick<InventoryItem, 'unit_cost' | 'unit_total_cost' | 'listed_price' | 'suggested_price'>

/** Preço de venda de referência: o anunciado; se não houver, o sugerido. */
export function salePrice(item: Pick<InventoryItem, 'listed_price' | 'suggested_price'>): string | null {
  return item.listed_price ?? item.suggested_price
}

/**
 * Lucro previsto por unidade, em centavos: preço − custo total (aquisição + acréscimos).
 * null quando falta o preço ou o custo de aquisição (só os acréscimos não bastam: o lucro sairia inflado).
 */
export function expectedProfitCents(item: PricedItem): number | null {
  const price = salePrice(item)
  if (price == null || item.unit_cost == null || item.unit_total_cost == null) return null
  return toCents(price) - toCents(item.unit_total_cost)
}

/** Dias corridos desde a entrada (datas ISO yyyy-mm-dd, sem fuso). Nunca negativo. */
export function daysInStock(acquiredOn: string, todayIso: string): number {
  const ms = Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${acquiredOn}T00:00:00Z`)
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86_400_000)) : 0
}

export function isStale(item: Pick<InventoryItem, 'acquired_on' | 'quantity_on_hand'>, todayIso: string): boolean {
  return item.quantity_on_hand > 0 && daysInStock(item.acquired_on, todayIso) > STALE_DAYS
}
