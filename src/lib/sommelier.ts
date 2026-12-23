import type { Tasting, Wine } from './types'

/**
 * Stato evolutivo AIS: la curva di maturazione di una bottiglia.
 * Giovane → In affinamento → Pronta → In apogeo → Matura → In declino → Oltre finestra.
 * L'apogeo è il tratto centrale-alto della finestra; se peakFrom/peakTo sono
 * impostati sulla bottiglia vincono loro, altrimenti si ricava dalla finestra.
 */
export type MaturityState =
  | 'giovane' | 'affinamento' | 'pronta' | 'apogeo' | 'matura' | 'declino' | 'oltre' | 'ignota'

export interface MaturityMeta {
  label: string
  icon: string
  color: string
  ais: string
  advice: string
  urgency: number // 0 = aspetta, 100 = apri adesso
}

export const MATURITY_META: Record<MaturityState, MaturityMeta> = {
  giovane: { label: 'Giovane', icon: '🌱', color: '#7d9b6a', ais: 'Stato evolutivo: giovane, in evoluzione', advice: 'Non aprirla: tannini e aromi devono ancora fondersi.', urgency: 5 },
  affinamento: { label: 'In affinamento', icon: '🛢️', color: '#9aa15c', ais: 'In affinamento in bottiglia, prontezza in crescita', advice: 'Sta guadagnando complessità: pazienza ripagata.', urgency: 20 },
  pronta: { label: 'Pronta', icon: '✅', color: '#5f8a52', ais: 'Pronta, in piena prontezza di beva', advice: 'Finestra aperta: aprila quando vuoi, senza fretta.', urgency: 55 },
  apogeo: { label: 'In apogeo', icon: '⭐', color: '#a8844c', ais: 'In apogeo: equilibrio e complessità massimi', advice: 'È il suo momento migliore: occasione giusta, stappala.', urgency: 80 },
  matura: { label: 'Matura', icon: '🍂', color: '#b07a45', ais: 'Matura, evoluzione avanzata', advice: 'Terziari in evidenza: godila nei prossimi mesi.', urgency: 85 },
  declino: { label: 'In declino', icon: '📉', color: '#b35f3f', ais: 'In declino: longevità in esaurimento', advice: 'Ultimo tratto di finestra: aprila presto, decanta poco.', urgency: 95 },
  oltre: { label: 'Oltre finestra', icon: '⚠️', color: '#a84a44', ais: 'Oltre la finestra di beva stimata', advice: 'Apri e verifica: può sorprendere o essere ossidata.', urgency: 100 },
  ignota: { label: 'Da definire', icon: '❔', color: '#9a9186', ais: 'Stato evolutivo non stimabile: manca la finestra', advice: 'Imposta finestra di consumo per il semaforo di maturità.', urgency: 40 },
}

export function peakWindow(w: Wine): { from: number; to: number } | null {
  if (w.peakFrom != null && w.peakTo != null) return { from: w.peakFrom, to: w.peakTo }
  if (w.drinkFrom == null || w.drinkTo == null) return null
  const span = Math.max(1, w.drinkTo - w.drinkFrom)
  return { from: Math.round(w.drinkFrom + span * 0.35), to: Math.round(w.drinkFrom + span * 0.7) }
}

export function maturityState(w: Wine, year = new Date().getFullYear()): MaturityState {
  if (w.drinkFrom == null || w.drinkTo == null) return 'ignota'
  if (year > w.drinkTo) return 'oltre'
  const peak = peakWindow(w)!
  if (year >= w.drinkFrom && w.drinkTo - year <= 1) return 'declino'
  if (year >= peak.from && year <= peak.to) return 'apogeo'
  if (year < w.drinkFrom) {
    const wait = w.drinkFrom - year
    const age = w.vintage ? year - w.vintage : 99
    return wait >= 3 && age <= 2 ? 'giovane' : 'affinamento'
  }
  const left = w.drinkTo - year
  if (left <= 1) return 'declino'
  if (year > peak.to) return 'matura'
  return 'pronta'
}

