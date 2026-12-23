import { describe, expect, it } from 'vitest'
import { bestPhotoCandidate, photoQueryForWine, scorePhotoCandidate, winesMissingPhoto, BULK_PHOTO_CONFIDENCE } from './photo-bulk'
import type { Wine } from './types'

const wine = { id:'1', name:'I Crinali', producer:'Torrevento', vintage:2021, type:'rosso', region:'Puglia', denomination:'Primitivo di Manduria DOC', grapes:'', quantity:1, formatMl:750, purchasePriceCents:null, estimatedValueCents:null, drinkFrom:null, drinkTo:null, location:'', pairings:'', notes:'', valueCheckedAt:null, valueSource:'' } as Wine
const cand = (title:string) => ({ url:'https://images.example.com/x.jpg', thumbnail:'', source:'images.example.com', title })

describe('photo bulk', () => {
  it('query sempre dalla bottiglia attuale', () => {
    expect(photoQueryForWine(wine)).toContain('Torrevento I Crinali')
    expect(photoQueryForWine({ ...wine, name:'Campobrun', producer:'Cantina di Illasi' })).toContain('Cantina di Illasi Campobrun')
  })
  it('confidenza alta solo con nome e produttore', () => {
    expect(scorePhotoCandidate(wine, cand('Torrevento I Crinali Primitivo di Manduria 2021 bottiglia')).confidence).toBeGreaterThanOrEqual(BULK_PHOTO_CONFIDENCE)
    expect(scorePhotoCandidate(wine, cand('Primitivo di Manduria bottiglia vino')).confidence).toBeLessThan(BULK_PHOTO_CONFIDENCE)
    expect(scorePhotoCandidate(wine, cand('Altro produttore I Crinali')).confidence).toBeLessThan(BULK_PHOTO_CONFIDENCE)
  })
  it('sceglie migliore e salta foto esistenti', () => {
    expect(bestPhotoCandidate(wine, [cand('vino rosso'), cand('Torrevento I Crinali')])?.candidate.title).toContain('Torrevento')
    expect(winesMissingPhoto([wine, { ...wine, id:'2', photoUrl:'x' }, { ...wine, id:'3', quantity:0 }]).map(w=>w.id)).toEqual(['1'])
  })
})
