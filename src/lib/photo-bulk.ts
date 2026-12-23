import type { PhotoCandidate } from './photo-core'
import type { Wine } from './types'

export const BULK_PHOTO_CONFIDENCE = 0.72

const STOP = new Set(['vino','bottiglia','doc','docg','igt','dop','igp','di','del','della','dei','delle','il','lo','la','le','e','the','wine','red','white'])
export const normalizePhotoText = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const tokens = (value: string) => [...new Set(normalizePhotoText(value).split(' ').filter((t) => t.length > 1 && !STOP.has(t)))]
const coverage = (wanted: string[], haystack: Set<string>) => wanted.length ? wanted.filter((t) => haystack.has(t)).length / wanted.length : 0

export function photoQueryForWine(wine: Pick<Wine, 'producer' | 'name' | 'vintage' | 'denomination'>): string {
  return [wine.producer, wine.name, wine.denomination, wine.vintage, 'bottiglia vino'].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
}

export interface ScoredPhotoCandidate { candidate: PhotoCandidate; confidence: number; reason: string }

/** Confidenza prudente: nome e produttore devono comparire nel titolo/fonte foto. */
export function scorePhotoCandidate(wine: Wine, candidate: PhotoCandidate): ScoredPhotoCandidate {
  const hayText = normalizePhotoText(`${candidate.title} ${candidate.source} ${candidate.url}`)
  const hay = new Set(hayText.split(' '))
  const nameTokens = tokens(wine.name)
  const producerTokens = tokens(wine.producer)
  const denominationTokens = tokens(wine.denomination)
  const nameCov = coverage(nameTokens, hay)
  const producerCov = coverage(producerTokens, hay)
  const denominationCov = coverage(denominationTokens, hay)
  const vintageHit = wine.vintage ? hay.has(String(wine.vintage)) : false
  let confidence = nameCov * 0.52 + producerCov * 0.34 + denominationCov * 0.09 + (vintageHit ? 0.05 : 0)
  if (nameTokens.length && hayText.includes(normalizePhotoText(wine.name))) confidence += 0.08
  if (producerTokens.length && hayText.includes(normalizePhotoText(wine.producer))) confidence += 0.05
  // Senza nome o produttore riconoscibili non applicare mai in automatico.
  if (nameCov < 0.6) confidence = Math.min(confidence, 0.55)
  if (producerTokens.length && producerCov < 0.5) confidence = Math.min(confidence, 0.62)
  confidence = Math.max(0, Math.min(0.99, confidence))
  const reason = `nome ${Math.round(nameCov * 100)}% · produttore ${Math.round(producerCov * 100)}%${denominationTokens.length ? ` · denominazione ${Math.round(denominationCov * 100)}%` : ''}`
  return { candidate, confidence, reason }
}

export function bestPhotoCandidate(wine: Wine, candidates: PhotoCandidate[]): ScoredPhotoCandidate | null {
  return candidates.map((c) => scorePhotoCandidate(wine, c)).sort((a, b) => b.confidence - a.confidence)[0] ?? null
}

export const winesMissingPhoto = (wines: Wine[]) => wines.filter((w) => w.quantity > 0 && !w.labelPath && !w.photoUrl)
