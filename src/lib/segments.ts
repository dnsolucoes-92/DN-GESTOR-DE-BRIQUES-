/**
 * Segmentos sugeridos no primeiro acesso. Cada um traz categorias iniciais
 * que o cliente pode desmarcar ou completar — nada aqui é obrigatório.
 */
export interface Segment { id: string; label: string; example: string; categories: string[] }

export const SEGMENTS: Segment[] = [
  { id: 'variados', label: 'De tudo um pouco', example: 'Brique, feira, desapego',
    categories: ['Móveis', 'Eletrônicos', 'Eletrodomésticos', 'Utilidades', 'Ferramentas', 'Outros'] },
  { id: 'moveis', label: 'Móveis', example: 'Sofás, mesas, armários',
    categories: ['Sala', 'Quarto', 'Cozinha', 'Escritório', 'Decoração'] },
  { id: 'eletronicos', label: 'Eletrônicos', example: 'Celulares, TVs, games',
    categories: ['Celulares', 'Computadores', 'TVs e áudio', 'Games', 'Acessórios'] },
  { id: 'eletrodomesticos', label: 'Eletrodomésticos', example: 'Geladeiras, fogões, máquinas',
    categories: ['Geladeiras', 'Fogões', 'Máquinas de lavar', 'Pequenos eletros'] },
  { id: 'veiculos', label: 'Motos e bicicletas', example: 'Motos, bikes, peças',
    categories: ['Motos', 'Bicicletas', 'Peças', 'Acessórios'] },
  { id: 'roupas', label: 'Roupas e calçados', example: 'Brechó, tênis, bolsas',
    categories: ['Roupas', 'Calçados', 'Bolsas', 'Acessórios'] },
  { id: 'ferramentas', label: 'Ferramentas', example: 'Elétricas, manuais, construção',
    categories: ['Elétricas', 'Manuais', 'Construção', 'Jardinagem'] },
  { id: 'outro', label: 'Outro', example: 'Monto minhas categorias', categories: [] },
]

export function segmentById(id: string | null | undefined): Segment | undefined {
  return SEGMENTS.find((s) => s.id === id)
}

/** Normaliza a lista de categorias: remove vazias e repetidas (sem diferenciar maiúsculas). */
export function normalizeCategories(names: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, ' ').slice(0, 60)
    const key = name.toLocaleLowerCase('pt-BR')
    if (name && !seen.has(key)) { seen.add(key); out.push(name) }
  }
  return out
}
