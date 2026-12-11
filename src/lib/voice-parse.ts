/**
 * Interpreta uma frase falada (ou digitada) em português para pré-preencher o cadastro de mercadoria.
 *
 *   "comprei uma bicicleta, paguei 150, gastei 30 com pneu e quero vender a 300, 400"
 *     → nome "Bicicleta", custo 150, gasto "pneu" 30, preço 400 (mínimo 300)
 *
 * É determinístico e roda no navegador (sem custo, sem enviar a frase a terceiros).
 * O resultado é só uma sugestão: a pessoa confere o formulário antes de salvar.
 */

export interface ParsedCost { description: string; cents: number }

export interface ParsedItem {
  name: string | null
  quantity: number
  /** Custo de aquisição por unidade. */
  unitCostCents: number | null
  /** true quando a frase deu o valor total de várias unidades e ele foi dividido. */
  costWasTotal: boolean
  /** "gastei 30 com pneu" — entram no custo da mercadoria. */
  costAdditions: ParsedCost[]
  /** "preciso gastar 50" — ainda não gasto: vai para as observações, não para o custo. */
  plannedCosts: ParsedCost[]
  listedPriceCents: number | null
  /** "vender a 300, 400" — o menor valor vira preço mínimo nas observações. */
  minPriceCents: number | null
}

// ---------------------------------------------------------------------------
// Números: "150", "R$ 1.500,50", "2 mil", "cento e cinquenta", "dois mil e quinhentos"
// ---------------------------------------------------------------------------
const WORDS: Record<string, number> = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7,
  oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, catorze: 14, quatorze: 14, quinze: 15,
  dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40,
  cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100, cento: 100,
  duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400,
  quinhentos: 500, quinhentas: 500, seiscentos: 600, seiscentas: 600, setecentos: 700, setecentas: 700,
  oitocentos: 800, oitocentas: 800, novecentos: 900, novecentas: 900, mil: 1000,
}
// Mais longas primeiro, para "dezesseis" não casar como "dez".
const W = Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')
const NUM_WORDS = `(?:${W})(?:\\s+(?:e\\s+)?(?:${W}))*`
const DIGITS = `\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?`
/** Uma quantia em dinheiro (grupo de captura fica por conta de quem usa). */
const MONEY = `(?:r\\$\\s*)?(?:(?:${DIGITS})(?:\\s*mil)?|${NUM_WORDS})(?:\\s*(?:reais|real|contos?|pilas?))?`

/** Converte uma quantia por extenso ou em algarismos para centavos; null se não entender. */
export function moneyToCents(raw: string): number | null {
  let s = raw.toLowerCase().replace(/r\$/g, '').replace(/\b(reais|real|contos?|pilas?)\b/g, '').trim()
  if (!s) return null
  const thousand = /\s*mil$/.test(s) && /\d/.test(s)
  if (thousand) s = s.replace(/\s*mil$/, '')
  if (/^\d/.test(s)) {
    let n: number
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) n = Number(s.replace(/\./g, '').replace(',', '.'))
    else n = Number(s.replace(',', '.'))
    if (!Number.isFinite(n)) return null
    return Math.round(n * (thousand ? 1000 : 1) * 100)
  }
  let total = 0, current = 0, seen = false
  for (const tok of s.split(/\s+/)) {
    if (tok === 'e') continue
    const v = WORDS[tok]
    if (v === undefined) return null
    seen = true
    if (v === 1000) { total += (current || 1) * 1000; current = 0 } else current += v
  }
  return seen ? (total + current) * 100 : null
}

function wordToInt(tok: string): number | null {
  if (/^\d+$/.test(tok)) return Number(tok)
  const v = WORDS[tok]
  return v !== undefined && v > 0 && v < 1000 ? v : null
}

// ---------------------------------------------------------------------------
// Frase
// ---------------------------------------------------------------------------
const VERBS = '(?:paguei|gastei|investi|coloquei|custou|saiu|quero|vou|preciso|pretendo|tenho que|terei que|vender|vendo|anunciar)'
/** Fim de um trecho: pontuação, "e <verbo>", outro verbo ou fim da frase. */
const END = `(?=\\s*[,.;!?]|\\s+e\\s*[,.;]|\\s+e\\s+${VERBS}\\b|\\s+${VERBS}\\b|\\s*$)`
const PREP = '(?:com|em|no|na|nos|nas|de|do|da|pra|para|num|numa)'

function clean(desc: string | undefined): string {
  return (desc ?? '').replace(/\s+e$/, '').replace(/^(?:o|a|os|as|um|uma|uns|umas)\s+/, '').replace(/\s+/g, ' ').trim()
}
function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

