import type { Wine, WineType } from './types'
import { MATURITY_META, maturityState } from './sommelier'

/**
 * Abbinamento multimodale: analisi del piatto (testo locale o IA vision),
 * ranking reale dell'inventario e consiglio assoluto del sommelier.
 * Il ranking è sempre locale e deterministico sull'inventario vero
 * (quantità > 0): l'IA descrive il piatto, non inventa bottiglie.
 */

export interface DishAnalysis {
  /** Piatto principale analizzato. */
  dish: string
  /** Piatti estratti (menù multiplo); il primo è la portata principale. */
  dishes: string[]
  ingredients: string[]
  cooking: string
  /** Intensità complessiva 1 (delicato) – 5 (potente). */
  intensity: number
  fat: number // 0-5
  acidity: number // 0-5, acidità del piatto
  spice: number // 0-5, piccante/spezie
  sweetness: number // 0-5
  protein: string
  /** Tipologie ideali in ordine di preferenza. */
  idealTypes: WineType[]
  /** Vitigni/denominazioni/parole chiave ideali (minuscolo). */
  idealKeywords: string[]
  source: 'locale' | 'ai'
  confidence: number // 0-1
}

export interface IdealWine {
  denomination: string
  style: string
  producerType: string
  vintageIdeal: string
  priceBand: string
  why: string
}

export interface CellarPick {
  wine: Wine
  score: number
  why: string
}

export interface PairingResult {
  analysis: DishAnalysis
  /** Migliore da aprire in cantina + 2 alternative (solo quantità > 0). */
  cellar: CellarPick[]
  /** Miglior vino in assoluto per il piatto, anche se non è in cantina. */
  ideal: IdealWine
  /** True se il consiglio assoluto coincide con la prima scelta di cantina. */
  idealInCellar: boolean
  /** Nota trasparente su fonte/limiti (es. fallback locale senza IA). */
  note: string
}

interface Rule {
  keywords: string[]
  protein: string
  cooking: string
  intensity: number; fat: number; acidity: number; spice: number; sweetness: number
  idealTypes: WineType[]
  idealKeywords: string[]
  ideal: IdealWine
  why: string
}

