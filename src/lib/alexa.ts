import { afterOpened, matchWine, parseVintage, readyBottles, suggestBottle, wineLabel } from './alexa-core'
import { MATURITY_META, maturityState } from './sommelier'
import type { Wine } from './types'

/**
 * Endpoint Alexa Custom Skill (it-IT) per Cantinero.
 * V1 privata a owner singolo: SUPABASE_SERVICE_ROLE_KEY + ALEXA_OWNER_EMAIL
 * come Secret/variabili Cloudflare Worker, mai nel repo. Niente account linking.
 */
export interface AlexaEnv {
  ALEXA_SKILL_ID?: string
  ALEXA_OWNER_EMAIL?: string
  SUPABASE_URL?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
}

type Slot = { value?: string }
interface AlexaRequest {
  version?: string
  session?: { application?: { applicationId?: string } }
  context?: { System?: { application?: { applicationId?: string } } }
  request?: {
    type?: string
    timestamp?: string
    intent?: { name?: string; slots?: Record<string, Slot> }
  }
}

const speak = (text: string, end = true, reprompt?: string) => ({
  version: '1.0',
  response: {
    outputSpeech: { type: 'PlainText', text },
    ...(reprompt ? { reprompt: { outputSpeech: { type: 'PlainText', text: reprompt } } } : {}),
    shouldEndSession: end,
  },
})
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const HELP = 'Puoi chiedermi: che bottiglia apro stasera, cosa apro con la tagliata, aggiungi Barolo 2019, oppure ho aperto il Moscato.'

/* eslint-disable @typescript-eslint/no-explicit-any */
const rowToWine = (r: any): Wine => ({
  id: r.id, name: r.name, producer: r.producer ?? '', vintage: r.vintage, type: r.type,
  region: r.region ?? '', denomination: r.denomination ?? '', grapes: r.grapes ?? '',
  quantity: r.quantity, formatMl: r.format_ml ?? 750, purchasePriceCents: r.purchase_price_cents,
  estimatedValueCents: r.estimated_value_cents, drinkFrom: r.drink_from, drinkTo: r.drink_to,
  location: r.location ?? '', pairings: r.pairings ?? '', notes: r.notes ?? '',
  valueCheckedAt: r.value_checked_at, valueSource: r.value_source ?? '',
  peakFrom: r.peak_from ?? null, peakTo: r.peak_to ?? null,
})

class SupabaseAdmin {
  constructor(private base: string, private key: string) {}
  private headers = () => ({
    apikey: this.key, authorization: `Bearer ${this.key}`, 'content-type': 'application/json',
  })
  async ownerId(email: string): Promise<string | null> {
    const res = await fetch(`${this.base}/auth/v1/admin/users?per_page=200`, { headers: this.headers() })
    if (!res.ok) throw new Error(`Supabase Auth HTTP ${res.status}`)
    const data = await res.json() as { users?: { id: string; email?: string }[] }
    return data.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id ?? null
  }
  async wines(ownerId: string): Promise<Wine[]> {
    const res = await fetch(`${this.base}/rest/v1/wines?owner_id=eq.${ownerId}&select=*&order=name`, { headers: this.headers() })
    if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`)
    return ((await res.json()) as any[]).map(rowToWine)
  }
  async addWine(ownerId: string, name: string, producer: string, vintage: number | null, quantity = 1) {
    const res = await fetch(`${this.base}/rest/v1/wines`, {
      method: 'POST', headers: { ...this.headers(), prefer: 'return=minimal' },
      body: JSON.stringify({ owner_id: ownerId, name, producer, vintage, type: 'rosso', quantity, notes: 'Aggiunta via Alexa: completa scheda in app.' }),
    })
    if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`)
  }
  async setQuantity(id: string, quantity: number) {
    const res = await fetch(`${this.base}/rest/v1/wines?id=eq.${id}`, {
      method: 'PATCH', headers: { ...this.headers(), prefer: 'return=minimal' },
      body: JSON.stringify({ quantity }),
    })
    if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`)
  }
  async deleteWine(id: string) {
    const res = await fetch(`${this.base}/rest/v1/wines?id=eq.${id}`, { method: 'DELETE', headers: this.headers() })
    if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`)
  }
}

