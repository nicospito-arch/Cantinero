import { describe, expect, it } from 'vitest'
import { parseScanLabel, scanPhotoPreview, scanPhotoSource, wineFromScan } from './scan-label'
import type { Wine } from './types'

const blank: Wine = { id: 'new-1', name: '', producer: '', vintage: null, type: 'rosso', region: '', denomination: '', grapes: '', quantity: 1, formatMl: 750, purchasePriceCents: null, estimatedValueCents: null, drinkFrom: null, drinkTo: null, location: '', pairings: '', notes: '', valueCheckedAt: null, valueSource: '' }

describe('parseScanLabel', () => {
  it('parses fenced JSON and normalizes values', () => {
    const r = parseScanLabel('```json\n{"name":"Barolo","producer":"Prunotto","vintage":2019,"type":"rosso","region":"Piemonte","denomination":"Barolo DOCG","grapes":"Nebbiolo","alcohol":"14,5%","formatMl":750,"confidence":0.92,"notes":null,"uncertainFields":[]}\n```')
    expect(r.name).toBe('Barolo'); expect(r.alcohol).toBe(14.5); expect(r.confidence).toBe(0.92)
    expect(r.uncertainFields).toEqual([])
  })
  it('nulls illegible/invalid fields and marks them uncertain', () => {
    const r = parseScanLabel({ name: 'null', vintage: 1200, type: 'arancione', alcohol: 99, formatMl: 10, confidence: 40 })
    expect(r.name).toBeNull(); expect(r.vintage).toBeNull(); expect(r.type).toBeNull()
    expect(r.confidence).toBe(0.4); expect(r.uncertainFields).toContain('name')
  })
  it('throws without JSON', () => { expect(() => parseScanLabel('non lo so')).toThrow() })
  it('prefills wine without inventing missing data', () => {
    const w = wineFromScan(blank, parseScanLabel({ name: 'Etna Bianco', vintage: null, type: 'bianco', confidence: 0.8 }))
    expect(w.name).toBe('Etna Bianco'); expect(w.vintage).toBeNull(); expect(w.formatMl).toBe(750)
  })
})

describe('foto scansione: la scelta dell’utente vince sul candidato', () => {
  it('Scontornata: usa lo scontorno della foto scattata, non la foto del candidato', () => {
    expect(scanPhotoSource('cutout', true, true)).toBe('user-cutout')
  })
  it('Originale: usa la foto scattata intera, non la foto del candidato', () => {
    expect(scanPhotoSource('original', true, true)).toBe('user-original')
  })
  it('Nessuna: nessuna foto salvata, anche se il candidato ne ha una', () => {
    expect(scanPhotoSource('none', true, true)).toBe('none')
    expect(scanPhotoSource('none', false, true)).toBe('none')
  })
  it('senza foto dell’utente la foto del candidato resta solo una riserva', () => {
    expect(scanPhotoSource('cutout', false, true)).toBe('candidate')
    expect(scanPhotoSource('original', false, true)).toBe('candidate')
    expect(scanPhotoSource('cutout', false, false)).toBe('none')
  })
  it('anteprima coerente con la foto che verrà salvata', () => {
    expect(scanPhotoPreview('user-cutout', 'originale.jpg', 'scontornata.png')).toBe('scontornata.png')
    expect(scanPhotoPreview('user-original', 'originale.jpg', 'scontornata.png')).toBe('originale.jpg')
    expect(scanPhotoPreview('none', 'originale.jpg', 'scontornata.png')).toBe('')
  })
})