const RULES: Rule[] = [
  {
    keywords: ['fiorentina', 'bistecca', 'tagliata', 'manzo', 'brace', 'griglia', 'agnello', 'cinghiale', 'selvaggina', 'brasato', 'arrosto', 'stinco', 'costata', 'entrecote', 'hamburger'],
    protein: 'carne rossa', cooking: 'griglia/brasato', intensity: 5, fat: 4, acidity: 1, spice: 1, sweetness: 0,
    idealTypes: ['rosso'], idealKeywords: ['barolo', 'nebbiolo', 'brunello', 'sangiovese', 'aglianico', 'sagrantino', 'cabernet', 'bolgheri', 'amarone', 'montepulciano'],
    ideal: { denomination: 'Barolo DOCG (o Brunello di Montalcino)', style: 'Rosso strutturato, tannino fitto, lungo affinamento', producerType: 'Produttore tradizionale di Langa/Montalcino', vintageIdeal: 'Annata con 8–12 anni, in apogeo', priceBand: '45–90 €', why: 'Tannino e acidità ripuliscono il grasso della carne rossa e reggono cottura e Maillard senza coprire il piatto.' },
    why: 'carne rossa e grasso vogliono tannino e struttura',
  },
  {
    keywords: ['arrosticini', 'salsiccia', 'maiale', 'porchetta', 'costine', 'salumi', 'prosciutto', 'speck', 'pancetta'],
    protein: 'maiale/salumi', cooking: 'griglia/stagionatura', intensity: 4, fat: 5, acidity: 1, spice: 2, sweetness: 0,
    idealTypes: ['rosso', 'spumante', 'rosato'], idealKeywords: ['montepulciano', 'sangiovese', 'lambrusco', 'lagrein', 'negroamaro', 'barbera'],
    ideal: { denomination: 'Montepulciano d’Abruzzo DOC (o Lambrusco secco DOC)', style: 'Rosso succoso, fruttato, tannino morbido; in alternativa bollicina secca', producerType: 'Cantina abruzzese/emiliana di territorio', vintageIdeal: 'Giovane, 2–4 anni', priceBand: '12–25 €', why: 'Frutto, acidità ed eventuale effervescenza sgrassano salumi e carni grasse alla brace.' },
    why: 'grasso e sapidità chiedono frutto, acidità e beva',
  },
  {
    keywords: ['sushi', 'sashimi', 'ostriche', 'crudo', 'tartare di pesce', 'carpaccio di pesce'],
    protein: 'pesce crudo', cooking: 'crudo', intensity: 2, fat: 1, acidity: 2, spice: 1, sweetness: 0,
    idealTypes: ['spumante', 'bianco'], idealKeywords: ['franciacorta', 'trentodoc', 'champagne', 'ribolla', 'carricante', 'vermentino', 'albana'],
    ideal: { denomination: 'Franciacorta DOCG Brut (metodo classico)', style: 'Bollicina secca, fine, sapida, dosaggio basso', producerType: 'Maison/cantina di metodo classico', vintageIdeal: 'Non millesimato recente o millesimato giovane', priceBand: '28–50 €', why: 'Perlage fine e acidità esaltano la delicatezza del crudo senza coprirla; la sapidità richiama il mare.' },
    why: 'crudo delicato: bollicina secca o bianco sapido e leggero',
  },
  {
    keywords: ['pesce', 'branzino', 'orata', 'salmone', 'tonno', 'crostacei', 'gamberi', 'scampi', 'frutti di mare', 'cozze', 'vongole', 'frittura di pesce', 'baccalà', 'polpo', 'calamari'],
    protein: 'pesce', cooking: 'forno/griglia/fritto', intensity: 3, fat: 2, acidity: 2, spice: 0, sweetness: 0,
    idealTypes: ['bianco', 'spumante', 'rosato'], idealKeywords: ['vermentino', 'ribolla', 'carricante', 'etna bianco', 'fiano', 'greco', 'albana', 'pinot grigio', 'sauvignon'],
    ideal: { denomination: 'Etna Bianco DOC (Carricante) o Vermentino di Gallura DOCG', style: 'Bianco secco, agrumato, minerale e sapido', producerType: 'Produttore costiero/vulcanico', vintageIdeal: 'Giovane, 1–3 anni', priceBand: '16–32 €', why: 'Acidità e sapidità accompagnano il pesce e ripuliscono frittura e salse senza appesantire.' },
    why: 'pesce: bianco secco, acido e sapido',
  },
  {
    keywords: ['ragù', 'lasagne', 'lasagna', 'pasta al sugo', 'amatriciana', 'carbonara', 'pasta', 'gnocchi', 'pizza', 'tagliatelle', 'pappardelle', 'risotto ai funghi', 'tartufo', 'funghi'],
    protein: 'primo piatto', cooking: 'sugo/forno', intensity: 4, fat: 3, acidity: 2, spice: 1, sweetness: 0,
    idealTypes: ['rosso'], idealKeywords: ['sangiovese', 'chianti', 'dolcetto', 'barbera', 'nebbiolo', 'merlot', 'negroamaro', 'lagrein'],
    ideal: { denomination: 'Chianti Classico DOCG', style: 'Rosso di medio corpo, ciliegia e viola, acidità viva', producerType: 'Fattoria del Chianti Classico', vintageIdeal: '4–7 anni, pronta', priceBand: '18–35 €', why: 'L’acidità del Sangiovese sposa il pomodoro e taglia il grasso di ragù e formaggio, con tannino mai aggressivo.' },
    why: 'primi al sugo: rosso acido di medio corpo',
  },
  {
    keywords: ['risotto', 'pollo', 'tacchino', 'coniglio', 'vitello', 'scaloppine', 'saltimbocca'],
    protein: 'carne bianca', cooking: 'padella/forno', intensity: 3, fat: 2, acidity: 1, spice: 0, sweetness: 0,
    idealTypes: ['bianco', 'rosso', 'rosato'], idealKeywords: ['chardonnay', 'pinot nero', 'ribolla', 'fiano', 'lagrein', 'dolcetto'],
    ideal: { denomination: 'Pinot Nero (Alto Adige DOC) o Chardonnay non troppo legnoso', style: 'Elegante, medio corpo, frutto delicato', producerType: 'Cantina altoatesina/trentina', vintageIdeal: '3–6 anni', priceBand: '20–40 €', why: 'Corpo medio ed eleganza accompagnano carni bianche e risotti senza dominarli.' },
    why: 'carni bianche: eleganza e corpo medio',
  },
  {
    keywords: ['formaggio', 'formaggi', 'pecorino', 'parmigiano', 'gorgonzola', 'taleggio', 'caprino'],
    protein: 'formaggi', cooking: 'stagionatura', intensity: 4, fat: 5, acidity: 1, spice: 1, sweetness: 0,
    idealTypes: ['rosso', 'bianco', 'dolce'], idealKeywords: ['sangiovese', 'aglianico', 'lagrein', 'amarone', 'passito', 'moscato'],
    ideal: { denomination: 'Amarone della Valpolicella DOCG (stagionati) o Passito (erborinati)', style: 'Potente e morbido, frutto maturo; dolcezza per il piccante', producerType: 'Cantina valpolicellese tradizionale', vintageIdeal: '8–12 anni', priceBand: '40–80 €', why: 'Struttura e morbidezza reggono grasso e sapidità dei formaggi stagionati; con gli erborinati vince il contrasto dolce.' },
    why: 'formaggi: struttura e morbidezza contro grasso e sapidità',
  },
  {
    keywords: ['cioccolato', 'torta', 'dolce', 'dessert', 'tiramisù', 'panettone', 'gelato', 'crostata', 'panna cotta'],
    protein: 'dessert', cooking: 'pasticceria', intensity: 3, fat: 3, acidity: 0, spice: 0, sweetness: 5,
    idealTypes: ['dolce', 'spumante'], idealKeywords: ['moscato', 'passito', 'vin santo', 'recioto', 'asti'],
    ideal: { denomination: 'Moscato d’Asti DOCG (dolci cremosi) o Recioto/Passito (cioccolato)', style: 'Dolce aromatico, fresco, mai stucchevole', producerType: 'Produttore piemontese/veneto da appassimento', vintageIdeal: 'Giovane per il Moscato; 5–10 anni per il Passito', priceBand: '12–35 €', why: 'Il vino deve essere dolce almeno quanto il dessert: acidità e aromaticità evitano la stucchevolezza.' },
    why: 'dessert: vino dolce almeno quanto il piatto',
  },
  {
    keywords: ['piccante', 'curry', 'thai', 'indiano', 'messicano', 'speziato', 'peperoncino', 'kimchi', 'ramen'],
    protein: 'cucina speziata', cooking: 'spezie/piccante', intensity: 4, fat: 2, acidity: 2, spice: 5, sweetness: 1,
    idealTypes: ['bianco', 'rosato', 'spumante'], idealKeywords: ['gewürztraminer', 'gewurztraminer', 'riesling', 'moscato', 'ribolla', 'vermentino'],
    ideal: { denomination: 'Gewürztraminer Alto Adige DOC (o Riesling con residuo zuccherino)', style: 'Aromatico, morbido, bassa percezione alcolica', producerType: 'Cantina altoatesina', vintageIdeal: 'Giovane, 1–3 anni', priceBand: '16–30 €', why: 'Aromaticità e un filo di dolcezza spengono il piccante; tannino e alcol alto lo amplificherebbero.' },
    why: 'piccante: aromatico e morbido, niente tannino',
  },
  {
    keywords: ['aperitivo', 'antipasto', 'bruschetta', 'olive', 'fritto', 'arancini', 'supplì', 'mozzarella', 'burrata', 'caprese', 'insalata'],
    protein: 'aperitivo/antipasto', cooking: 'fresco/fritto', intensity: 2, fat: 2, acidity: 2, spice: 0, sweetness: 0,
    idealTypes: ['spumante', 'bianco', 'rosato', 'altro'], idealKeywords: ['prosecco', 'franciacorta', 'ribolla', 'vermentino', 'albana'],
    ideal: { denomination: 'Franciacorta DOCG Satèn o Prosecco DOCG Brut', style: 'Bollicina fresca e beverina', producerType: 'Cantina di metodo classico o Valdobbiadene', vintageIdeal: 'Giovane', priceBand: '14–32 €', why: 'Freschezza ed effervescenza aprono il pasto e sgrassano fritti e latticini.' },
    why: 'aperitivo: freschezza e bollicina',
  },
  {
    keywords: ['verdure', 'vegetariano', 'legumi', 'zuppa', 'minestra', 'uova', 'frittata', 'asparagi', 'carciofi'],
    protein: 'verdure/uova', cooking: 'varia', intensity: 2, fat: 1, acidity: 2, spice: 0, sweetness: 0,
    idealTypes: ['bianco', 'rosato', 'spumante'], idealKeywords: ['sauvignon', 'ribolla', 'vermentino', 'pinot grigio', 'albana'],
    ideal: { denomination: 'Sauvignon Alto Adige DOC', style: 'Bianco vegetale, agrumato, teso', producerType: 'Cantina altoatesina', vintageIdeal: 'Giovane, 1–2 anni', priceBand: '16–28 €', why: 'Note vegetali e acidità si accordano a verdure e uova, ingredienti difficili per i rossi tannici.' },
    why: 'verdure e uova: bianco fresco e vegetale',
  },
]

