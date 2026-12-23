import type { Wine, WineType } from './types'

/**
 * Parser locale (italiano) per l'inserimento bottiglie a voce.
 * Nessuna rete, nessuna IA: regole trasparenti e testabili. Estrae ciò che
 * riconosce con una confidenza per campo; il resto resta da completare a mano
 * nell'anteprima, mai inventato.
 */
export interface VoiceDraft {
  name: string
  producer: string
  vintage: number | null
  quantity: number
  type: WineType | null
  denomination: string
  grapes: string
  formatMl: number | null
  purchasePriceCents: number | null
  location: string
  /** Confidenza 0–1 per campo estratto. */
  confidence: Record<string, number>
  /** Confidenza complessiva 0–1. */
  overall: number
  /** Domanda di chiarimento se manca l'essenziale (il nome). */
  clarification: string | null
  transcript: string
}

const NUMBER_WORDS: Record<string, number> = {
  una: 1, un: 1, uno: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6,
  sette: 7, otto: 8, nove: 9, dieci: 10, undici: 11, dodici: 12,
}

/** Denominazioni note: [pattern, denominazione, tipologia implicita]. */
const DENOMINATIONS: [RegExp, string, WineType][] = [
  [/\bbrunello di montalcino\b/i, 'Brunello di Montalcino DOCG', 'rosso'],
  [/\bamarone( della valpolicella)?\b/i, 'Amarone della Valpolicella DOCG', 'rosso'],
  [/\bvalpolicella ripasso\b|\bripasso\b/i, 'Valpolicella Ripasso Superiore DOC', 'rosso'],
  [/\bchianti classico\b/i, 'Chianti Classico DOCG', 'rosso'],
  [/\bchianti\b/i, 'Chianti DOCG', 'rosso'],
  [/\bbarolo\b/i, 'Barolo DOCG', 'rosso'],
  [/\bbarbaresco\b/i, 'Barbaresco DOCG', 'rosso'],
  [/\bmontefalco sagrantino\b|\bsagrantino\b/i, 'Montefalco Sagrantino DOCG', 'rosso'],
  [/\bmontepulciano d['’]abruzzo\b/i, "Montepulciano d'Abruzzo DOC", 'rosso'],
  [/\bsalice salentino\b/i, 'Salice Salentino DOC', 'rosso'],
  [/\bmorellino( di scansano)?\b/i, 'Morellino di Scansano DOCG', 'rosso'],
  [/\bdolcetto di diano d['’]alba\b/i, "Dolcetto di Diano d'Alba DOCG", 'rosso'],
  [/\betna rosso\b/i, 'Etna DOC', 'rosso'],
  [/\betna bianco\b/i, 'Etna DOC', 'bianco'],
  [/\bbolgheri\b/i, 'Bolgheri DOC', 'rosso'],
  [/\bfranciacorta\b/i, 'Franciacorta DOCG', 'spumante'],
  [/\bprosecco\b/i, 'Prosecco DOC', 'spumante'],
  [/\bmoscato d['’]asti\b/i, "Moscato d'Asti DOCG", 'dolce'],
  [/\basti spumante\b/i, 'Asti DOCG', 'spumante'],
  [/\bsoave\b/i, 'Soave DOC', 'bianco'],
  [/\bgavi\b/i, 'Gavi DOCG', 'bianco'],
  [/\bvermentino\b/i, '', 'bianco'],
  [/\bribolla gialla\b/i, '', 'bianco'],
  [/\bfalanghina\b/i, '', 'bianco'],
  [/\bfiano\b/i, '', 'bianco'],
  [/\bpinot grigio\b/i, '', 'bianco'],
  [/\bchardonnay\b/i, '', 'bianco'],
  [/\bsauvignon\b/i, '', 'bianco'],
  [/\bnebbiolo\b/i, '', 'rosso'],
  [/\bsangiovese\b/i, '', 'rosso'],
  [/\baglianico\b/i, '', 'rosso'],
  [/\blagrein\b/i, '', 'rosso'],
  [/\bmerlot\b/i, '', 'rosso'],
  [/\bcabernet\b/i, '', 'rosso'],
  [/\bsyrah\b/i, '', 'rosso'],
  [/\bprimitivo\b/i, '', 'rosso'],
  [/\bnegroamaro\b/i, '', 'rosso'],
  [/\bdolcetto\b/i, '', 'rosso'],
  [/\bbarbera\b/i, '', 'rosso'],
]

const TYPE_WORDS: [RegExp, WineType][] = [
  [/\b(spumante|bollicine|frizzante)\b/i, 'spumante'],
  [/\brosato\b|\bros[èe]\b/i, 'rosato'],
  [/\bbianco\b/i, 'bianco'],
  [/\brosso\b/i, 'rosso'],
  [/\b(dolce|passito|vin santo)\b/i, 'dolce'],
]

const title = (s: string) =>
  s.trim().replace(/\s+/g, ' ').split(' ')
    .map((w, i) => (i > 0 && /^(di|de|del|della|delle|dei|e|la|le|il|lo)$/i.test(w) ? w.toLowerCase()
      : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')

export function parseVoiceAdd(raw: string, currentYear = new Date().getFullYear()): VoiceDraft {
  const transcript = raw.trim()
  const confidence: Record<string, number> = {}
  // Via la punteggiatura, ma non la virgola decimale («8,50 euro»).
  let text = ` ${transcript.replace(/(?<!\d)[.,;:!?]+|[.,;:!?]+(?!\d)/g, ' ')} `

  const take = (re: RegExp): RegExpMatchArray | null => {
    const m = text.match(re)
    if (m) text = text.replace(m[0], ' ')
    return m
  }

  // Comandi iniziali
  text = text.replace(/^\s*(aggiungi|inserisci|registra|metti in cantina|metti|ho comprato|ho preso|comprata?|nuova bottiglia( di)?)\b/i, ' ')

  // Quantità: «due bottiglie», «3 bottiglie», «x3»
  let quantity = 1
  const qtyWords = Object.keys(NUMBER_WORDS).join('|')
  const qty = take(new RegExp(`\\b(${qtyWords}|\\d+)\\s+bottigli[ae]\\b`, 'i')) ?? take(/\bx\s*(\d+)\b/i)
  if (qty) {
    quantity = NUMBER_WORDS[qty[1].toLowerCase()] ?? Number(qty[1])
    confidence.quantity = 0.95
  }
  take(/\bbottigli[ae]\b/i)

  // Annata
  let vintage: number | null = null
  const year = take(/\b(19\d{2}|20\d{2})\b/)
  if (year && Number(year[1]) <= currentYear + 1) { vintage = Number(year[1]); confidence.vintage = 0.95 }

  // Formato
  let formatMl: number | null = null
  if (take(/\bmagnum\b/i)) { formatMl = 1500; confidence.formatMl = 0.95 }
  else if (take(/\b(mezza bottiglia|demi)\b/i)) { formatMl = 375; confidence.formatMl = 0.9 }
  else {
    const fmt = take(/\b(375|750|1500|3000)\s*(ml|millilitri)?\b/i) ?? take(/\b(37[.,]5|75|150)\s*(cl|centilitri)\b/i)
    if (fmt) {
      const n = Number(fmt[1].replace(',', '.'))
      formatMl = /cl|centilitri/i.test(fmt[2] ?? '') ? Math.round(n * 10) : n
      confidence.formatMl = 0.9
    } else if (take(/\b1[.,]5\s*(litri|l)\b/i)) { formatMl = 1500; confidence.formatMl = 0.9 }
  }

  // Prezzo: «pagata 20 euro», «costata 12,50 €», «20 euro»
  let purchasePriceCents: number | null = null
  const price = take(/\b(?:pagat[ao]|costat[ao]|prezzo(?: di)?)\s+(\d+(?:[.,]\d{1,2})?)\s*(?:euro|€)?\b/i)
    ?? take(/\b(\d+(?:[.,]\d{1,2})?)\s*(?:euro|€)\b/i)
  if (price) { purchasePriceCents = Math.round(Number(price[1].replace(',', '.')) * 100); confidence.purchasePriceCents = 0.9 }

  // Posizione: «posto 12», «scaffale 3»
  let location = ''
  const loc = take(/\b(posto|scaffale|casella|ripiano)\s+(\d+|[a-z]\d*)\b/i)
  if (loc) { location = `${title(loc[1])} ${loc[2].toUpperCase()}`; confidence.location = 0.9 }

  // Produttore con marcatore esplicito: «cantina X», «produttore X», «azienda X»
  // (si ferma prima di quantità/prezzo/posizione già rimossi o a fine frase).
  let producer = ''
  const prod = take(/\b(?:cantina|produttore|azienda agricola|azienda)\s+(.+?)(?=\s+(?:rosso|bianco|rosato|spumante|dolce)\b|$)/i)
  if (prod) { producer = title(prod[1]); confidence.producer = 0.9 }

  // Tipologia esplicita
  let type: WineType | null = null
  for (const [re, t] of TYPE_WORDS) if (take(re)) { type = t; confidence.type = 0.9; break }
  take(/\bvino\b/i)

  // Denominazione nota (resta anche nel nome: «Barolo» è il nome d'uso)
  let denomination = ''
  let grapes = ''
  for (const [re, denom, t] of DENOMINATIONS) {
    const m = text.match(re)
    if (m) {
      denomination = denom
      if (denom) confidence.denomination = 0.8
      if (!type) { type = t; confidence.type = 0.7 }
      if (!denom) grapes = title(m[0])
      break
    }
  }

  // Nome: ciò che resta. Se il nome è solo denominazione/vitigno noto e
  // restano altre parole, quelle sono quasi certamente il produttore
  // («Ribolla Gialla Villa Folini»).
  let rest = text.replace(/\s+/g, ' ').trim()
  rest = rest.replace(/^(di|del|della|un|una|uno|il|lo|la|le)\s+/i, '')
  let name = ''
  if (rest) {
    const known = DENOMINATIONS.map(([re]) => rest.match(new RegExp(`^(${re.source})\\s+(.+)$`, 'i'))).find(Boolean)
    if (!producer && known) {
      name = title(known[1])
      producer = title(known[2].replace(/^(di|del|della)\s+/i, ''))
      confidence.name = 0.85; confidence.producer = 0.65
    } else {
      // «Nome di Produttore» a fine frase, solo se il produttore è breve
      const diSplit = !producer && rest.match(/^(.{3,}?)\s+di\s+([A-ZÀ-Þ][\wÀ-ÿ'’-]*(?:\s+[A-ZÀ-Þ][\wÀ-ÿ'’-]*){0,2})$/)
      if (diSplit && !/d['’]/.test(diSplit[1])) {
        name = title(diSplit[1]); producer = title(diSplit[2])
        confidence.name = 0.8; confidence.producer = 0.6
      } else {
        name = title(rest)
        confidence.name = denomination || grapes ? 0.85 : 0.6
      }
    }
  }

  const fields = [name, producer, vintage, type, denomination].filter(Boolean).length
  const overall = name ? Math.min(0.95, 0.45 + fields * 0.11) : 0.1
  return {
    name, producer, vintage, quantity, type, denomination, grapes,
    formatMl, purchasePriceCents, location, confidence, overall,
    clarification: name ? null : 'Non ho capito il nome del vino: dimmelo o scrivilo, per esempio «Barolo 2019».',
    transcript,
  }
}

/** Applica la bozza vocale a una bottiglia vuota (campi non detti invariati). */
export function wineFromVoice(base: Wine, d: VoiceDraft): Wine {
  return {
    ...base,
    name: d.name || base.name,
    producer: d.producer || base.producer,
    vintage: d.vintage ?? base.vintage,
    quantity: d.quantity || base.quantity,
    type: d.type ?? base.type,
    denomination: d.denomination || base.denomination,
    grapes: d.grapes || base.grapes,
    formatMl: d.formatMl ?? base.formatMl,
    purchasePriceCents: d.purchasePriceCents ?? base.purchasePriceCents,
    location: d.location || base.location,
    notes: base.notes || 'Aggiunta a voce: completa la scheda quando vuoi.',
  }
}
