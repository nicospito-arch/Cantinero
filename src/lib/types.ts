export type WineType = 'rosso' | 'bianco' | 'rosato' | 'spumante' | 'dolce' | 'altro'

export interface Wine {
  id: string
  name: string
  producer: string
  vintage: number | null
  type: WineType
  region: string
  denomination: string
  grapes: string
  quantity: number
  formatMl: number
  purchasePriceCents: number | null
  estimatedValueCents: number | null
  drinkFrom: number | null
  drinkTo: number | null
  location: string
  pairings: string
  notes: string
  valueCheckedAt: string | null
  valueSource: string
  peakFrom?: number | null
  peakTo?: number | null
  servingTempC?: string
  decantMinutes?: number | null
  glass?: string
  alcohol?: number | null
  labelPath?: string | null
  /** URL visualizzabile foto (signed URL Supabase o dataURL demo), runtime. */
  photoUrl?: string | null
}

export interface Tasting {
  id: string
  wineId: string | null
  wineName: string
  date: string
  score: number | null
  visual: string
  nose: string
  palate: string
  notes: string
  /** Scheda AIS strutturata (facoltativa, retrocompatibile) */
  occasion?: string
  food?: string
  aromas?: string[]
  evolution?: string
  readiness?: string
  balance?: string
  persistence?: string
  summary?: string
  rebuy?: 'si' | 'forse' | 'no' | ''
  servingTempC?: string
  decantMinutes?: number | null
}

export interface Wish {
  id: string
  name: string
  producer: string
  vintage: number | null
  notes: string
}

export interface CellarState {
  wines: Wine[]
  tastings: Tasting[]
  wishlist: Wish[]
}
