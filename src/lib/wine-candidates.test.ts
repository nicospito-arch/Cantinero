import { describe, expect, it } from 'vitest'
import { candidateQuery, fallbackWineCandidates, mergeCandidateIntoScan, parseWineCandidates } from './wine-candidates'
import type { ScanLabelResult } from './scan-label'

const scan: ScanLabelResult = {
  name: 'Primitivo di Manduria', producer: 'I Crinali', vintage: null, type: 'rosso',
  region: 'Puglia', denomination: 'Primitivo di Manduria DOC', grapes: 'Primitivo',
  alcohol: null, formatMl: 750, confidence: 0.91, notes: null, uncertainFields: ['vintage'],
}
const photos = [
  { url: 'https://example.com/crinali.jpg', thumbnail: 'https://example.com/crinali-t.jpg', source: 'example.com', title: 'I Crinali Primitivo di Manduria DOC 75cl' },
  { url: 'https://example.com/zonin.jpg', thumbnail: 'https://example.com/zonin-t.jpg', source: 'example.com', title: 'Famiglia Zonin Primitivo di Manduria' },
]

describe('wine candidates', () => {
  it('ordina per confidenza e collega la foto scelta', () => {
    const result = parseWineCandidates({ candidates: [
      { name: 'Primitivo di Manduria', producer: 'Famiglia Zonin', denomination: 'Primitivo di Manduria DOC', confidence: 0.62, photoIndex: 1, reason: 'Stessa denominazione.' },
      { name: 'Primitivo di Manduria', producer: 'I Crinali', denomination: 'Primitivo di Manduria DOC', confidence: 0.94, photoIndex: 0, reason: 'Produttore e denominazione coincidono.', exactLabel: true },
    ] }, photos, scan)
    expect(result[0].producer).toBe('I Crinali')
    expect(result[0].photoUrl).toContain('crinali')
    expect(result[1].confidence).toBeLessThan(result[0].confidence)
  })

  it('aggiunge il candidato esatto se l’IA lo omette', () => {
    const result = parseWineCandidates({ candidates: [] }, photos, scan)
    expect(result).toHaveLength(1)
    expect(result[0].exactLabel).toBe(true)
  })

  it('fallback e merge conservano i dati certi', () => {
    expect(candidateQuery(scan)).toBe('I Crinali Primitivo di Manduria Primitivo di Manduria DOC')
    const [candidate] = fallbackWineCandidates(photos, scan)
    const merged = mergeCandidateIntoScan(scan, candidate)
    expect(merged.producer).toBe('I Crinali')
    expect(merged.confidence).toBeGreaterThan(0.9)
  })
})
