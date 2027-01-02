import type { Wine, WineType } from './types'

export interface ScanLabelResult {
  name: string | null
  producer: string | null
  vintage: number | null
  type: WineType | null
  region: string | null
  denomination: string | null
  grapes: string | null
  alcohol: number | null
  formatMl: number | null
  confidence: number
  notes: string | null
  uncertainFields: string[]
}

const TYPES: WineType[] = ['rosso', 'bianco', 'rosato', 'spumante', 'dolce', 'altro']
const FIELDS = ['name', 'producer', 'vintage', 'type', 'region', 'denomination', 'grapes', 'alcohol', 'formatMl'] as const

const str = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const s = v.trim().slice(0, 200)
  return s && !/^(null|n\/a|non leggibile|sconosciuto)$/i.test(s) ? s : null
}
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.').replace(/[^0-9.]/g, '')) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/** Estrae e valida il JSON restituito dal modello vision. Non inventa: campi dubbi -> null. */
export function parseScanLabel(input: unknown): ScanLabelResult {
  let raw: Record<string, unknown> = {}
  if (typeof input === 'string') {
    const cleaned = input.replace(/```(?:json)?/gi, '').trim()
    const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}')
    if (start < 0 || end <= start) throw new Error('Risposta IA senza JSON valido')
    raw = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>
  } else if (input && typeof input === 'object') raw = input as Record<string, unknown>
  else throw new Error('Risposta IA non valida')

  const vintageRaw = num(raw.vintage)
  const alcoholRaw = num(raw.alcohol)
  const formatRaw = num(raw.formatMl ?? raw.format_ml)
  const typeRaw = str(raw.type)?.toLowerCase() as WineType | undefined
  const confRaw = num(raw.confidence)
  const confidence = confRaw == null ? 0 : Math.min(1, Math.max(0, confRaw > 1 ? confRaw / 100 : confRaw))

  const result: ScanLabelResult = {
    name: str(raw.name),
    producer: str(raw.producer),
    vintage: vintageRaw != null && vintageRaw >= 1900 && vintageRaw <= 2100 ? Math.round(vintageRaw) : null,
    type: typeRaw && TYPES.includes(typeRaw) ? typeRaw : null,
    region: str(raw.region),
    denomination: str(raw.denomination),
    grapes: str(raw.grapes),
    alcohol: alcoholRaw != null && alcoholRaw > 0 && alcoholRaw <= 30 ? Math.round(alcoholRaw * 10) / 10 : null,
    formatMl: formatRaw != null && formatRaw >= 100 && formatRaw <= 20000 ? Math.round(formatRaw) : null,
    confidence,
    notes: str(raw.notes),
    uncertainFields: [],
  }
  const declared = Array.isArray(raw.uncertainFields) ? raw.uncertainFields.filter((x): x is string => typeof x === 'string') : []
  result.uncertainFields = [...new Set([
    ...declared.filter((f) => (FIELDS as readonly string[]).includes(f)),
    ...FIELDS.filter((f) => result[f] == null),
    ...(confidence < 0.75 ? FIELDS.filter((f) => result[f] != null) : []),
  ])]
  return result
}

/** Scelta foto fatta dall'utente in scansione: scontorno della sua foto, originale o nessuna. */
export type ScanPhotoMode = 'cutout' | 'original' | 'none'
/** Da dove viene la foto che verrà salvata sulla scheda. */
export type ScanPhotoSource = 'user-cutout' | 'user-original' | 'candidate' | 'none'

/**
 * Match selezionato dall'utente: si usano direttamente immagine e dati
 * recuperati dal catalogo/DB. La foto dell'utente (scontornata/originale)
 * è il fallback quando il match non ha foto o il download fallisce;
 * "Nessuna" resta rispettata solo per l'aggiunta manuale.
 */
export function matchPhotoChain(mode: ScanPhotoMode, hasUserPhoto: boolean, hasCandidatePhoto: boolean): ScanPhotoSource[] {
  const chain: ScanPhotoSource[] = []
  if (hasCandidatePhoto) chain.push('candidate')
  if (hasUserPhoto && mode !== 'none') chain.push(mode === 'cutout' ? 'user-cutout' : 'user-original')
  if (!chain.length) chain.push('none')
  return chain
}

export function scanPhotoSource(mode: ScanPhotoMode, hasUserPhoto: boolean, hasCandidatePhoto: boolean): ScanPhotoSource {
  return matchPhotoChain(mode, hasUserPhoto, hasCandidatePhoto)[0]
}

/** Anteprima della foto dell'utente coerente con quella che verrà salvata ('' se nessuna). */
export function scanPhotoPreview(source: ScanPhotoSource, originalPreview: string, cutoutPreview: string): string {
  if (source === 'user-cutout') return cutoutPreview || originalPreview
  if (source === 'user-original') return originalPreview
  return ''
}

export function wineFromScan(blank: Wine, scan: ScanLabelResult): Wine {
  return {
    ...blank,
    name: scan.name ?? '',
    producer: scan.producer ?? '',
    vintage: scan.vintage,
    type: scan.type ?? blank.type,
    region: scan.region ?? '',
    denomination: scan.denomination ?? '',
    grapes: scan.grapes ?? '',
    alcohol: scan.alcohol,
    formatMl: scan.formatMl ?? blank.formatMl,
    notes: scan.notes ? `Da scansione etichetta: ${scan.notes}` : blank.notes,
  }
}

export const SCAN_PROMPT = `Sei un esperto lettore di etichette di vino. Analizza la foto ed estrai SOLO ciò che è leggibile o deducibile con certezza dall'etichetta.
Rispondi con un unico oggetto JSON, senza markdown e senza testo extra, con queste chiavi esatte:
{"name":string|null,"producer":string|null,"vintage":number|null,"type":"rosso"|"bianco"|"rosato"|"spumante"|"dolce"|"altro"|null,"region":string|null,"denomination":string|null,"grapes":string|null,"alcohol":number|null,"formatMl":number|null,"confidence":number,"notes":string|null,"uncertainFields":string[]}
Regole rigorose: null se illeggibile o incerto, non inventare mai nome, produttore, annata o denominazione. confidence tra 0 e 1. uncertainFields elenca i campi dubbi tra name,producer,vintage,type,region,denomination,grapes,alcohol,formatMl. notes breve in italiano solo per ambiguità rilevanti, altrimenti null.`
