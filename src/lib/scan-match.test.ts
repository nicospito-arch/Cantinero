import { describe, expect, it } from 'vitest'
import { matchPhotoChain, scanPhotoSource, wineFromScan, type ScanLabelResult } from './scan-label'
import { mergeCandidateIntoScan, type WineCandidate } from './wine-candidates'
import { catalogRowToCandidate, type CatalogRow } from './wine-catalog'
import type { Wine } from './types'

const blank: Wine = { id: 'new-1', name: '', producer: '', vintage: null, type: 'rosso', region: '', denomination: '', grapes: '', quantity: 1, formatMl: 750, purchasePriceCents: null, estimatedValueCents: null, drinkFrom: null, drinkTo: null, location: '', pairings: '', notes: '', valueCheckedAt: null, valueSource: '' }

const scan: ScanLabelResult = {
  name: 'Campobrun', producer: null, vintage: null, type: null, region: 'Veneto',
  denomination: 'Valpolicella Ripasso Superiore DOC', grapes: null, alcohol: null,
  formatMl: 750, confidence: 0.8, notes: null,
  uncertainFields: ['producer', 'vintage', 'type', 'grapes', 'alcohol'],
}

const catalogRow: CatalogRow = {
  id: 'cat-1', source: 'openfoodfacts', source_id: 'off-1', barcode: null,
  name: 'Campobrun', producer: 'Cantina di Illasi', vintage: 2020, type: 'rosso',
  region: 'Veneto', denomination: 'Valpolicella Ripasso Superiore DOC',
  grapes: 'Corvina, Rondinella', format_ml: 750, alcohol: 13.5,
  image_url: 'https://example.org/campobrun.jpg', source_url: null,
  aliases: [], quality: 80, confirmations: 2, score: 0.95,
}

describe('match catalogo selezionato: immagine e dati dal DB', () => {
  it('catalogRowToCandidate porta foto, tipo, vitigni e alcol dal DB', () => {
    const c = catalogRowToCandidate(catalogRow)
    expect(c.photoUrl).toBe('https://example.org/campobrun.jpg')
    expect(c.type).toBe('rosso'); expect(c.grapes).toBe('Corvina, Rondinella'); expect(c.alcohol).toBe(13.5)
    expect(c.catalogId).toBe('cat-1')
  })

  it('mergeCandidateIntoScan precompila dal DB e toglie gli incerti coperti', () => {
    const merged = mergeCandidateIntoScan(scan, catalogRowToCandidate(catalogRow))
    expect(merged.producer).toBe('Cantina di Illasi')
    expect(merged.vintage).toBe(2020); expect(merged.type).toBe('rosso')
    expect(merged.grapes).toBe('Corvina, Rondinella'); expect(merged.alcohol).toBe(13.5)
    expect(merged.uncertainFields).toEqual([])
    const wine = wineFromScan(blank, merged)
    expect(wine.name).toBe('Campobrun'); expect(wine.producer).toBe('Cantina di Illasi')
    expect(wine.vintage).toBe(2020); expect(wine.grapes).toContain('Corvina')
  })

  it('ultime modifiche utente vincono sui dati DB precompilati', () => {
    const wine = wineFromScan(blank, mergeCandidateIntoScan(scan, catalogRowToCandidate(catalogRow)))
    const edited: Wine = { ...wine, vintage: 2019, quantity: 6, location: 'Posto 12', purchasePriceCents: 1450 }
    expect(edited.vintage).toBe(2019); expect(edited.quantity).toBe(6)
    expect(edited.location).toBe('Posto 12'); expect(edited.purchasePriceCents).toBe(1450)
    expect(edited.name).toBe('Campobrun')
  })

  it('match senza campi DB: restano i dati etichetta, niente invenzioni', () => {
    const web: WineCandidate = {
      id: 'web-1', name: 'Campobrun', producer: null, vintage: null, denomination: null,
      region: null, formatMl: null, confidence: 0.7, photoUrl: null, thumbnailUrl: null,
      source: 'Web', reason: null, exactLabel: false,
    }
    const merged = mergeCandidateIntoScan(scan, web)
    expect(merged.region).toBe('Veneto'); expect(merged.producer).toBeNull()
    expect(merged.uncertainFields).toContain('producer')
    expect(merged.notes).toBe(scan.notes)
  })
})

describe('foto match: catalogo prima, fallback foto utente', () => {
  it('con foto catalogo usa direttamente quella, qualunque scelta fallback', () => {
    expect(scanPhotoSource('cutout', true, true)).toBe('candidate')
    expect(scanPhotoSource('original', true, true)).toBe('candidate')
    expect(scanPhotoSource('none', true, true)).toBe('candidate')
  })
  it('match senza foto: fallback scontornata/originale dell’utente', () => {
    expect(matchPhotoChain('cutout', true, false)).toEqual(['user-cutout'])
    expect(matchPhotoChain('original', true, false)).toEqual(['user-original'])
    expect(matchPhotoChain('none', true, false)).toEqual(['none'])
  })
  it('download foto catalogo fallito: la catena ripiega sulla foto utente', () => {
    expect(matchPhotoChain('cutout', true, true)).toEqual(['candidate', 'user-cutout'])
    expect(matchPhotoChain('original', true, true)).toEqual(['candidate', 'user-original'])
    expect(matchPhotoChain('cutout', false, true)).toEqual(['candidate'])
    expect(matchPhotoChain('cutout', false, false)).toEqual(['none'])
  })
  it('seconda scansione: nessuna contaminazione tra match successivi', () => {
    const first = mergeCandidateIntoScan(scan, catalogRowToCandidate(catalogRow))
    const secondScan: ScanLabelResult = { ...scan, name: 'Etna Bianco', region: 'Sicilia', denomination: 'Etna DOC', uncertainFields: ['producer'] }
    const second = mergeCandidateIntoScan(secondScan, { ...catalogRowToCandidate(catalogRow), name: 'Etna Bianco', producer: 'Altra Cantina', vintage: 2022, region: 'Sicilia' })
    expect(first.vintage).toBe(2020); expect(second.vintage).toBe(2022)
    expect(second.region).toBe('Sicilia'); expect(first.region).toBe('Veneto')
  })
})
