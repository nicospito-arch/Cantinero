import type { PhotoCandidate } from './photo-core'
import type { ScanLabelResult } from './scan-label'
import type { WineType } from './types'

export interface WineCandidate {
  id: string
  catalogId?: string
  name: string
  producer: string | null
  vintage: number | null
  denomination: string | null
  region: string | null
  formatMl: number | null
  /** Metadati recuperati dal catalogo DB (assenti nei candidati web/etichetta). */
  type?: WineType | null
  grapes?: string | null
  alcohol?: number | null
  confidence: number
  photoUrl: string | null
  thumbnailUrl: string | null
  source: string | null
  reason: string | null
  exactLabel: boolean
}

const text = (v: unknown, max = 180): string | null => {
  if (typeof v !== 'string') return null
  const s = v.trim().replace(/\s+/g, ' ').slice(0, max)
  return s && !/^(null|n\/a|sconosciuto|non leggibile)$/i.test(s) ? s : null
}
const number = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.').replace(/[^0-9.]/g, '')) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}
const confidence = (v: unknown, fallback: number) => {
  const n = number(v)
  if (n == null) return fallback
  return Math.min(0.99, Math.max(0.05, n > 1 ? n / 100 : n))
}
const keyOf = (c: Pick<WineCandidate, 'name' | 'producer' | 'denomination'>) =>
  [c.producer, c.name, c.denomination].filter(Boolean).join('|').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

export function exactCandidate(scan: ScanLabelResult, photo?: PhotoCandidate | null): WineCandidate | null {
  const name = scan.name || scan.denomination
  if (!name) return null
  return {
    id: 'label-exact',
    name,
    producer: scan.producer,
    vintage: scan.vintage,
    denomination: scan.denomination,
    region: scan.region,
    formatMl: scan.formatMl ?? 750,
    confidence: Math.max(0.55, scan.confidence || 0.72),
    photoUrl: photo?.url ?? null,
    thumbnailUrl: photo?.thumbnail ?? null,
    source: photo?.source ?? null,
    reason: 'Corrisponde ai dati letti direttamente sull’etichetta.',
    exactLabel: true,
  }
}

