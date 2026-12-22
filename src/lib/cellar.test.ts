import { describe, expect, it } from 'vitest'
import { maturity, pairingsFor, stats } from './cellar'
import { SEED_WINES } from './seed'

describe('seed verificato', () => {
  it('24 referenze, 31 bottiglie', () => {
    const s = stats(SEED_WINES)
    expect(s.references).toBe(24)
    expect(s.bottles).toBe(31)
  })
  it('valore solo sulle bottiglie valutate, prezzi mancanti esclusi', () => {
    const s = stats(SEED_WINES)
    expect(s.valuedBottles).toBe(29)
    expect(s.totalValueCents).toBe(45150)
    expect(s.investedBottles).toBe(4)
  })
  it('finestre impossibili assenti', () => {
    for (const w of SEED_WINES) {
      if (w.vintage && w.drinkFrom) expect(w.drinkFrom).toBeGreaterThanOrEqual(w.vintage)
      if (w.drinkFrom && w.drinkTo) expect(w.drinkTo).toBeGreaterThanOrEqual(w.drinkFrom)
    }
  })
})

describe('maturità e abbinamenti', () => {
  it('Albana 2008 oltre finestra nel 2026', () => {
    const albana = SEED_WINES.find((w) => w.name.includes('Albana'))!
    expect(maturity(albana, 2026)).toBe('oltre')
  })
  it('tagliata di manzo propone rossi strutturati in cantina', () => {
    const res = pairingsFor('tagliata di manzo', SEED_WINES)
    expect(res.length).toBeGreaterThan(0)
    expect(res[0].wine.type).toBe('rosso')
  })
})

import { maturityState, openNowOrder, servingAdvice, sommelierSummary, tasteProfile } from './sommelier'
import type { Tasting } from './types'

describe('stato evolutivo AIS', () => {
  const mk = (patch: Partial<typeof SEED_WINES[number]>) => ({ ...SEED_WINES[0], ...patch })
  it('classifica giovane, affinamento, pronta, apogeo, matura, declino, oltre', () => {
    expect(maturityState(mk({ vintage: 2025, drinkFrom: 2029, drinkTo: 2036 }), 2026)).toBe('giovane')
    expect(maturityState(mk({ vintage: 2022, drinkFrom: 2027, drinkTo: 2034 }), 2026)).toBe('affinamento')
    expect(maturityState(mk({ vintage: 2020, drinkFrom: 2025, drinkTo: 2035, peakFrom: 2028, peakTo: 2032 }), 2026)).toBe('pronta')
    expect(maturityState(mk({ vintage: 2018, drinkFrom: 2023, drinkTo: 2033 }), 2027)).toBe('apogeo')
    expect(maturityState(mk({ vintage: 2016, drinkFrom: 2021, drinkTo: 2030, peakFrom: 2023, peakTo: 2026 }), 2028)).toBe('matura')
    expect(maturityState(mk({ vintage: 2021, drinkFrom: 2023, drinkTo: 2027 }), 2026)).toBe('declino')
    expect(maturityState(mk({ vintage: 2008, drinkFrom: 2012, drinkTo: 2020 }), 2026)).toBe('oltre')
    expect(maturityState(mk({ drinkFrom: null, drinkTo: null }), 2026)).toBe('ignota')
  })
  it('Da aprire ora ordina per urgenza: oltre finestra prima delle giovani', () => {
    const ordered = openNowOrder(SEED_WINES, 2026)
    expect(maturityState(ordered[0], 2026)).toBe('oltre')
    const urgencies = ordered.map((w) => maturityState(w, 2026))
    expect(urgencies.indexOf('giovane') === -1 || urgencies.indexOf('oltre') < urgencies.indexOf('giovane')).toBe(true)
  })
  it('servizio: rosso strutturato in apogeo decanta, oltre finestra no', () => {
    const apogeo = mk({ name: 'Barolo', grapes: 'Nebbiolo', vintage: 2018, drinkFrom: 2023, drinkTo: 2033 })
    expect(servingAdvice(apogeo).decant).toMatch(/min/)
    const oltre = mk({ vintage: 2008, drinkFrom: 2012, drinkTo: 2020 })
    expect(servingAdvice(oltre).decant).toMatch(/Non decantare/)
  })
})

describe('sommelier locale e profilo gusto', () => {
  it('scheda narrativa usa terminologia AIS e dati inseriti', () => {
    const w = SEED_WINES[0]
    const s = sommelierSummary({ wineName: 'Dautore 2016', visual: 'Rosso granato, limpido', nose: 'Intenso, complesso', aromas: ['Cuoio', 'Frutta nera'], palate: 'Strutturato, tannini setosi', persistence: 'Persistente', balance: 'Armonico', score: 5, rebuy: 'si' }, w)
    expect(s).toContain('Dautore 2016')
    expect(s).toContain('cuoio')
    expect(s).toContain('5/5')
  })
  it('profilo gusto aggrega aromi, tipi e riacquisto', () => {
    const t: Tasting = { id: 't1', wineId: SEED_WINES[0].id, wineName: 'Dautore', date: '2026-12-22', score: 5, visual: '', nose: '', palate: '', notes: '', aromas: ['Cuoio', 'Speziato'], rebuy: 'si' }
    const p = tasteProfile([t], SEED_WINES)
    expect(p.total).toBe(1)
    expect(p.avgScore).toBe(5)
    expect(p.topAromas[0].count).toBe(1)
    expect(p.rebuyRate).toBe(1)
  })
})