export function parseItemPhrase(input: string): ParsedItem {
  const out: ParsedItem = {
    name: null, quantity: 1, unitCostCents: null, costWasTotal: false,
    costAdditions: [], plannedCosts: [], listedPriceCents: null, minPriceCents: null,
  }
  // Minúsculas, mas mantém os acentos (o nome sai como foi dito).
  let text = ` ${input.toLowerCase().replace(/\s+/g, ' ').trim()} `
  if (!text.trim()) return out
  /** Apaga um trecho já interpretado para não ser lido de novo por outra regra. */
  const blank = (m: string) => { text = text.replace(m, ' ; ') }

  // 1) Preço de venda, com faixa opcional: "vender a 300, 400" / "vender entre 300 e 400"
  const price = new RegExp(`(?:\\b(?:quero|vou|pretendo|penso em|posso|dá pra|da pra))?\\s*\\b(?:vender|vendo|anunciar|anuncio)\\s+(?:ela|ele|isso|essa|esse)?\\s*(?:entre|a|por|em|pra|para|de|uns|umas)?\\s*(${MONEY})(?:\\s*(?:,|a|ou|até|ate|e)\\s*(${MONEY}))?`)
  const pm = text.match(price)
  if (pm) {
    const a = moneyToCents(pm[1]); const b = pm[2] ? moneyToCents(pm[2]) : null
    if (a != null && b != null && a !== b) { out.listedPriceCents = Math.max(a, b); out.minPriceCents = Math.min(a, b) }
    else out.listedPriceCents = a
    blank(pm[0])
  }

  // 2) Gasto previsto (ainda não aconteceu): "preciso gastar 50 com pintura"
  const planned = new RegExp(`\\b(?:preciso|vou|tenho que|terei que|vai|devo)\\s+(?:gastar|investir|colocar)\\s+(?:mais\\s+)?(?:uns\\s+|umas\\s+)?(${MONEY})(?:\\s+${PREP}\\s+(.+?))?${END}`, 'g')
  for (const m of [...text.matchAll(planned)]) {
    const cents = moneyToCents(m[1])
    if (cents) out.plannedCosts.push({ description: clean(m[2]) || 'Preparação', cents })
    blank(m[0])
  }

  // 3) Gasto feito: "gastei 30 com pneu", "investi 20 na limpeza"
  const spent = new RegExp(`\\b(?:gastei|investi|coloquei|paguei mais)\\s+(?:mais\\s+)?(?:uns\\s+|umas\\s+)?(${MONEY})(?:\\s+${PREP}\\s+(.+?))?${END}`, 'g')
  for (const m of [...text.matchAll(spent)]) {
    const cents = moneyToCents(m[1])
    if (cents) out.costAdditions.push({ description: clean(m[2]) || 'Preparação', cents })
    blank(m[0])
  }

  // 4) O que foi comprado (e quantas): "comprei 3 bicicletas por 300"
  const buy = new RegExp(`\\b(?:comprei|peguei|adquiri|arrematei|cadastrar|cadastra|cadastre|adicionar|adiciona|tenho)\\s+(.+?)(?=\\s+(?:por|de|a)\\s+${MONEY}|\\s*[,.;!?]|\\s+e\\s+${VERBS}\\b|\\s+${VERBS}\\b|$)`)
  const bm = text.match(buy)
  let rawName = bm?.[1]
  if (bm) blank(bm[0])
  if (!rawName) {
    // Sem verbo: "bicicleta caloi, paguei 150" — usa o primeiro trecho, se não começar por número/verbo.
    const first = input.toLowerCase().split(/[,.;!?]/)[0].trim()
    if (first && !new RegExp(`^(?:${VERBS}|r\\$|\\d)`).test(first)) { rawName = first; text = text.replace(first, ' ') }
  }
  if (rawName) {
    let name = rawName.trim()
    const q = name.match(new RegExp(`^(\\d+|${W})\\s+(.+)$`))
    if (q && wordToInt(q[1]) != null) { out.quantity = wordToInt(q[1]) ?? 1; name = q[2] }
    name = clean(name)
    // Recupera a grafia original ("Caloi") — toLowerCase preserva o comprimento em português.
    const at = name ? input.replace(/\s+/g, ' ').toLowerCase().indexOf(name) : -1
    if (at >= 0) name = input.replace(/\s+/g, ' ').slice(at, at + name.length)
    out.name = name ? capitalize(name).slice(0, 160) : null
  }

  // 5) Custo de aquisição: "paguei 150", "custou 150", "por 150", "150 cada"
  const cost = new RegExp(`\\b(?:paguei|custou|custaram|saiu|saíram|sairam|por|de|a)\\s+(?:uns\\s+|umas\\s+)?(${MONEY})(\\s+(?:cada|a unidade|por unidade|cada uma|cada um))?`)
  const cm = text.match(cost)
  if (cm) {
    const cents = moneyToCents(cm[1])
    const each = Boolean(cm[2]) || /\b(?:cada|a unidade|por unidade)\b/.test(text)
    if (cents != null) {
      if (out.quantity > 1 && !each) { out.unitCostCents = Math.round(cents / out.quantity); out.costWasTotal = true }
      else out.unitCostCents = cents
    }
  }
  return out
}

/** Texto para as observações com o que não vira campo (gasto previsto, preço mínimo). */
export function parsedNotes(p: ParsedItem, format: (cents: number) => string): string {
  const lines: string[] = []
  if (p.minPriceCents != null) lines.push(`Preço mínimo: ${format(p.minPriceCents)}`)
  for (const c of p.plannedCosts) lines.push(`Gasto previsto: ${format(c.cents)} (${c.description})`)
  return lines.join('\n')
}