const FALLBACK: Rule = {
  keywords: [], protein: 'piatto misto', cooking: 'varia', intensity: 3, fat: 2, acidity: 1, spice: 0, sweetness: 0,
  idealTypes: ['rosso', 'bianco', 'spumante'], idealKeywords: ['sangiovese', 'ribolla', 'vermentino'],
  ideal: { denomination: 'Chianti Classico DOCG o bianco sapido di territorio', style: 'Versatile, medio corpo, buona acidità', producerType: 'Produttore di territorio', vintageIdeal: 'Pronta da bere', priceBand: '15–30 €', why: 'Un vino versatile e acido accompagna piatti misti senza scontri.' },
  why: 'piatto non classificato: scelta versatile e pronta',
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const clamp5 = (n: unknown, dflt: number) => {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : dflt
  return Math.min(5, Math.max(0, Math.round(v)))
}

/** Analisi locale da testo (descrizione o voce trascritta): regole trasparenti. */
export function analyzeDishText(text: string): DishAnalysis {
  const q = norm(text)
  let best: Rule = FALLBACK, bestHits = 0
  for (const rule of RULES) {
    const hits = rule.keywords.filter((k) => q.includes(norm(k))).length
    if (hits > bestHits) { best = rule; bestHits = hits }
  }
  const dishes = text.split(/[,;\n•·]/).map((d) => d.trim()).filter((d) => d.length > 2).slice(0, 8)
  return {
    dish: dishes[0] ?? text.trim(),
    dishes: dishes.length ? dishes : [text.trim()],
    ingredients: best.keywords.filter((k) => q.includes(norm(k))),
    cooking: best.cooking,
    intensity: best.intensity, fat: best.fat, acidity: best.acidity,
    spice: best.spice, sweetness: best.sweetness,
    protein: best.protein,
    idealTypes: best.idealTypes, idealKeywords: best.idealKeywords,
    source: 'locale',
    confidence: bestHits ? Math.min(0.9, 0.55 + bestHits * 0.15) : 0.3,
  }
}

function ruleFor(analysis: DishAnalysis): Rule {
  // Ricava la regola più vicina dal profilo (per il consiglio assoluto locale).
  const text = `${analysis.dish} ${analysis.ingredients.join(' ')} ${analysis.protein}`
  const a = analyzeDishText(text)
  return RULES.find((r) => r.protein === a.protein) ?? FALLBACK
}

export function idealWineFor(analysis: DishAnalysis): IdealWine {
  return ruleFor(analysis).ideal
}

/**
 * Ranking reale dell'inventario: abbinamento (tipologia, vitigni,
 * denominazione, abbinamenti noti) + maturità/urgenza. Solo quantità > 0.
 */
export function rankCellarForDish(analysis: DishAnalysis, wines: Wine[], year = new Date().getFullYear()): CellarPick[] {
  const rule = ruleFor(analysis)
  const dishWords = norm(`${analysis.dish} ${analysis.ingredients.join(' ')}`).split(/\s+/).filter((w) => w.length > 3)
  const picks = wines.filter((w) => w.quantity > 0).map((wine) => {
    const hay = norm(`${wine.name} ${wine.producer} ${wine.denomination} ${wine.grapes} ${wine.region}`)
    const reasons: string[] = []
    let score = 0
    const typeIdx = analysis.idealTypes.indexOf(wine.type)
    if (typeIdx === 0) { score += 30; reasons.push(rule.why) }
    else if (typeIdx > 0) { score += 30 - typeIdx * 8; reasons.push('tipologia adatta al piatto') }
    else score -= 25
    const kw = analysis.idealKeywords.filter((k) => hay.includes(norm(k)))
    if (kw.length) { score += Math.min(30, kw.length * 15); reasons.push(`profilo giusto (${kw.slice(0, 2).join(', ')})`) }
    if (wine.pairings && dishWords.some((word) => norm(wine.pairings).includes(word))) {
      score += 18; reasons.push('abbinamento già annotato in scheda')
    }
    const state = maturityState(wine, year)
    const meta = MATURITY_META[state]
    // Urgenza: premia apogeo/declino (da aprire), penalizza giovane/oltre.
    if (state === 'apogeo') { score += 16; reasons.push('in apogeo: è il suo momento') }
    else if (state === 'declino' || state === 'matura') { score += 13; reasons.push(`${meta.label.toLowerCase()}: meglio aprirla ora`) }
    else if (state === 'pronta') { score += 10; reasons.push('pronta da bere') }
    else if (state === 'oltre') { score += 2; reasons.push('oltre finestra: aprila e verifica') }
    else if (state === 'giovane' || state === 'affinamento') { score -= 12; reasons.push('ancora giovane: aprirla ora è un peccato') }
    else score += 3
    score += Math.min(4, wine.quantity) // più bottiglie, meno rimpianto
    return { wine, score, why: reasons.join('; ') || 'disponibile in cantina' }
  })
  return picks.sort((a, b) => b.score - a.score || (a.wine.drinkTo ?? 9999) - (b.wine.drinkTo ?? 9999)).slice(0, 3)
}

export function buildPairing(analysis: DishAnalysis, wines: Wine[], ideal?: IdealWine, note = ''): PairingResult {
  const cellar = rankCellarForDish(analysis, wines)
  const idealWine = ideal ?? idealWineFor(analysis)
  const top = cellar[0]?.wine
  const idealHay = norm(`${idealWine.denomination} ${idealWine.style}`)
  const idealInCellar = !!top && [top.denomination, top.grapes, top.name]
    .some((f) => f && norm(f).split(/[\s/]+/).some((w) => w.length > 4 && idealHay.includes(w)))
  return { analysis, cellar, ideal: idealWine, idealInCellar, note }
}

/** Prompt per l'IA vision/testo: solo analisi piatto + consiglio assoluto. */
export const PAIRING_PROMPT = `Sei un sommelier AIS italiano. Scrivi esclusivamente in italiano, senza parole spagnole o inglesi. Analizza il piatto o il menù (foto o descrizione) e rispondi SOLO con JSON valido, senza markdown:
{"dish": string (portata principale), "dishes": string[] (tutti i piatti leggibili, il principale per primo), "ingredients": string[], "cooking": string, "intensity": 1-5, "fat": 0-5, "acidity": 0-5, "spice": 0-5, "sweetness": 0-5, "protein": string, "idealTypes": ("rosso"|"bianco"|"rosato"|"spumante"|"dolce"|"altro")[], "idealKeywords": string[] (vitigni/denominazioni ideali, minuscolo), "confidence": 0-1, "ideal": {"denomination": string, "style": string, "producerType": string, "vintageIdeal": string, "priceBand": string, "why": string}}
"ideal" è il miglior vino in assoluto per quel piatto, anche se l'utente non ce l'ha: denominazione precisa, stile, tipo di produttore, annata ideale, fascia di prezzo realistica in euro, motivo da sommelier in 1-2 frasi. Non inventare piatti non leggibili: se la foto è un menù, elenca solo i piatti che leggi davvero. Se non riesci a leggere nulla, confidence 0 e dish vuoto.`

const TYPES: WineType[] = ['rosso', 'bianco', 'rosato', 'spumante', 'dolce', 'altro']
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const strArr = (v: unknown, max = 12) => (Array.isArray(v) ? v.map((x) => str(x, 80)).filter(Boolean).slice(0, max) : [])

/** Valida/normalizza la risposta IA; lancia se illeggibile. */
export function parsePairingAI(content: string): { analysis: DishAnalysis; ideal: IdealWine } {
  const start = content.indexOf('{'), end = content.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('Risposta IA non in formato JSON')
  let raw: Record<string, unknown>
  try { raw = JSON.parse(content.slice(start, end + 1)) as Record<string, unknown> }
  catch { throw new Error('Risposta IA non in formato JSON') }
  const dish = str(raw.dish)
  if (!dish) throw new Error('Non sono riuscito a leggere il piatto: riprova con una foto più nitida o descrivilo a parole.')
  const dishes = strArr(raw.dishes, 10)
  const local = analyzeDishText(dish)
  const idealTypes = (Array.isArray(raw.idealTypes) ? raw.idealTypes : [])
    .filter((t): t is WineType => TYPES.includes(t as WineType))
  const analysis: DishAnalysis = {
    dish,
    dishes: dishes.length ? dishes : [dish],
    ingredients: strArr(raw.ingredients),
    cooking: str(raw.cooking, 60) || local.cooking,
    intensity: Math.min(5, Math.max(1, clamp5(raw.intensity, local.intensity))),
    fat: clamp5(raw.fat, local.fat), acidity: clamp5(raw.acidity, local.acidity),
    spice: clamp5(raw.spice, local.spice), sweetness: clamp5(raw.sweetness, local.sweetness),
    protein: str(raw.protein, 60) || local.protein,
    idealTypes: idealTypes.length ? idealTypes : local.idealTypes,
    idealKeywords: strArr(raw.idealKeywords).map((k) => k.toLowerCase()).slice(0, 10),
    source: 'ai',
    confidence: typeof raw.confidence === 'number' ? Math.min(1, Math.max(0, raw.confidence)) : 0.7,
  }
  if (!analysis.idealKeywords.length) analysis.idealKeywords = local.idealKeywords
  const ri = (raw.ideal ?? {}) as Record<string, unknown>
  const fallbackIdeal = idealWineFor(analysis)
  const ideal: IdealWine = {
    denomination: str(ri.denomination, 120) || fallbackIdeal.denomination,
    style: str(ri.style, 160) || fallbackIdeal.style,
    producerType: str(ri.producerType, 120) || fallbackIdeal.producerType,
    vintageIdeal: str(ri.vintageIdeal, 80) || fallbackIdeal.vintageIdeal,
    priceBand: str(ri.priceBand, 40) || fallbackIdeal.priceBand,
    why: str(ri.why, 400) || fallbackIdeal.why,
  }
  return { analysis, ideal }
}
