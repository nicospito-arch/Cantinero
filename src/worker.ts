/**
 * Worker Cantinero: serve la SPA (static assets) e l'API opzionale Sommelier AI.
 * La chiave IA vive SOLO come secret Cloudflare (AI_API_KEY), mai nel client.
 * Senza secret l'API risponde 501 e il client usa il narratore locale.
 * Provider: endpoint OpenAI-compatibile configurabile con AI_BASE_URL / AI_MODEL.
 */
import { validateImageUrl, type PhotoCandidate } from './lib/photo-core'
import { handleAlexa } from './lib/alexa'
import { parseScanLabel, SCAN_PROMPT } from './lib/scan-label'
import { parsePairingAI, PAIRING_PROMPT } from './lib/pairing'

interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> }
  AI_API_KEY?: string
  AI_BASE_URL?: string
  AI_MODEL?: string
  MODEL_API_KEY?: string
  ALEXA_SKILL_ID?: string
  ALEXA_OWNER_EMAIL?: string
  SUPABASE_URL?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })


const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126 Safari/537.36'
async function fetchTimeout(url: string, ms = 9000): Promise<Response> {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms)
  try { return await fetch(url, { headers: { 'user-agent': UA, accept: '*/*' }, signal: c.signal, redirect: 'follow' }) }
  finally { clearTimeout(t) }
}
async function searchDuckDuckGo(q: string): Promise<PhotoCandidate[]> {
  const page = await (await fetchTimeout(`https://duckduckgo.com/?q=${encodeURIComponent(q)}&iax=images&ia=images`)).text()
  const vqd = page.match(/vqd=["']?([\d-]+)/)?.[1]
  if (!vqd) return []
  const res = await fetchTimeout(`https://duckduckgo.com/i.js?l=it-it&o=json&q=${encodeURIComponent(q)}&vqd=${vqd}&f=,,,&p=1`)
  if (!res.ok) return []
  const data = await res.json() as { results?: { image: string; thumbnail: string; url: string; title: string }[] }
  return (data.results ?? []).flatMap((r) => validateImageUrl(r.image)
    ? [{ url: r.image, thumbnail: r.thumbnail, source: safeHost(r.url), title: r.title ?? '' }] : [])
}
function safeHost(u: string) { try { return new URL(u).hostname } catch { return '' } }
async function searchBing(q: string): Promise<PhotoCandidate[]> {
  const html = await (await fetchTimeout(`https://www.bing.com/images/search?q=${encodeURIComponent(q)}&form=HDRSC2`)).text()
  const out: PhotoCandidate[] = []
  for (const m of html.matchAll(/murl&quot;:&quot;(https:[^&]+?)&quot;.*?turl&quot;:&quot;(https:[^&]+?)&quot;/g)) {
    const url = m[1].replace(/\\\//g, '/'), thumb = m[2].replace(/\\\//g, '/')
    if (validateImageUrl(url)) out.push({ url, thumbnail: thumb, source: safeHost(url), title: '' })
    if (out.length >= 24) break
  }
  return out
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === '/api/alexa' && req.method === 'POST') return handleAlexa(req, env)
    if (url.pathname === '/api/sommelier' && req.method === 'POST') {
      const provider = env.AI_API_KEY
        ? { key: env.AI_API_KEY, base: (env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''), model: env.AI_MODEL || 'gpt-4o-mini' }
        : env.MODEL_API_KEY
          ? { key: env.MODEL_API_KEY, base: 'https://api.meta.ai/v1', model: 'muse-spark-1.3' }
          : null
      if (!provider) return json({ error: 'IA non configurata: imposta Secret AI_API_KEY oppure MODEL_API_KEY. Resta il sommelier locale.' }, 501)
      let payload: { mode?: unknown; wine?: unknown; tasting?: unknown; guidance?: unknown; assessment?: unknown; maintenance?: unknown }
      try { payload = await req.json() } catch { return json({ error: 'JSON non valido' }, 400) }
      const mode = payload.mode === 'maintenance' ? 'maintenance' : 'tasting'
      const system = mode === 'maintenance'
        ? 'Sei il manutentore proattivo di una cantina privata. Dai suggerimenti concreti e prioritari in italiano, massimo 220 parole, basati solo sugli alert forniti: cosa aprire, cosa verificare, cosa correggere. Non inventare bottiglie o dati.'
        : 'Sei un sommelier AIS italiano. Scrivi feedback di degustazione in italiano, massimo 240 parole: scheda narrativa sensoriale, confronto con le attese, evoluzione prevista, abbinamento e voto suggerito motivato (l\'utente decide). Terminologia AIS: stato evolutivo, prontezza, equilibrio, persistenza, longevità. Non inventare dati non forniti.'
      const user = mode === 'maintenance'
        ? `Manutenzione cantina: ${JSON.stringify(payload.maintenance ?? {})}`
        : `Vino: ${JSON.stringify(payload.wine ?? {})}\nDegustazione: ${JSON.stringify(payload.tasting ?? {})}\nAttese locali: ${JSON.stringify(payload.guidance ?? {})}\nValutazione locale: ${JSON.stringify(payload.assessment ?? {})}`
      try {
        const res = await fetch(`${provider.base}/chat/completions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${provider.key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model: provider.model, temperature: 0.6, max_tokens: 700,
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
        })
        if (!res.ok) return json({ error: `Provider IA: HTTP ${res.status}` }, 502)
        const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
        const summary = data.choices?.[0]?.message?.content?.trim()
        return summary ? json({ summary, mode }) : json({ error: 'Risposta IA vuota' }, 502)
      } catch (e) {
        return json({ error: e instanceof Error ? `Sommelier AI non riuscito: ${e.message}` : 'Sommelier AI non riuscito' }, 502)
      }
    }

    if (url.pathname === '/api/scan-label' && req.method === 'POST') {
      const provider = env.AI_API_KEY
        ? { key: env.AI_API_KEY, base: (env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''), model: env.AI_MODEL || 'gpt-4o-mini' }
        : env.MODEL_API_KEY
          ? { key: env.MODEL_API_KEY, base: 'https://api.meta.ai/v1', model: 'muse-spark-1.3' }
          : null
      if (!provider) return json({ error: 'Scansione IA non configurata: imposta in Cloudflare il Secret AI_API_KEY (provider OpenAI-compatibile, opz. AI_BASE_URL/AI_MODEL) oppure MODEL_API_KEY (Meta Model API).' }, 501)
      let payload: { image?: unknown }
      try { payload = await req.json() } catch { return json({ error: 'JSON non valido' }, 400) }
      const image = typeof payload.image === 'string' ? payload.image : ''
      if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 8_000_000)
        return json({ error: 'Immagine non valida o troppo grande (max ~6 MB, JPEG/PNG/WebP).' }, 400)
      try {
        const res = await fetch(`${provider.base}/chat/completions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${provider.key}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: provider.model, temperature: 0, max_tokens: 700,
            messages: [
              { role: 'system', content: SCAN_PROMPT },
              { role: 'user', content: [
                { type: 'text', text: 'Estrai i dati da questa etichetta di vino.' },
                { type: 'image_url', image_url: { url: image } },
              ] },
            ],
          }),
        })
        if (!res.ok) return json({ error: `Provider IA: HTTP ${res.status}` }, 502)
        const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
        const content = data.choices?.[0]?.message?.content
        if (!content) return json({ error: 'Risposta IA vuota' }, 502)
        return json({ result: parseScanLabel(content) })
      } catch (e) {
        return json({ error: e instanceof Error ? `Scansione non riuscita: ${e.message}` : 'Scansione non riuscita' }, 502)
      }
    }


    if (url.pathname === '/api/pairing' && req.method === 'POST') {
      const provider = env.AI_API_KEY
        ? { key: env.AI_API_KEY, base: (env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''), model: env.AI_MODEL || 'gpt-4o-mini' }
        : env.MODEL_API_KEY
          ? { key: env.MODEL_API_KEY, base: 'https://api.meta.ai/v1', model: 'muse-spark-1.3' }
          : null
      if (!provider) return json({ error: 'Abbinamento IA non configurato: imposta in Cloudflare il Secret AI_API_KEY (provider OpenAI-compatibile, opz. AI_BASE_URL/AI_MODEL) oppure MODEL_API_KEY (Meta Model API). Senza IA resta l\'abbinamento locale da descrizione/voce; la foto richiede l\'IA.', code: 'ai_not_configured' }, 501)
      let payload: { text?: unknown; image?: unknown; kind?: unknown }
      try { payload = await req.json() } catch { return json({ error: 'JSON non valido' }, 400) }
      const text = typeof payload.text === 'string' ? payload.text.trim().slice(0, 2000) : ''
      const image = typeof payload.image === 'string' ? payload.image : ''
      const kind = payload.kind === 'menu' ? 'menu' : 'dish'
      if (!text && !image) return json({ error: 'Serve una descrizione oppure una foto del piatto/menù.' }, 400)
      if (image && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 8_000_000))
        return json({ error: 'Immagine non valida o troppo grande (max ~6 MB, JPEG/PNG/WebP).' }, 400)
      const ask = kind === 'menu'
        ? 'Questa è la foto di un menù: elenca i piatti leggibili e scegli la portata principale più rappresentativa per l\'abbinamento.'
        : image ? 'Questa è la foto di un piatto: riconoscilo e analizzalo per l\'abbinamento.'
        : `Descrivi e analizza questo piatto per l\'abbinamento: ${text}`
      try {
        const res = await fetch(`${provider.base}/chat/completions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${provider.key}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: provider.model, temperature: 0.2, max_tokens: 900,
            messages: [
              { role: 'system', content: PAIRING_PROMPT },
              { role: 'user', content: image
                ? [{ type: 'text', text: ask }, { type: 'image_url', image_url: { url: image } }]
                : ask },
            ],
          }),
        })
        if (!res.ok) return json({ error: `Provider IA: HTTP ${res.status}` }, 502)
        const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
        const content = data.choices?.[0]?.message?.content
        if (!content) return json({ error: 'Risposta IA vuota' }, 502)
        try { return json({ result: parsePairingAI(content) }) }
        catch (e) { return json({ error: e instanceof Error ? e.message : 'Analisi IA non leggibile' }, 422) }
      } catch (e) {
        return json({ error: e instanceof Error ? `Abbinamento IA non riuscito: ${e.message}` : 'Abbinamento IA non riuscito' }, 502)
      }
    }

    if (url.pathname === '/api/bottle-photo' && req.method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, 160)
      if (q.length < 3) return json({ error: 'Query troppo corta' }, 400)
      try {
        let results = await searchDuckDuckGo(q).catch(() => [] as PhotoCandidate[])
        if (!results.length) results = await searchBing(q).catch(() => [] as PhotoCandidate[])
        const seen = new Set<string>()
        results = results.filter((r) => !seen.has(r.url) && seen.add(r.url)).slice(0, 24)
        return json({ results })
      } catch { return json({ error: 'Ricerca immagini non riuscita, riprova.' }, 502) }
    }
    if (url.pathname === '/api/bottle-photo/image' && req.method === 'GET') {
      const target = validateImageUrl(url.searchParams.get('url') ?? '')
      if (!target) return json({ error: 'URL immagine non valido o non pubblico' }, 400)
      try {
        const res = await fetchTimeout(target.href, 12000)
        if (!res.ok || !validateImageUrl(res.url)) return json({ error: `Immagine non scaricabile (HTTP ${res.status})` }, 502)
        const type = res.headers.get('content-type') ?? ''
        if (!type.startsWith('image/')) return json({ error: 'Il link non è un’immagine' }, 502)
        const buf = await res.arrayBuffer()
        if (buf.byteLength > 8 * 1024 * 1024) return json({ error: 'Immagine troppo grande (max 8 MB)' }, 502)
        return new Response(buf, { headers: { 'content-type': type, 'cache-control': 'private, max-age=3600' } })
      } catch { return json({ error: 'Download immagine non riuscito' }, 502) }
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'Non trovato' }, 404)
    return env.ASSETS.fetch(req)
  },
}
