import { describe, expect, it } from 'vitest'
import { parseVoiceAdd, wineFromVoice } from './voice-add'
import type { Wine } from './types'

describe('parseVoiceAdd', () => {
  it('esempio: Barolo con cantina e quantità a parole', () => {
    const d = parseVoiceAdd('Aggiungi Barolo 2019 cantina Fontanafredda due bottiglie', 2026)
    expect(d.name).toBe('Barolo')
    expect(d.producer).toBe('Fontanafredda')
    expect(d.vintage).toBe(2019)
    expect(d.quantity).toBe(2)
    expect(d.type).toBe('rosso')
    expect(d.denomination).toBe('Barolo DOCG')
    expect(d.clarification).toBeNull()
  })

  it('esempio: Ribolla Gialla con produttore senza marcatore', () => {
    const d = parseVoiceAdd('Metti in cantina Ribolla Gialla Villa Folini 2023', 2026)
    expect(d.name).toBe('Ribolla Gialla')
    expect(d.producer).toBe('Villa Folini')
    expect(d.vintage).toBe(2023)
    expect(d.type).toBe('bianco')
    expect(d.quantity).toBe(1)
  })

  it('prezzo, posto, magnum e tipologia esplicita', () => {
    const d = parseVoiceAdd('Aggiungi un magnum di Amarone 2018, pagata 45 euro, posto 12', 2026)
    expect(d.name).toContain('Amarone')
    expect(d.formatMl).toBe(1500)
    expect(d.purchasePriceCents).toBe(4500)
    expect(d.location).toBe('Posto 12')
    expect(d.type).toBe('rosso')
  })

  it('quantità numerica, formato 375 e prezzo con centesimi', () => {
    const d = parseVoiceAdd('Inserisci 3 bottiglie di Moscato d’Asti 2024 da 375 ml costata 8,50 euro', 2026)
    expect(d.quantity).toBe(3)
    expect(d.formatMl).toBe(375)
    expect(d.purchasePriceCents).toBe(850)
    expect(d.type).toBe('dolce')
  })

  it('nome libero con produttore dopo «di»', () => {
    const d = parseVoiceAdd('Aggiungi Message in a Bottle 2022 di Il Palagio', 2026)
    expect(d.producer).toBe('Il Palagio')
    expect(d.vintage).toBe(2022)
    expect(d.name.toLowerCase()).toContain('message')
  })

  it('senza nome chiede chiarimento', () => {
    const d = parseVoiceAdd('Aggiungi due bottiglie', 2026)
    expect(d.name).toBe('')
    expect(d.clarification).toContain('nome del vino')
  })

  it('wineFromVoice non sovrascrive con vuoti', () => {
    const base = { id: 'x', name: '', producer: '', vintage: null, type: 'rosso', quantity: 1, formatMl: 750 } as Wine
    const w = wineFromVoice(base, parseVoiceAdd('Aggiungi Prosecco 2025', 2026))
    expect(w.name).toBe('Prosecco')
    expect(w.type).toBe('spumante')
    expect(w.formatMl).toBe(750)
  })
})
