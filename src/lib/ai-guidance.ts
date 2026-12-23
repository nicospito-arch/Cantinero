import { MATURITY_META, maturityState, servingAdvice } from './sommelier'
import type { Tasting, Wine } from './types'

export type TastingStep = 0 | 1 | 2 | 3 | 4
export interface StepGuidance {
  title: string
  prompt: string
  expected: string[]
  descriptors: string[]
  questions: string[]
}

const GRAPE_AROMAS: [RegExp, string[]][] = [
  [/nebbiolo|barolo|barbaresco/i, ['Rosa', 'Frutta rossa', 'Catrame', 'Note balsamiche', 'Liquirizia']],
  [/sangiovese|chianti|brunello|morellino/i, ['Frutta rossa', 'Viola', 'Tabacco', 'Macchia mediterranea', 'Cuoio']],
  [/cabernet|bolgheri|merlot/i, ['Frutta nera', 'Peperone', 'Legno di cedro', 'Cioccolato', 'Vaniglia']],
  [/aglianico|sagrantino|montepulciano|negroamaro|lagrein/i, ['Frutta nera', 'Confettura', 'Pepe nero', 'Cuoio', 'Caffè']],
  [/dolcetto|barbera/i, ['Frutta rossa', 'Viola', 'Confettura', 'Liquirizia']],
  [/ribolla|friulano|vermentino|trebbiano/i, ['Agrumi', 'Fiori bianchi', 'Erba tagliata', 'Salino']],
  [/carricante|etna|albana|greco|fiano/i, ['Agrumi', 'Fiori bianchi', 'Pietra focaia', 'Salino', 'Frutta secca']],
  [/moscato|malvasia|gewürz|traminer/i, ['Fiori bianchi', 'Acacia', 'Frutta tropicale', 'Lavanda']],
  [/chardonnay|pinot/i, ['Agrumi', 'Frutta secca', 'Vaniglia', 'Tostatura', 'Fiori bianchi']],
  [/syrah|shiraz/i, ['Frutta nera', 'Pepe nero', 'Cuoio', 'Note balsamiche']],
  [/grenache|garnacha/i, ['Frutta rossa', 'Confettura', 'Cannella', 'Macchia mediterranea']],
]

export function expectedAromas(wine: Wine): string[] {
  const text = `${wine.name} ${wine.denomination} ${wine.grapes} ${wine.region}`
  const found: string[] = []
  for (const [re, aromas] of GRAPE_AROMAS) if (re.test(text)) found.push(...aromas)
  if (!found.length) {
    found.push(...(wine.type === 'rosso'
      ? ['Frutta rossa', 'Frutta nera', 'Speziato', 'Cuoio']
      : wine.type === 'dolce'
        ? ['Frutta secca', 'Caramello', 'Fiori bianchi']
        : ['Agrumi', 'Fiori bianchi', 'Frutta tropicale', 'Salino']))
  }
  const state = maturityState(wine)
  if (['matura', 'declino', 'oltre', 'apogeo'].includes(state)) found.push('Cuoio', 'Fungo', 'Sottobosco', 'Frutta secca')
  if (['giovane', 'affinamento'].includes(state)) found.push(wine.type === 'rosso' ? 'Frutta rossa' : 'Agrumi', 'Fiori bianchi')
  return [...new Set(found)].slice(0, 8)
}

function expectedColor(wine: Wine): string {
  const state = maturityState(wine)
  const aged = ['matura', 'declino', 'oltre'].includes(state) || (wine.vintage != null && new Date().getFullYear() - wine.vintage >= 8)
  if (wine.type === 'rosso') return aged ? 'Rosso granato' : 'Rosso rubino'
  if (wine.type === 'rosato') return 'Rosato tenue'
  if (wine.type === 'dolce' || aged) return 'Giallo dorato'
  return 'Giallo paglierino'
}

