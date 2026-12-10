/**
 * Valores monetários trafegam como string decimal ("1234.56") entre o app e o
 * banco (NUMERIC), e cálculos locais usam centavos inteiros — nunca float.
 */

/** Converte texto digitado (pt-BR ou ponto decimal) em centavos. null = inválido/vazio. */
export function parseMoneyToCents(input: string | null | undefined): number | null {
  if (input == null) return null
  let s = String(input).trim().replace(/^R\$\s*/i, '').replace(/\s/g, '')
  if (s === '') return null
  if (!/^\d[\d.,]*$/.test(s)) return null
  if (s.includes(',')) {
    // vírgula é o separador decimal; pontos são de milhar
    if ((s.match(/,/g) ?? []).length > 1) return null
    s = s.replace(/\./g, '').replace(',', '.')
  } else {
    const dots = (s.match(/\./g) ?? []).length
    if (dots === 1 && /\.\d{1,2}$/.test(s)) {
      // "1234.5" ou "1234.56": ponto decimal
    } else if (dots >= 1) {
      // "1.234" ou "1.234.567": pontos de milhar
      if (!/^\d{1,3}(\.\d{3})+$/.test(s)) return null
      s = s.replace(/\./g, '')
    }
  }
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const [int, dec = ''] = s.split('.')
  if (int.length > 12) return null
  return Number(int) * 100 + Number(dec.padEnd(2, '0'))
}

/** Centavos -> string decimal para o banco ("1234.50"). */
export function centsToDecimal(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(Math.round(cents))
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** Valor vindo do banco (string/number NUMERIC) -> centavos. */
export function toCents(value: string | number | null | undefined): number {
  if (value == null || value === '') return 0
  const [int, dec = ''] = String(value).split('.')
  const negative = int.startsWith('-')
  const cents = Math.abs(Number(int)) * 100 + Number((dec + '00').slice(0, 2))
  return negative ? -cents : cents
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export function formatCents(cents: number): string {
  return brl.format(cents / 100)
}

/** Formata um valor NUMERIC vindo do banco. */
export function formatMoney(value: string | number | null | undefined): string {
  return formatCents(toCents(value))
}

/** Centavos -> texto editável em pt-BR ("1234,50"). */
export function centsToInput(cents: number | null): string {
  if (cents == null) return ''
  return centsToDecimal(cents).replace('.', ',')
}