export async function handleAlexa(req: Request, env: AlexaEnv): Promise<Response> {
  let body: AlexaRequest
  try { body = await req.json() } catch { return json({ error: 'JSON non valido' }, 400) }

  // Verifica richiesta Alexa: applicationId (se configurata) e timestamp fresco.
  const appId = body.session?.application?.applicationId ?? body.context?.System?.application?.applicationId
  if (env.ALEXA_SKILL_ID && appId !== env.ALEXA_SKILL_ID) return json({ error: 'Skill non riconosciuta' }, 401)
  const ts = body.request?.timestamp ? Date.parse(body.request.timestamp) : NaN
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 150_000) return json({ error: 'Timestamp non valido' }, 401)

  const type = body.request?.type
  const intent = body.request?.intent?.name
  const slots = body.request?.intent?.slots ?? {}
  const slot = (n: string) => slots[n]?.value?.trim() ?? ''

  if (type === 'LaunchRequest') {
    return json(speak(`Ciao, sono Cantinero. ${HELP}`, false, 'Che bottiglia vuoi aprire?'))
  }
  if (intent === 'AMAZON.HelpIntent') return json(speak(HELP, false, HELP))
  if (intent === 'AMAZON.StopIntent' || intent === 'AMAZON.CancelIntent') return json(speak('A presto, buona degustazione!'))
  if (type === 'SessionEndedRequest') return json(speak(''))

  const known = ['SuggestBottleIntent', 'AddBottleIntent', 'OpenedBottleIntent', 'ListReadyIntent']
  if (!intent || !known.includes(intent)) {
    return json(speak(`Non ho capito. ${HELP}`, false, HELP))
  }

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.ALEXA_OWNER_EMAIL) {
    return json(speak('Cantinero non è ancora configurato su Cloudflare: mancano i secret Supabase o l’email del proprietario. Chiedi a Nicolò di completarli.'))
  }

  try {
    const db = new SupabaseAdmin(env.SUPABASE_URL.replace(/\/$/, ''), env.SUPABASE_SERVICE_ROLE_KEY)
    const ownerId = await db.ownerId(env.ALEXA_OWNER_EMAIL)
    if (!ownerId) return json(speak('Non trovo il proprietario della cantina in Supabase. Controlla l’email configurata.'))

    if (intent === 'AddBottleIntent') {
      const name = slot('nome')
      if (!name) return json(speak('Che bottiglia aggiungo? Dimmi il nome, per esempio: aggiungi Barolo 2019.', false, 'Che bottiglia aggiungo?'))
      const vintage = parseVintage(slot('annata')) ?? parseVintage(name)
      const cleanName = name.replace(/\b(19|20)\d{2}\b/, '').trim() || name
      const producer = slot('produttore').replace(/^(cantina|produttore)\s+/i, '')
      const quantity = Math.min(99, Math.max(1, Number(slot('quantita')) || 1))
      await db.addWine(ownerId, cleanName, producer, vintage, quantity)
      return json(speak(`Aggiunte in cantina: ${quantity} ${quantity === 1 ? 'bottiglia' : 'bottiglie'} di ${cleanName}${vintage ? ` ${vintage}` : ''}${producer ? `, cantina ${producer}` : ''}. Completa la scheda in app quando vuoi.`))
    }

    const wines = await db.wines(ownerId)

    if (intent === 'SuggestBottleIntent') {
      const dish = slot('piatto')
      const pick = suggestBottle(wines, dish || undefined)
      if (!pick) return json(speak('La cantina è vuota: aggiungi prima qualche bottiglia.'))
      const st = MATURITY_META[maturityState(pick.wine)]
      return json(speak(`Ti consiglio ${wineLabel(pick.wine)}, ${st.label.toLowerCase()}. ${pick.why} Ne hai ${pick.wine.quantity}.`))
    }

    if (intent === 'ListReadyIntent') {
      const ready = readyBottles(wines)
      if (!ready.length) return json(speak('Nessuna bottiglia risulta pronta adesso: quelle in cantina stanno ancora affinando.'))
      return json(speak(`Pronte da aprire: ${ready.map((w) => wineLabel(w)).join('; ')}.`))
    }

    // OpenedBottleIntent
    const name = slot('nome')
    if (!name) return json(speak('Quale bottiglia hai aperto? Dimmi il nome.', false, 'Quale bottiglia hai aperto?'))
    const found = matchWine(name, wines)
    if (!found) return json(speak(`Non trovo ${name} in cantina. Controlla il nome in app.`))
    const { quantity, deleteRow } = afterOpened(found.wine)
    if (deleteRow) await db.deleteWine(found.wine.id)
    else await db.setQuantity(found.wine.id, quantity)
    return json(speak(deleteRow
      ? `Segnata aperta ${wineLabel(found.wine)}: era l’ultima, tolta dalla cantina. Salute!`
      : `Segnata aperta ${wineLabel(found.wine)}: ne restano ${quantity}. Salute!`))
  } catch {
    return json(speak('C’è stato un problema a raggiungere la cantina. Riprova tra poco.'))
  }
}
