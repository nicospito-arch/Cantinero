import { describe, expect, it } from 'vitest'
import { catalogRowToCandidate, mergeCatalogAndWebCandidates, normalizeCatalogText } from './wine-catalog'
import type { WineCandidate } from './wine-candidates'

const web: WineCandidate = {
  id: 'web-1', name: 'Primitivo di Manduria', producer: 'I Crinali', vintage: null,
  denomination: 'Primitivo di Manduria DOC', region: 'Puglia', formatMl: 750,
  confidence: 0.95, photoUrl: null, thumbnailUrl: null, source: 'web', reason: null, exactLabel: false,
}

describe('wine catalog', () => {
  it('normalizza accenti e punteggiatura', () => {
    expect(normalizeCatalogText('  Primitivo di Manduria DOC! ')).toBe('primitivo di manduria doc')
  })
  it('converte una riga catalogo in candidato', () => {
    const candidate = catalogRowToCandidate({
      id: '1', source: 'openfoodfacts', source_id: '123', barcode: '123', name: 'Primitivo di Manduria',
      producer: 'I Crinali', vintage: null, type: 'rosso', region: 'Puglia',
      denomination: 'Primitivo di Manduria DOC', grapes: 'Primitivo', format_ml: 750,
      alcohol: null, image_url: 'https://example.com/a.jpg', source_url: null,
      aliases: [], quality: 80, confirmations: 2, score: 0.96,
    })
    expect(candidate.catalogId).toBe('1')
    expect(candidate.confidence).toBe(0.96)
    expect(candidate.reason).toContain('confermato 2 volte')
  })
  it('deduplica locale e web dando precedenza alla confidenza', () => {
    const local = { ...web, id: 'catalog-1', catalogId: '1', confidence: 0.97 }
    expect(mergeCatalogAndWebCandidates([local], [web])).toEqual([local])
  })
})
