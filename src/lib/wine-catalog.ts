import type { Wine } from './types'
import type { WineCandidate } from './wine-candidates'

export interface CatalogRow {
  id: string
  source: string
  source_id: string
  barcode: string | null
  name: string
  producer: string
  vintage: number | null
  type: Wine['type']
  region: string
  denomination: string
  grapes: string
  format_ml: number | null
  alcohol: number | null
  image_url: string | null
  source_url: string | null
  aliases: string[] | null
  quality: number | null
  confirmations: number | null
  score?: number | null
}

export function normalizeCatalogText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

export function catalogSearchText(parts: (string | null | undefined)[]): string {
  return normalizeCatalogText(parts.filter(Boolean).join(' '))
}

export function catalogRowToCandidate(row: CatalogRow): WineCandidate {
  const rawScore = typeof row.score === 'number' ? row.score : 0.72
  const confidence = Math.min(0.99, Math.max(0.45, rawScore))
  return {
    id: `catalog-${row.id}`,
    catalogId: row.id,
    name: row.name,
    producer: row.producer || null,
    vintage: row.vintage,
    denomination: row.denomination || null,
    region: row.region || null,
    formatMl: row.format_ml ?? 750,
    type: row.type ?? null,
    grapes: row.grapes || null,
    alcohol: row.alcohol ?? null,
    confidence,
    photoUrl: row.image_url,
    thumbnailUrl: row.image_url,
    source: row.source === 'openfoodfacts' ? 'Catalogo · Open Food Facts' : 'Catalogo Cantinero',
    reason: row.confirmations && row.confirmations > 0
      ? `Già confermato ${row.confirmations} ${row.confirmations === 1 ? 'volta' : 'volte'} in Cantinero.`
      : 'Presente nel catalogo locale Cantinero.',
    exactLabel: confidence >= 0.9,
  }
}

export function wineToCatalogPayload(wine: Wine, candidate?: WineCandidate | null) {
  const sourceId = candidate?.catalogId
    ? `catalog:${candidate.catalogId}`
    : catalogSearchText([wine.producer, wine.name, wine.denomination, wine.vintage ? String(wine.vintage) : ''])
  return {
    source: 'cantinero',
    source_id: sourceId,
    barcode: null,
    name: wine.name,
    producer: wine.producer,
    vintage: wine.vintage,
    type: wine.type,
    region: wine.region,
    denomination: wine.denomination,
    grapes: wine.grapes,
    format_ml: wine.formatMl,
    alcohol: wine.alcohol ?? null,
    image_url: candidate?.photoUrl ?? null,
    source_url: null,
    aliases: [candidate?.name, candidate?.producer].filter(Boolean),
    search_text: catalogSearchText([
      wine.producer, wine.name, wine.denomination, wine.region, wine.grapes,
      wine.vintage ? String(wine.vintage) : '', candidate?.name, candidate?.producer,
    ]),
    quality: 90,
  }
}

export function mergeCatalogAndWebCandidates(
  local: WineCandidate[],
  web: WineCandidate[],
  limit = 6,
): WineCandidate[] {
  const seen = new Set<string>()
  const merged: WineCandidate[] = []
  for (const candidate of [...local, ...web].sort((a, b) => b.confidence - a.confidence)) {
    const key = catalogSearchText([candidate.producer, candidate.name, candidate.denomination])
    if (!key || seen.has(key)) continue
    seen.add(key)
    merged.push(candidate)
    if (merged.length >= limit) break
  }
  return merged
}