/** Parser difensivo dei candidati proposti dall'IA a partire dai titoli web. */
export function parseWineCandidates(
  input: unknown,
  photos: PhotoCandidate[],
  scan?: ScanLabelResult | null,
): WineCandidate[] {
  let raw: unknown = input
  if (typeof input === 'string') {
    const cleaned = input.replace(/```(?:json)?/gi, '').trim()
    const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}')
    if (start < 0 || end <= start) throw new Error('Candidati IA senza JSON valido')
    raw = JSON.parse(cleaned.slice(start, end + 1))
  }
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { candidates?: unknown }).candidates)
      ? (raw as { candidates: unknown[] }).candidates
      : []
  const out: WineCandidate[] = []
  const seen = new Set<string>()
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const name = text(r.name)
    if (!name) continue
    const photoIndex = number(r.photoIndex ?? r.photo_index)
    const photo = photoIndex != null && Number.isInteger(photoIndex) ? photos[photoIndex] : undefined
    const vintageRaw = number(r.vintage)
    const formatRaw = number(r.formatMl ?? r.format_ml)
    const candidate: WineCandidate = {
      id: `candidate-${out.length + 1}`,
      name,
      producer: text(r.producer),
      vintage: vintageRaw != null && vintageRaw >= 1900 && vintageRaw <= 2100 ? Math.round(vintageRaw) : null,
      denomination: text(r.denomination),
      region: text(r.region),
      formatMl: formatRaw != null && formatRaw >= 100 && formatRaw <= 20000 ? Math.round(formatRaw) : 750,
      confidence: confidence(r.confidence, 0.55),
      photoUrl: photo?.url ?? null,
      thumbnailUrl: photo?.thumbnail ?? null,
      source: photo?.source ?? null,
      reason: text(r.reason, 240),
      exactLabel: r.exactLabel === true || r.exact_label === true,
    }
    const key = keyOf(candidate)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(candidate)
    if (out.length >= 6) break
  }
  if (scan) {
    const exact = exactCandidate(scan, photos[0])
    if (exact && !out.some((c) => c.exactLabel || keyOf(c) === keyOf(exact))) out.push(exact)
  }
  return out.sort((a, b) => b.confidence - a.confidence).slice(0, 6)
}

/** Fallback senza seconda chiamata IA: etichetta esatta + migliori foto web. */
export function fallbackWineCandidates(
  photos: PhotoCandidate[],
  scan?: ScanLabelResult | null,
  query = '',
): WineCandidate[] {
  const out: WineCandidate[] = []
  const exact = scan ? exactCandidate(scan, photos[0]) : null
  if (exact) out.push(exact)
  for (const [index, photo] of photos.entries()) {
    if (out.length >= 6) break
    const title = text(photo.title, 140)
    if (!title) continue
    const candidate: WineCandidate = {
      id: `web-${index + 1}`,
      name: title,
      producer: null,
      vintage: null,
      denomination: scan?.denomination ?? null,
      region: scan?.region ?? null,
      formatMl: scan?.formatMl ?? 750,
      confidence: Math.max(0.35, 0.78 - index * 0.06),
      photoUrl: photo.url,
      thumbnailUrl: photo.thumbnail,
      source: photo.source,
      reason: query ? `Risultato web per “${query}”.` : 'Risultato web simile all’etichetta.',
      exactLabel: false,
    }
    if (!out.some((c) => keyOf(c) === keyOf(candidate))) out.push(candidate)
  }
  return out.sort((a, b) => b.confidence - a.confidence)
}

export function candidateQuery(scan: ScanLabelResult): string {
  return [scan.producer, scan.name, scan.denomination].filter(Boolean).join(' ').trim()
}

export function mergeCandidateIntoScan(scan: ScanLabelResult, candidate: WineCandidate): ScanLabelResult {
  return {
    ...scan,
    name: candidate.name || scan.name,
    producer: candidate.producer ?? scan.producer,
    vintage: candidate.vintage ?? scan.vintage,
    denomination: candidate.denomination ?? scan.denomination,
    region: candidate.region ?? scan.region,
    type: candidate.type ?? scan.type,
    grapes: candidate.grapes ?? scan.grapes,
    alcohol: candidate.alcohol ?? scan.alcohol,
    formatMl: candidate.formatMl ?? scan.formatMl,
    confidence: candidate.confidence,
    notes: candidate.reason ?? scan.notes,
    uncertainFields: scan.uncertainFields.filter((field) => {
      if (field === 'name') return !candidate.name
      if (field === 'producer') return !candidate.producer
      if (field === 'vintage') return !candidate.vintage
      if (field === 'denomination') return !candidate.denomination
      if (field === 'region') return !candidate.region
      if (field === 'type') return !candidate.type
      if (field === 'grapes') return !candidate.grapes
      if (field === 'alcohol') return candidate.alcohol == null
      if (field === 'formatMl') return !candidate.formatMl
      return true
    }),
  }
}

export const CANDIDATES_PROMPT = `Sei il motore di corrispondenza di una cantina privata, come la ricerca candidati di Oeni.
Ricevi i dati letti da un'etichetta oppure una query testuale, più titoli di risultati web con foto bottiglia.
Restituisci SOLO JSON valido, senza markdown:
{"candidates":[{"name":string,"producer":string|null,"vintage":number|null,"denomination":string|null,"region":string|null,"formatMl":number|null,"confidence":number,"photoIndex":number|null,"reason":string,"exactLabel":boolean}]}
Regole:
- Massimo 6 candidati, ordinati per confidenza decrescente.
- confidence tra 0 e 1: misura la corrispondenza con etichetta/query, non la popolarità.
- Usa solo informazioni presenti nei dati etichetta/query o nei titoli web; non inventare produttori, annate o denominazioni.
- Raggruppa titoli duplicati dello stesso vino e scegli photoIndex del titolo/foto più pertinente.
- Se i dati etichetta identificano un vino preciso, includilo come exactLabel=true anche se nessun titolo lo conferma, con photoIndex null o della foto più simile.
- Escludi accessori, casse miste, enoteche generiche e vini chiaramente diversi.
- reason breve in italiano, basata su elementi confrontabili: produttore, nome, denominazione, regione o formato.`