/** Posizione 0-100 sulla curva di maturazione (vintage → drinkTo+2). */
export function maturityPosition(w: Wine, year = new Date().getFullYear()): number | null {
  if (w.drinkFrom == null || w.drinkTo == null) return null
  const start = w.vintage ?? w.drinkFrom - 2
  const end = w.drinkTo + 2
  return Math.min(100, Math.max(0, ((year - start) / Math.max(1, end - start)) * 100))
}

/** Punti della curva di maturazione per il grafico SVG (x 0-100, y 0-100). */
export function maturityCurve(w: Wine): { x: number; y: number }[] {
  if (w.drinkFrom == null || w.drinkTo == null) return []
  const start = w.vintage ?? w.drinkFrom - 2
  const end = w.drinkTo + 2
  const peak = peakWindow(w)!
  const pts: { x: number; y: number }[] = []
  for (let yr = start; yr <= end; yr += Math.max(0.25, (end - start) / 40)) {
    const x = ((yr - start) / (end - start)) * 100
    let y: number
    if (yr < w.drinkFrom) y = 15 + 55 * ((yr - start) / Math.max(1, w.drinkFrom - start))
    else if (yr < peak.from) y = 70 + 28 * ((yr - w.drinkFrom) / Math.max(1, peak.from - w.drinkFrom))
    else if (yr <= peak.to) y = 98
    else if (yr <= w.drinkTo) y = 98 - 38 * ((yr - peak.to) / Math.max(1, w.drinkTo - peak.to))
    else y = Math.max(8, 60 - 26 * (yr - w.drinkTo))
    pts.push({ x, y })
  }
  return pts
}

export function openNowOrder(wines: Wine[], year = new Date().getFullYear()): Wine[] {
  return wines
    .filter((w) => w.quantity > 0)
    .sort((a, b) => MATURITY_META[maturityState(b, year)].urgency - MATURITY_META[maturityState(a, year)].urgency
      || (a.drinkTo ?? 9999) - (b.drinkTo ?? 9999))
}

export interface ServingAdvice { temp: string; decant: string; glass: string; openBefore: string }

export function servingAdvice(w: Wine): ServingAdvice {
  const state = maturityState(w)
  const structured = /barolo|nebbiolo|aglianico|sagrantino|cabernet|bolgheri|montepulciano/i.test(`${w.grapes} ${w.denomination} ${w.name}`)
  if (w.type === 'spumante') return { temp: w.servingTempC || '6–8 °C', decant: 'Nessuna', glass: w.glass || 'Flûte o tulipano', openBefore: 'Servi subito, secchiello con ghiaccio' }
  if (w.type === 'dolce') return { temp: w.servingTempC || '8–10 °C', decant: 'Nessuna', glass: w.glass || 'Calice piccolo da dolce', openBefore: 'Servi freddo a fine pasto' }
  if (w.type === 'bianco' || w.type === 'rosato') return { temp: w.servingTempC || '8–11 °C', decant: state === 'matura' || state === 'declino' ? 'Breve, 10 min' : 'Nessuna', glass: w.glass || 'Calice da bianco, tulipano', openBefore: '20 min fuori dal frigo' }
  if (w.type === 'altro') return { temp: w.servingTempC || '6–10 °C', decant: 'Nessuna', glass: w.glass || 'Calice da degustazione', openBefore: 'Servi freddo; dopo apertura in frigo' }
  const decant = w.decantMinutes != null ? `${w.decantMinutes} min`
    : state === 'oltre' || state === 'declino' ? 'Non decantare: versa delicatamente, sedimento probabile'
    : state === 'giovane' || state === 'affinamento' ? (structured ? '60–90 min' : '30–45 min')
    : state === 'apogeo' ? (structured ? '45–60 min' : '20–30 min')
    : structured ? '30–45 min' : '15–20 min'
  return {
    temp: w.servingTempC || (structured ? '17–18 °C' : '15–17 °C'),
    decant,
    glass: w.glass || (structured ? 'Ballon ampio (Bordeaux/Borgogna)' : 'Calice da rosso medio'),
    openBefore: structured ? 'Apri 1 ora prima, assaggia e decidi' : 'Apri 30 min prima',
  }
}

