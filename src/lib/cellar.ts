import type { Wine } from './types'
import { MATURITY_META, maturityState } from './sommelier'
export { MATURITY_META, maturityState, openNowOrder, servingAdvice, tasteProfile, personalRating, sommelierSummary, AROMA_FAMILIES, AIS_SCALES, maturityCurve, maturityPosition, peakWindow } from './sommelier'
export type { MaturityState } from './sommelier'

export const eur = (cents: number | null | undefined): string =>
  cents == null ? '—' : (cents / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: cents % 100 ? 2 : 0 })

export type Maturity = 'oltre' | 'ora' | 'presto' | 'attesa' | 'ignota'

/** Compatibilità: mappa lo stato evolutivo AIS sulle vecchie categorie. */
export function maturity(w: Wine, year = new Date().getFullYear()): Maturity {
  const st = maturityState(w, year)
  if (st === 'oltre') return 'oltre'
  if (st === 'declino' || st === 'matura') return 'presto'
  if (st === 'pronta' || st === 'apogeo') return 'ora'
  if (st === 'ignota') return 'ignota'
  return 'attesa'
}

export const MATURITY_LABEL: Record<Maturity, string> = {
  oltre: MATURITY_META.oltre.label,
  ora: 'Pronta / in apogeo',
  presto: 'Matura / in declino',
  attesa: 'Giovane / in affinamento',
  ignota: MATURITY_META.ignota.label,
}

export interface Stats {
  references: number
  bottles: number
  valuedBottles: number
  totalValueCents: number
  investedCents: number
  investedBottles: number
}

export function stats(wines: Wine[]): Stats {
  const s: Stats = { references: wines.length, bottles: 0, valuedBottles: 0, totalValueCents: 0, investedCents: 0, investedBottles: 0 }
  for (const w of wines) {
    s.bottles += w.quantity
    if (w.estimatedValueCents != null) { s.valuedBottles += w.quantity; s.totalValueCents += w.estimatedValueCents * w.quantity }
    if (w.purchasePriceCents != null) { s.investedBottles += w.quantity; s.investedCents += w.purchasePriceCents * w.quantity }
  }
  return s
}

/** Abbinamento locale trasparente: regole piatto → tipologie/vitigni, poi incrocia con la cantina. */
const PAIRING_RULES: { keywords: string[]; types: string[]; grapes: string[]; why: string }[] = [
  { keywords: ['bistecca', 'fiorentina', 'tagliata', 'manzo', 'brace', 'griglia', 'agnello', 'cinghiale', 'selvaggina', 'brasato', 'arrosto'], types: ['rosso'], grapes: ['sangiovese', 'cabernet', 'aglianico', 'sagrantino', 'nebbiolo', 'montepulciano'], why: 'carni rosse e brasati vogliono rossi strutturati con tannino' },
  { keywords: ['pesce', 'sushi', 'ostriche', 'crostacei', 'frutti di mare', 'insalata'], types: ['bianco', 'spumante'], grapes: ['ribolla', 'carricante', 'albana'], why: 'pesce e freschezza chiedono bianchi acidi e leggeri' },
  { keywords: ['pasta', 'ragù', 'pizza', 'lasagne', 'gnocchi'], types: ['rosso'], grapes: ['sangiovese', 'dolcetto', 'negroamaro', 'merlot'], why: 'primi al sugo stanno bene con rossi di medio corpo' },
  { keywords: ['formaggio', 'formaggi', 'pecorino', 'parmigiano'], types: ['rosso', 'bianco'], grapes: ['sangiovese', 'lagrein', 'aglianico'], why: 'formaggi stagionati reggono rossi con struttura' },
  { keywords: ['dolce', 'torta', 'dessert', 'cioccolato', 'panettone'], types: ['dolce'], grapes: ['moscato'], why: 'il dolce vuole un vino dolce almeno quanto il piatto' },
  { keywords: ['aperitivo', 'antipasto', 'salumi', 'prosciutto'], types: ['bianco', 'spumante', 'altro'], grapes: ['ribolla', 'carricante'], why: 'aperitivo: freschezza e beva facile' },
]

export function pairingsFor(dish: string, wines: Wine[]): { wine: Wine; why: string }[] {
  const q = dish.toLowerCase()
  const rule = PAIRING_RULES.find((r) => r.keywords.some((k) => q.includes(k)))
  const available = wines.filter((w) => w.quantity > 0)
  const scored = available.map((w) => {
    let score = 0
    let why = 'in cantina e pronto da bere'
    if (rule) {
      if (rule.types.includes(w.type)) score += 2
      if (rule.grapes.some((g) => w.grapes.toLowerCase().includes(g))) { score += 3; why = rule.why }
    }
    score += MATURITY_META[maturityState(w)].urgency / 25 - 2
    if (w.pairings && q.split(/\s+/).some((word) => word.length > 3 && w.pairings.toLowerCase().includes(word))) score += 2
    return { wine: w, why, score }
  })
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, 5).map(({ wine, why }) => ({ wine, why }))
}
