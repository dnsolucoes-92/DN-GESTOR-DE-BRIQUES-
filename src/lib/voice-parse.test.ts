import { describe, expect, it } from 'vitest'
import { moneyToCents, parseItemPhrase, parsedNotes } from './voice-parse'

describe('moneyToCents', () => {
  it.each([
    ['150', 15000], ['R$ 150', 15000], ['150 reais', 15000], ['150,50', 15050], ['1.500', 150000],
    ['1.500,90', 150090], ['2 mil', 200000], ['1,5 mil', 150000], ['cento e cinquenta', 15000],
    ['trezentos', 30000], ['dois mil e quinhentos', 250000], ['mil', 100000], ['dezesseis', 1600],
  ])('%s → %i', (raw, cents) => expect(moneyToCents(raw)).toBe(cents))
  it('recusa o que não é número', () => {
    expect(moneyToCents('bicicleta')).toBeNull()
    expect(moneyToCents('')).toBeNull()
  })
})

describe('parseItemPhrase', () => {
  it('frase do pedido: compra, gasto, faixa de preço', () => {
    const p = parseItemPhrase('Eu comprei uma bicicleta, paguei 150, gastei 30 com pneu e quero vender a 300, 400')
    expect(p.name).toBe('Bicicleta')
    expect(p.quantity).toBe(1)
    expect(p.unitCostCents).toBe(15000)
    expect(p.costAdditions).toEqual([{ description: 'pneu', cents: 3000 }])
    expect(p.listedPriceCents).toBe(40000)
    expect(p.minPriceCents).toBe(30000)
    expect(p.plannedCosts).toEqual([])
  })

  it('gasto previsto não vira custo', () => {
    const p = parseItemPhrase('comprei um sofá por 200, preciso gastar 80 com a limpeza e vou vender por 500')
    expect(p.name).toBe('Sofá')
    expect(p.unitCostCents).toBe(20000)
    expect(p.costAdditions).toEqual([])
    expect(p.plannedCosts).toEqual([{ description: 'limpeza', cents: 8000 }])
    expect(p.listedPriceCents).toBe(50000)
    expect(p.minPriceCents).toBeNull()
  })

  it('vários gastos e números por extenso', () => {
    const p = parseItemPhrase('comprei uma geladeira Brastemp, paguei trezentos, gastei cinquenta no gás, gastei 20 de frete e quero vender a mil')
    expect(p.name).toBe('Geladeira Brastemp')
    expect(p.unitCostCents).toBe(30000)
    expect(p.costAdditions).toEqual([{ description: 'gás', cents: 5000 }, { description: 'frete', cents: 2000 }])
    expect(p.listedPriceCents).toBe(100000)
  })

  it('quantidade com valor total é dividida; com "cada" não', () => {
    const total = parseItemPhrase('comprei 3 cadeiras por 300')
    expect(total).toMatchObject({ name: 'Cadeiras', quantity: 3, unitCostCents: 10000, costWasTotal: true })
    const each = parseItemPhrase('comprei duas cadeiras por 50 cada')
    expect(each).toMatchObject({ name: 'Cadeiras', quantity: 2, unitCostCents: 5000, costWasTotal: false })
  })

  it('gasto sem descrição vira "Preparação"', () => {
    const p = parseItemPhrase('comprei um celular por 400, gastei 60 e quero vender a 700')
    expect(p.costAdditions).toEqual([{ description: 'Preparação', cents: 6000 }])
    expect(p.listedPriceCents).toBe(70000)
  })

  it('sem verbo de compra usa o primeiro trecho como nome', () => {
    const p = parseItemPhrase('Bicicleta Caloi aro 26, paguei R$ 150,00, vender por 350')
    expect(p.name).toBe('Bicicleta Caloi aro 26')
    expect(p.unitCostCents).toBe(15000)
    expect(p.listedPriceCents).toBe(35000)
  })

  it('preço com "entre X e Y" e valores com milhar', () => {
    const p = parseItemPhrase('comprei uma moto por 4.500 e quero vender entre 6 mil e 7 mil')
    expect(p.name).toBe('Moto')
    expect(p.unitCostCents).toBe(450000)
    expect(p.listedPriceCents).toBe(700000)
    expect(p.minPriceCents).toBe(600000)
  })

  it('frase sem valores mantém só o nome; frase vazia não quebra', () => {
    expect(parseItemPhrase('comprei uma mesa de jantar')).toMatchObject({ name: 'Mesa de jantar', unitCostCents: null, listedPriceCents: null })
    expect(parseItemPhrase('   ')).toMatchObject({ name: null, quantity: 1, unitCostCents: null })
  })

  it('"de 80 reais" após o nome é o custo; "paguei mais" é gasto', () => {
    const p = parseItemPhrase('comprei um tênis de 80 reais, paguei mais 20 no conserto e quero vender a 150')
    expect(p.name).toBe('Tênis')
    expect(p.unitCostCents).toBe(8000)
    expect(p.costAdditions).toEqual([{ description: 'conserto', cents: 2000 }])
    expect(p.listedPriceCents).toBe(15000)
  })

  it('observações reúnem preço mínimo e gastos previstos', () => {
    const p = parseItemPhrase('comprei um sofá por 200, preciso gastar 80 com limpeza e quero vender a 400 ou 500')
    expect(parsedNotes(p, (c) => `R$ ${c / 100}`)).toBe('Preço mínimo: R$ 400\nGasto previsto: R$ 80 (limpeza)')
  })
})

describe('frase da especificação do BOM NEGÓCIO', () => {
  it('"Comprei uma bicicleta por quinhentos reais, gastei cento e cinquenta na manutenção e quero vender por mil."', () => {
    const p = parseItemPhrase('Comprei uma bicicleta por quinhentos reais, gastei cento e cinquenta na manutenção e quero vender por mil.')
    expect(p.name).toBe('Bicicleta')
    expect(p.unitCostCents).toBe(50000)
    expect(p.costAdditions).toEqual([{ description: 'manutenção', cents: 15000 }])
    expect(p.plannedCosts).toEqual([])
    expect(p.listedPriceCents).toBe(100000)
  })
})