export function tastingGuidance(wine: Wine, step: TastingStep): StepGuidance {
  const state = maturityState(wine)
  const meta = MATURITY_META[state]
  const aromas = expectedAromas(wine)
  const structured = /nebbiolo|sagrantino|aglianico|cabernet|barolo/i.test(`${wine.grapes} ${wine.denomination} ${wine.name}`)
  if (step === 0) return {
    title: 'Preparazione guidata',
    prompt: `${meta.ais}. ${meta.advice} Servizio consigliato: ${servingAdvice(wine).temp}, ${servingAdvice(wine).decant.toLowerCase()}.`,
    expected: aromas,
    descriptors: [meta.label, servingAdvice(wine).glass],
    questions: ['La bottiglia è stata conservata coricata e al fresco?', 'Il tappo/capsula mostra colature o rigonfiamenti?', 'A che piatto la abbini?'],
  }
  if (step === 1) return {
    title: 'Vista: cosa aspettarti',
    prompt: `Per tipologia, annata e stato evolutivo mi aspetto soprattutto ${expectedColor(wine).toLowerCase()}, limpido e con consistenza ${wine.type === 'rosso' ? 'abbastanza consistente' : 'fluida o poco consistente'}. Se è velato o ambrato fuori attesa, segnalalo: può indicare ossidazione.`,
    expected: [expectedColor(wine), 'Limpido', wine.type === 'rosso' ? 'Consistente' : 'Poco consistente'],
    descriptors: ['Limpidezza', 'Colore', 'Consistenza', 'archetti'],
    questions: ['Il bordo vira al granato/aranciato?', 'Gli archetti scendono lenti (alcol/glicerina)?', 'Ci sono sedimenti o velature?'],
  }
  if (step === 2) return {
    title: 'Olfatto: aromi attesi',
    prompt: `Da ${wine.grapes || wine.denomination || 'questa tipologia'} e stato ${meta.label.toLowerCase()} cercherei prima: ${aromas.join(', ').toLowerCase()}. Confronta calice fermo e dopo roteazione; i terziari devono crescere, non coprire tutto.`,
    expected: aromas,
    descriptors: ['Intensità', 'Complessità', 'Qualità', 'franchezza'],
    questions: ['Senti tappo, aceto, ossidato o ridotto (uovo/cavolo)?', 'Gli aromi cambiano dopo qualche minuto?', 'Prevalgono primari, secondari o terziari?'],
  }
  if (step === 3) return {
    title: 'Gusto: struttura attesa',
    prompt: structured
      ? 'Mi aspetto struttura importante e tannino presente: valuta se è setoso o ancora ruvido, e se freschezza e alcol lo bilanciano.'
      : wine.type === 'rosso'
        ? 'Mi aspetto corpo medio e tannino morbido: il giudizio chiave è equilibrio tra freschezza, morbidezza e persistenza.'
        : 'Mi aspetto freschezza protagonista: valuta acidità, sapidità, morbidezza e lunghezza finale.',
    expected: structured ? ['Strutturato', 'Setosi', 'Equilibrato', 'Persistente'] : ['Di corpo', 'Morbidi', 'Fresco', 'Equilibrato'],
    descriptors: ['Struttura', 'Tannini', 'Freschezza', 'Equilibrio', 'Persistenza'],
    questions: ['Il tannino asciuga o accompagna?', 'La freschezza pulisce il palato?', 'Quanti secondi resta il finale?'],
  }
  return {
    title: 'Finale: confronto con le attese',
    prompt: `Chiudi confrontando attese e bicchiere: aromi attesi ${aromas.slice(0, 4).join(', ').toLowerCase()}; stato ${meta.label.toLowerCase()}. Il voto suggerito è solo un punto di partenza: decidi tu.`,
    expected: aromas,
    descriptors: ['Equilibrio', 'Persistenza', 'longevità', 'riacquisto'],
    questions: ['Ha mantenuto la promessa dell’etichetta?', 'La prossima bottiglia va aperta prima o dopo?', 'A che piatto lo abbineresti meglio?'],
  }
}

export interface FinalAssessment {
  suggestedScore: number
  rationale: string
  expectedVsObserved: string
  evolution: string
  pairing: string
}

const scoreOf = (value: string | undefined, table: Record<string, number>) => value ? table[value] ?? 0 : 0

export function finalAssessment(wine: Wine, draft: Partial<Tasting>): FinalAssessment {
  let points = 3
  points += scoreOf(draft.balance, { Piatto: -1, Scomposto: -1, Equilibrato: 0.5, Armonico: 1 })
  points += scoreOf(draft.persistence, { Corto: -1, 'Poco persistente': -0.5, Persistente: 0.5, 'Molto persistente': 1 })
  if (/molto intenso|eccellente/i.test(draft.nose ?? '')) points += 0.5
  if (/carente|comune|velato/i.test(`${draft.visual ?? ''} ${draft.nose ?? ''}`)) points -= 0.5
  if ((draft.aromas?.length ?? 0) >= 4) points += 0.5
  const suggestedScore = Math.min(5, Math.max(1, Math.round(points)))
  const expected = expectedAromas(wine)
  const observed = draft.aromas ?? []
  const matched = observed.filter((a) => expected.includes(a))
  const surprises = observed.filter((a) => !expected.includes(a))
  const state = maturityState(wine)
  const evolution = state === 'giovane' || state === 'affinamento'
    ? 'Ha ancora strada: le altre bottiglie possono aspettare, ricontrolla tra 12 mesi.'
    : state === 'apogeo' || state === 'pronta'
      ? 'È nella finestra buona: godi le altre senza fretta, ma senza dimenticarle.'
      : state === 'matura' || state === 'declino' || state === 'oltre'
        ? 'Longevità in esaurimento: programma presto le bottiglie rimaste e decanta poco.'
        : 'Finestra da definire: imposta drinkFrom/drinkTo per stimare l’evoluzione.'
  return {
    suggestedScore,
    rationale: `Suggerisco ${suggestedScore}/5 in base a equilibrio (${draft.balance || 'non valutato'}), persistenza (${draft.persistence || 'non valutata'}) e ampiezza aromatica (${observed.length} descrittori).`,
    expectedVsObserved: matched.length
      ? `Attese confermate: ${matched.join(', ').toLowerCase()}.${surprises.length ? ` Sorprese: ${surprises.join(', ').toLowerCase()}.` : ''}`
      : `Poche attese confermate (${expected.slice(0, 4).join(', ').toLowerCase()}): può essere evoluzione, servizio o bottiglia non in forma.`,
    evolution,
    pairing: wine.pairings
      ? `Abbinamento noto: ${wine.pairings}. ${draft.food ? `Con ${draft.food} annota se ha funzionato per la prossima volta.` : ''}`
      : draft.food
        ? `Con ${draft.food}: se equilibrio e persistenza reggono, salvalo come abbinamento della scheda.`
        : 'Abbinamento da provare in base a struttura e freschezza rilevate.',
  }
}
