import { describe, expect, it } from 'vitest'
import { SEGMENTS, normalizeCategories, segmentById } from './segments'

describe('segments', () => {
  it('tem ids únicos e categorias sem repetição', () => {
    expect(new Set(SEGMENTS.map((s) => s.id)).size).toBe(SEGMENTS.length)
    for (const s of SEGMENTS) expect(normalizeCategories(s.categories)).toEqual(s.categories)
  })
  it('encontra segmento por id', () => {
    expect(segmentById('moveis')?.label).toBe('Móveis')
    expect(segmentById('x')).toBeUndefined()
    expect(segmentById(null)).toBeUndefined()
  })
  it('normaliza categorias', () => {
    expect(normalizeCategories([' Sala ', 'sala', '', '  ', 'Quarto  de  casal'])).toEqual(['Sala', 'Quarto de casal'])
    expect(normalizeCategories(['a'.repeat(80)])[0]).toHaveLength(60)
  })
})
