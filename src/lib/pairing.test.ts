import { describe, expect, it } from 'vitest'
import { analyzeDishText, buildPairing, parsePairingAI, rankCellarForDish } from './pairing'
import type { Wine } from './types'

const wine = (patch: Partial<Wine>): Wine => ({
  id: Math.random().toString(36).slice(2), name: 'Vino', producer: '', vintage: 2020,
  type: 'rosso', region: '', denomination: '', grapes: '', quantity: 1, formatMl: 750,
  purchasePriceCents: null, estimatedValueCents: null, drinkFrom: 2024, drinkTo: 2030,
  location: '', pairings: '', notes: '', valueCheckedAt: null, valueSource: '', ...patch,
})

describe('analyzeDishText', () => {
  it('classifica carne rossa e sushi', () => {
    const meat = analyzeDishText('Tagliata di manzo al rosmarino')
    expect(meat.protein).toBe('carne rossa')
    expect(meat.idealTypes).toEqual(['rosso'])
    expect(meat.intensity).toBe(5)
    const sushi = analyzeDishText('Sushi e sashimi')
    expect(sushi.idealTypes[0]).toBe('spumante')
  })
  it('menù multiplo: piatti estratti, principale per primo', () => {
    const a = analyzeDishText('Bruschetta al pomodoro, tagliata di manzo, tiramisù')
    expect(a.dishes).toHaveLength(3)
    expect(a.dish).toContain('Bruschetta')
  })
})

describe('rankCellarForDish', () => {
  const cellar = [
    wine({ name: 'Barolo', denomination: 'Barolo DOCG', grapes: 'Nebbiolo', drinkFrom: 2026, drinkTo: 2036, vintage: 2018 }),
    wine({ name: 'Ribolla', type: 'bianco', grapes: 'Ribolla Gialla', drinkFrom: 2024, drinkTo: 2027 }),
    wine({ name: 'Esaurito', denomination: 'Barolo DOCG', grapes: 'Nebbiolo', quantity: 0 }),
    wine({ name: 'Chianti giovane', denomination: 'Chianti Classico DOCG', grapes: 'Sangiovese', vintage: 2025, drinkFrom: 2030, drinkTo: 2038 }),
  ]
  it('solo quantità > 0, rosso strutturato in testa per la tagliata', () => {
    const picks = rankCellarForDish(analyzeDishText('tagliata di manzo'), cellar, 2026)
    expect(picks[0].wine.name).toBe('Barolo')
    expect(picks.some((p) => p.wine.name === 'Esaurito')).toBe(false)
    expect(picks.length).toBeLessThanOrEqual(3)
  })
  it('premia apogeo/declino e penalizza il giovane', () => {
    const picks = rankCellarForDish(analyzeDishText('tagliata di manzo'), cellar, 2026)
    const giovane = picks.find((p) => p.wine.name === 'Chianti giovane')
    expect(giovane?.why).toContain('giovane')
    expect(picks[0].score).toBeGreaterThan(giovane?.score ?? 0)
  })
  it('cantina vuota: nessun pick, ma consiglio assoluto presente', () => {
    const r = buildPairing(analyzeDishText('sushi'), [])
    expect(r.cellar).toHaveLength(0)
    expect(r.ideal.denomination).toContain('Franciacorta')
    expect(r.idealInCellar).toBe(false)
  })
  it('segnala coincidenza consiglio assoluto / cantina', () => {
    const r = buildPairing(analyzeDishText('tagliata di manzo'), cellar)
    expect(r.ideal.denomination).toContain('Barolo')
    expect(r.idealInCellar).toBe(true)
  })
})

describe('parsePairingAI', () => {
  it('valida JSON menù con ideal', () => {
    const { analysis, ideal } = parsePairingAI(JSON.stringify({
      dish: 'Bistecca alla fiorentina', dishes: ['Crostini', 'Bistecca alla fiorentina', 'Tiramisù'],
      ingredients: ['manzo', 'rosmarino'], cooking: 'brace', intensity: 5, fat: 4,
      acidity: 1, spice: 1, sweetness: 0, protein: 'carne rossa',
      idealTypes: ['rosso'], idealKeywords: ['nebbiolo', 'sangiovese'], confidence: 0.92,
      ideal: { denomination: 'Brunello di Montalcino DOCG', style: 'Strutturato', producerType: 'Fattoria storica', vintageIdeal: '2016', priceBand: '55–85 €', why: 'Tannino contro il grasso.' },
    }))
    expect(analysis.source).toBe('ai')
    expect(analysis.dishes).toHaveLength(3)
    expect(ideal.denomination).toContain('Brunello')
  })
  it('rifiuta foto illeggibile e JSON rotto', () => {
    expect(() => parsePairingAI('{"dish":"","confidence":0}')).toThrow(/leggere il piatto/)
    expect(() => parsePairingAI('niente json')).toThrow(/JSON/)
  })
  it('normalizza valori fuori scala e tipi ignoti', () => {
    const { analysis } = parsePairingAI('{"dish":"Curry thai","intensity":99,"fat":-3,"idealTypes":["viola","bianco"]}')
    expect(analysis.intensity).toBe(5)
    expect(analysis.fat).toBe(0)
    expect(analysis.idealTypes).toEqual(['bianco'])
  })
})
