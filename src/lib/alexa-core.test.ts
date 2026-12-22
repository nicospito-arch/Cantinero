import { describe, expect, it } from 'vitest'
import { afterOpened, matchWine, normalizeName, parseVintage, readyBottles, suggestBottle } from './alexa-core'
import type { Wine } from './types'

const wine = (p: Partial<Wine>): Wine => ({
  id: '1', name: 'Ribolla Gialla', producer: 'Villa Folini', vintage: 2023, type: 'bianco',
  region: '', denomination: '', grapes: 'Ribolla Gialla', quantity: 2, formatMl: 750,
  purchasePriceCents: null, estimatedValueCents: null, drinkFrom: 2024, drinkTo: 2027,
  location: '', pairings: '', notes: '', valueCheckedAt: null, valueSource: '', ...p,
})

describe('alexa-core', () => {
  it('normalizza accenti e articoli', () => {
    expect(normalizeName("L'Aglianico del Vulture")).toContain('aglianico')
  })
  it('match fuzzy per nome parziale', () => {
    const wines = [wine({}), wine({ id: '2', name: 'Moscato d’Asti', producer: 'Fontanafredda', type: 'dolce' })]
    expect(matchWine('ribolla', wines)?.wine.id).toBe('1')
    expect(matchWine('moscato', wines)?.wine.id).toBe('2')
    expect(matchWine('barolo', wines)).toBeNull()
  })
  it('consiglia urgenza declino e abbinamento tagliata', () => {
    const wines = [
      wine({ id: 'a', name: 'Giovane', type: 'rosso', drinkFrom: 2030, drinkTo: 2040 }),
      wine({ id: 'b', name: 'Vecchio', type: 'rosso', grapes: 'Sangiovese', drinkFrom: 2020, drinkTo: 2026 }),
    ]
    expect(suggestBottle(wines, undefined, 2026)?.wine.id).toBe('b')
    expect(suggestBottle(wines, 'tagliata', 2026)?.wine.id).toBe('b')
  })
  it('pronte esclude giovani', () => {
    expect(readyBottles([wine({ drinkFrom: 2030, drinkTo: 2040 })], 2026)).toHaveLength(0)
  })
  it('aperta decrementa ed elimina a zero', () => {
    expect(afterOpened(wine({ quantity: 2 }))).toEqual({ quantity: 1, deleteRow: false })
    expect(afterOpened(wine({ quantity: 1 }))).toEqual({ quantity: 0, deleteRow: true })
  })
  it('annata da slot', () => {
    expect(parseVintage('2019')).toBe(2019)
    expect(parseVintage('')).toBeNull()
  })
})
