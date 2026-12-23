import { describe, expect, it } from 'vitest'
import { expectedAromas, finalAssessment, tastingGuidance } from './ai-guidance'
import { maintenanceReport, suggestedWindow, weeklySummary } from './maintenance'
import type { Wine } from './types'

const wine = (p: Partial<Wine> = {}): Wine => ({
  id: 'w1', name: 'Barolo', producer: 'Produttore', vintage: 2018, type: 'rosso', region: 'Piemonte',
  denomination: 'Barolo DOCG', grapes: 'Nebbiolo', quantity: 2, formatMl: 750,
  purchasePriceCents: null, estimatedValueCents: 5000, drinkFrom: 2024, drinkTo: 2034,
  location: 'Posto 1', pairings: 'Brasato', notes: '', valueCheckedAt: '2026-12-01', valueSource: 'test',
  labelPath: 'x.png', ...p,
})

describe('guida degustazione AI locale', () => {
  it('aromi attesi da vitigno e stato evolutivo', () => {
    expect(expectedAromas(wine())).toContain('Rosa')
    expect(expectedAromas(wine({ type: 'bianco', grapes: 'Carricante', denomination: 'Etna DOC', name: 'Etna Bianco' }))).toContain('Pietra focaia')
  })
  it('suggerimenti contestuali per passo', () => {
    expect(tastingGuidance(wine(), 2).prompt).toMatch(/rosa/i)
    expect(tastingGuidance(wine(), 1).expected).toContain('Rosso granato')
    expect(tastingGuidance(wine(), 3).questions.length).toBeGreaterThan(1)
  })
  it('valutazione finale con voto suggerito motivato', () => {
    const a = finalAssessment(wine(), { balance: 'Armonico', persistence: 'Molto persistente', aromas: ['Rosa', 'Catrame', 'Liquirizia', 'Cuoio'] })
    expect(a.suggestedScore).toBe(5)
    expect(a.expectedVsObserved).toMatch(/confermate/i)
    expect(a.evolution).toBeTruthy()
  })
})

describe('manutenzione proattiva', () => {
  const now = new Date('2026-12-23T12:00:00Z')
  it('rileva oltre finestra, foto, finestra mancante e duplicati', () => {
    const report = maintenanceReport({
      wines: [
        wine({ id: 'a', drinkFrom: 2010, drinkTo: 2020, labelPath: null, location: 'Posto 1' }),
        wine({ id: 'b', drinkFrom: null, drinkTo: null, location: 'Posto 2' }),
        wine({ id: 'c', location: 'Posto 3' }),
      ],
      tastings: [], wishlist: [],
    }, now)
    const ids = report.alerts.map((a) => a.id)
    expect(ids).toContain('oltre:a')
    expect(ids).toContain('foto:a')
    expect(ids).toContain('finestra:b')
    expect(ids.some((i) => i.startsWith('duplicato:'))).toBe(true)
    expect(report.counts.alta).toBeGreaterThan(0)
    expect(report.healthScore).toBeLessThan(100)
  })
  it('finestra suggerita per strutturati più lunga', () => {
    expect(suggestedWindow(wine())).toEqual({ drinkFrom: 2022, drinkTo: 2032 })
    expect(suggestedWindow(wine({ type: 'spumante', vintage: 2024, grapes: '', denomination: '', name: 'Bollicine' }))).toEqual({ drinkFrom: 2024, drinkTo: 2027 })
  })
  it('riepilogo settimanale nuovi alert', () => {
    const report = maintenanceReport({ wines: [wine({ labelPath: null })], tastings: [], wishlist: [] }, now)
    const s = weeklySummary(report, { checkedAt: '2026-12-10T12:00:00Z', alertIds: [] }, now)
    expect(s.due).toBe(true)
    expect(s.newAlerts).toBe(report.alerts.length)
  })
  it('cantina sana punteggio alto', () => {
    const report = maintenanceReport({ wines: [wine()], tastings: [], wishlist: [] }, now)
    expect(report.healthScore).toBeGreaterThanOrEqual(90)
  })
})