/** Famiglie aromatiche AIS per la ruota degli aromi. */
export const AROMA_FAMILIES: { family: string; icon: string; aromas: string[] }[] = [
  { family: 'Fruttato', icon: '🍒', aromas: ['Frutta rossa', 'Frutta nera', 'Agrumi', 'Frutta tropicale', 'Frutta secca', 'Confettura'] },
  { family: 'Floreale', icon: '🌸', aromas: ['Viola', 'Rosa', 'Fiori bianchi', 'Acacia', 'Lavanda'] },
  { family: 'Vegetale', icon: '🌿', aromas: ['Erba tagliata', 'Peperone', 'Tabacco', 'Sottobosco', 'Macchia mediterranea'] },
  { family: 'Speziato', icon: '🧂', aromas: ['Pepe nero', 'Cannella', 'Chiodi di garofano', 'Liquirizia', 'Vaniglia'] },
  { family: 'Terziario', icon: '🍄', aromas: ['Cuoio', 'Fungo', 'Caffè', 'Cioccolato', 'Catrame', 'Note balsamiche'] },
  { family: 'Minerale', icon: '🪨', aromas: ['Pietra focaia', 'Gesso', 'Salino', 'Grafite'] },
  { family: 'Tostato', icon: '🪵', aromas: ['Legno di cedro', 'Affumicato', 'Tostatura', 'Caramello'] },
]

export const AIS_SCALES = {
  visual: [
    { label: 'Limpidezza', options: ['Velato', 'Limpido', 'Cristallino', 'Brillante'] },
    { label: 'Colore', options: ['Rosso porpora', 'Rosso rubino', 'Rosso granato', 'Giallo paglierino', 'Giallo dorato', 'Ambrato', 'Rosato tenue'] },
    { label: 'Consistenza', options: ['Fluido', 'Poco consistente', 'Consistente', 'Viscoso'] },
  ],
  nose: [
    { label: 'Intensità', options: ['Carente', 'Poco intenso', 'Abbastanza intenso', 'Intenso', 'Molto intenso'] },
    { label: 'Complessità', options: ['Carente', 'Poco complesso', 'Abbastanza complesso', 'Complesso', 'Eccellente'] },
    { label: 'Qualità', options: ['Comune', 'Poco fine', 'Abbastanza fine', 'Fine', 'Eccellente'] },
  ],
  palate: [
    { label: 'Struttura', options: ['Leggero', 'Di corpo', 'Strutturato', 'Robusto'] },
    { label: 'Tannini', options: ['Assenti', 'Morbidi', 'Setosi', 'Ruvidi', 'Astringenti'] },
    { label: 'Freschezza', options: ['Piatto', 'Poco fresco', 'Fresco', 'Molto fresco'] },
    { label: 'Equilibrio', options: ['Scomposto', 'Poco equilibrato', 'Abbastanza equilibrato', 'Equilibrato', 'Armonico'] },
    { label: 'Persistenza', options: ['Corto', 'Poco persistente', 'Abbastanza persistente', 'Persistente', 'Molto persistente'] },
  ],
} as const

