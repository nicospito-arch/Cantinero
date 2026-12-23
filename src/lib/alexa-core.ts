import { pairingsFor } from './cellar'
import { MATURITY_META, maturityState, openNowOrder } from './sommelier'
import type { Wine } from './types'

/** Logica pura skill Alexa Cantinero: testabile senza rete. */

export const normalizeName = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, ' ').replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(il|lo|la|i|gli|le|un|una|di|del|della|dei|delle|vino|bottiglia)\b/g, ' ')
    .replace(/\s+/g, ' ').trim()

const tokens = (s: string) => normalizeName(s).split(' ').filter((t) => t.length > 2)

export function wineLabel(w: Pick<Wine, 'name' | 'producer' | 'vintage'>): string {
  return `${w.name}${w.producer ? ` di ${w.producer}` : ''}${w.vintage ? ` ${w.vintage}` : ''}`
}

/** Match fuzzy: punteggio su token nome/produttore/denominazione/vitigni. */
export function matchWine(query: string, wines: Wine[]): { wine: Wine; score: number } | null {
  const q = normalizeName(query)
  const qt = tokens(query)
  if (!q || !qt.length) return null
  let best: { wine: Wine; score: number } | null = null
  for (const w of wines.filter((x) => x.quantity > 0)) {
    const hay = normalizeName(`${w.name} ${w.producer} ${w.denomination} ${w.grapes} ${w.vintage ?? ''}`)
    let score = 0
    if (hay.includes(q)) score += 10
    for (const t of qt) if (hay.split(' ').some((h) => h === t || h.startsWith(t) || t.startsWith(h))) score += 3
    if (qt.every((t) => hay.includes(t))) score += 5
    if (score > 0 && (!best || score > best.score)) best = { wine: w, score }
  }
  return best && best.score >= 3 ? best : null
}

export function suggestBottle(wines: Wine[], dish?: string, year = new Date().getFullYear()): { wine: Wine; why: string } | null {
  const available = wines.filter((w) => w.quantity > 0)
  if (!available.length) return null
  if (dish?.trim()) {
    const paired = pairingsFor(dish, available)
    if (paired.length) return { wine: paired[0].wine, why: paired[0].why }
  }
  const ordered = openNowOrder([...available], year)
  const w = ordered[0]
  const st = maturityState(w, year)
  return { wine: w, why: `${MATURITY_META[st].label.toLowerCase()}: ${MATURITY_META[st].advice}` }
}

export function readyBottles(wines: Wine[], year = new Date().getFullYear(), limit = 5): Wine[] {
  return openNowOrder(wines.filter((w) => w.quantity > 0), year)
    .filter((w) => ['oltre', 'declino', 'matura', 'apogeo', 'pronta'].includes(maturityState(w, year)))
    .slice(0, limit)
}

/** Decremento per «aperta»: quantità-1, elimina riga a zero. */
export function afterOpened(w: Wine): { quantity: number; deleteRow: boolean } {
  const quantity = Math.max(0, w.quantity - 1)
  return { quantity, deleteRow: quantity === 0 }
}

export function parseVintage(raw?: string): number | null {
  const m = raw?.match(/\b(19|20)\d{2}\b/)
  return m ? Number(m[0]) : null
}