/** Riassunto narrativo da sommelier, generato localmente con regole (fallback IA). */
export function sommelierSummary(t: Partial<Tasting>, w?: Wine | null): string {
  const name = t.wineName || (w ? `${w.name}${w.vintage ? ` ${w.vintage}` : ''}` : 'Questo vino')
  const parts: string[] = []
  const state = w ? MATURITY_META[maturityState(w)] : null
  parts.push(`${name}${state ? `, ${state.ais.toLowerCase()}` : ''}.`)
  if (t.visual) parts.push(`Alla vista: ${t.visual.toLowerCase()}.`)
  const aromas = t.aromas?.length ? t.aromas.join(', ').toLowerCase() : ''
  if (t.nose || aromas) parts.push(`Al naso ${[t.nose?.toLowerCase(), aromas && `note di ${aromas}`].filter(Boolean).join(', ')}.`)
  if (t.palate) parts.push(`In bocca: ${t.palate.toLowerCase()}${t.persistence ? `, finale ${t.persistence.toLowerCase()}` : ''}.`)
  if (t.balance) parts.push(`Giudizio complessivo: ${t.balance.toLowerCase()}${t.evolution ? `, ${t.evolution.toLowerCase()}` : ''}.`)
  if (t.food) parts.push(`A tavola con ${t.food.toLowerCase()} ha trovato la sua misura.`)
  if (t.score) parts.push(`Valutazione personale ${t.score}/5${t.rebuy === 'si' ? ' — da ricomprare' : t.rebuy === 'no' ? ' — non lo ricomprerei' : ''}.`)
  if (t.notes) parts.push(t.notes)
  return parts.join(' ')
}

/** Profilo di gusto personale dalle degustazioni (stile Vivino, dati propri). */
export interface TasteProfile {
  total: number
  avgScore: number | null
  topAromas: { name: string; count: number }[]
  topTypes: { name: string; count: number; avg: number | null }[]
  topRegions: { name: string; count: number }[]
  rebuyRate: number | null
  insight: string
}

export function tasteProfile(tastings: Tasting[], wines: Wine[]): TasteProfile {
  const byId = new Map(wines.map((w) => [w.id, w]))
  const aromaCount = new Map<string, number>()
  const typeAgg = new Map<string, { n: number; sum: number; scored: number }>()
  const regionCount = new Map<string, number>()
  let rebuyYes = 0, rebuyAnswered = 0
  for (const t of tastings) {
    for (const a of t.aromas ?? []) aromaCount.set(a, (aromaCount.get(a) ?? 0) + 1)
    const w = t.wineId ? byId.get(t.wineId) : undefined
    if (w) {
      const agg = typeAgg.get(w.type) ?? { n: 0, sum: 0, scored: 0 }
      agg.n++; if (t.score) { agg.sum += t.score; agg.scored++ }
      typeAgg.set(w.type, agg)
      if (w.region) regionCount.set(w.region, (regionCount.get(w.region) ?? 0) + 1)
    }
    if (t.rebuy) { rebuyAnswered++; if (t.rebuy === 'si') rebuyYes++ }
  }
  const scored = tastings.filter((t) => t.score)
  const topAromas = [...aromaCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => ({ name, count }))
  const topTypes = [...typeAgg.entries()].sort((a, b) => b[1].n - a[1].n)
    .map(([name, v]) => ({ name, count: v.n, avg: v.scored ? v.sum / v.scored : null }))
  const topRegions = [...regionCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count }))
  const insight = tastings.length === 0
    ? 'Degusta le prime bottiglie: il profilo di gusto nascerà dalle tue schede.'
    : `Hai degustato ${tastings.length} vini${topAromas[0] ? `, il tuo naso torna spesso su ${topAromas[0].name.toLowerCase()}` : ''}${topRegions[0] ? ` e la tua cantina parla ${topRegions[0].name}` : ''}.`
  return {
    total: tastings.length,
    avgScore: scored.length ? scored.reduce((n, t) => n + (t.score ?? 0), 0) / scored.length : null,
    topAromas, topTypes, topRegions,
    rebuyRate: rebuyAnswered ? rebuyYes / rebuyAnswered : null,
    insight,
  }
}

/** Voto personale medio per referenza (rating proprio, stile Vivino). */
export function personalRating(wineId: string, tastings: Tasting[]): number | null {
  const s = tastings.filter((t) => t.wineId === wineId && t.score)
  return s.length ? s.reduce((n, t) => n + (t.score ?? 0), 0) / s.length : null
}
