/**
 * Worker Cantinero: serve la SPA (static assets) e le API Sommelier AI.
 * In produzione usa Workers AI tramite binding `AI`, quindi senza chiavi da
 * trasferire. Un provider esterno resta possibile solo tramite Secret
 * Cloudflare (`AI_API_KEY` oppure `MODEL_API_KEY`), mai dal client.
 */
import { parseBraveImageResults, validateImageUrl, type PhotoCandidate } from './lib/photo-core'
import { handleAlexa } from './lib/alexa'
import { parseScanLabel, SCAN_PROMPT } from './lib/scan-label'
import { parsePairingAI, PAIRING_PROMPT } from './lib/pairing'
import { CANDIDATES_PROMPT, candidateQuery, fallbackWineCandidates, parseWineCandidates, type WineCandidate } from './lib/wine-candidates'
import type { ScanLabelResult } from './lib/scan-label'
import { hasAIProvider, runChatAI, type AIEnv } from './lib/ai-provider'

interface Env extends AIEnv {
  ASSETS: { fetch: (req: Request) => Promise<Response> }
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
  try { return await fetch(url, { headers: { 'user-agent': UA, accept: '*/*', 'accept-language': 'it-IT,it;q=0.9,en;q=0.6' }, signal: c.signal, redirect: 'follow' }) }
  finally { clearTimeout(t) }
}
async function searchBrave(q: string): Promise<PhotoCandidate[]> {
  const res = await fetchTimeout(`https://search.brave.com/images?q=${encodeURIComponent(q)}&source=web`, 12000)
  if (!res.ok) return []
  return parseBraveImageResults(await res.text())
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

async function searchBottlePhotos(q: string): Promise<PhotoCandidate[]> {
  let results = await searchBrave(q).catch(() => [] as PhotoCandidate[])
  if (!results.length) results = await searchDuckDuckGo(q).catch(() => [] as PhotoCandidate[])
  if (!results.length) results = await searchBing(q).catch(() => [] as PhotoCandidate[])
  const seen = new Set<string>()
  return results.filter((r) => !seen.has(r.url) && seen.add(r.url)).slice(0, 24)
}

async function buildWineCandidates(
  env: Env,
  query: string,
  scan?: ScanLabelResult | null,
): Promise<WineCandidate[]> {
  const cleanQuery = query.trim().slice(0, 180)
  if (cleanQuery.length < 3) return scan ? fallbackWineCandidates([], scan) : []
  let photos = await searchBottlePhotos(`${cleanQuery} bottiglia vino`)
  if (photos.length < 8 && scan?.denomination && !cleanQuery.toLowerCase().includes(scan.denomination.toLowerCase())) {
    const extra = await searchBottlePhotos(`${scan.denomination} bottiglia vino`)
    const seen = new Set(photos.map((p) => p.url))
    photos = [...photos, ...extra.filter((p) => !seen.has(p.url))].slice(0, 24)
  }
  if (!hasAIProvider(env) || !photos.length) return fallbackWineCandidates(photos, scan, cleanQuery)
  try {
    const titles = photos.map((photo, index) => ({ index, title: photo.title, source: photo.source }))
    const content = await runChatAI(env, [
      { role: 'system', content: CANDIDATES_PROMPT },
      { role: 'user', content: JSON.stringify({ query: cleanQuery, label: scan ?? null, webResults: titles }) },
    ], { temperature: 0, maxTokens: 1000 })
    const candidates = parseWineCandidates(content, photos, scan)
    return candidates.length ? candidates : fallbackWineCandidates(photos, scan, cleanQuery)
  } catch {
    return fallbackWineCandidates(photos, scan, cleanQuery)
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === '/api/alexa' && req.method === 'POST') return handleAlexa(req, env)
    if (url.pathname === '/api/sommelier' && req.method === 'POST') {
      if (!hasAIProvider(env)) return json({ error: 'IA non configurata: binding Workers AI assente e nessun Secret provider. Resta il sommelier locale.' }, 501)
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
        const summary = await runChatAI(env, [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ], { temperature: 0.6, maxTokens: 700 })
        return json({ summary, mode })
      } catch (e) {
        return json({ error: e instanceof Error ? `Sommelier AI non riuscito: ${e.message}` : 'Sommelier AI non riuscito' }, 502)
      }
    }

    if (url.pathname === '/api/scan-label' && req.method === 'POST') {
      if (!hasAIProvider(env)) return json({ error: 'Scansione IA non configurata: binding Workers AI assente e nessun Secret provider.' }, 501)
      let payload: { image?: unknown; includeCandidates?: unknown }
      try { payload = await req.json() } catch { return json({ error: 'JSON non valido' }, 400) }
      const image = typeof payload.image === 'string' ? payload.image : ''
      if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 8_000_000)
        return json({ error: 'Immagine non valida o troppo grande (max ~6 MB, JPEG/PNG/WebP).' }, 400)
      try {
        const content = await runChatAI(env, [
          { role: 'system', content: SCAN_PROMPT },
          { role: 'user', content: [
            { type: 'text', text: 'Estrai i dati da questa etichetta di vino.' },
            { type: 'image_url', image_url: { url: image } },
          ] },
        ], { temperature: 0, maxTokens: 700 })
        const result = parseScanLabel(content)
        const query = candidateQuery(result)
        const candidates = payload.includeCandidates === false ? [] : await buildWineCandidates(env, query, result)
        return json({ result, query, candidates })
      } catch (e) {
        return json({ error: e instanceof Error ? `Scansione non riuscita: ${e.message}` : 'Scansione non riuscita' }, 502)
      }
    }


    if (url.pathname === '/api/pairing' && req.method === 'POST') {
      if (!hasAIProvider(env)) return json({ error: 'Abbinamento IA non configurato: binding Workers AI assente e nessun Secret provider. Senza IA resta l\'abbinamento locale da descrizione/voce; la foto richiede l\'IA.', code: 'ai_not_configured' }, 501)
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
        const content = await runChatAI(env, [
          { role: 'system', content: PAIRING_PROMPT },
          { role: 'user', content: image
            ? [{ type: 'text', text: ask }, { type: 'image_url', image_url: { url: image } }]
            : ask },
        ], { temperature: 0.2, maxTokens: 900 })
        try { return json({ result: parsePairingAI(content) }) }
        catch (e) { return json({ error: e instanceof Error ? e.message : 'Analisi IA non leggibile' }, 422) }
      } catch (e) {
        return json({ error: e instanceof Error ? `Abbinamento IA non riuscito: ${e.message}` : 'Abbinamento IA non riuscito' }, 502)
      }
    }

    if (url.pathname === '/api/wine-candidates' && req.method === 'POST') {
      let payload: { query?: unknown }
      try { payload = await req.json() } catch { return json({ error: 'JSON non valido' }, 400) }
      const query = typeof payload.query === 'string' ? payload.query.trim().slice(0, 180) : ''
      if (query.length < 3) return json({ error: 'Scrivi almeno produttore o nome del vino.' }, 400)
      try {
        const candidates = await buildWineCandidates(env, query, null)
        return json({ query, candidates })
      } catch {
        return json({ error: 'Ricerca candidati non riuscita, riprova.' }, 502)
      }
    }

    if (url.pathname === '/api/bottle-photo' && req.method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, 160)
      if (q.length < 3) return json({ error: 'Query troppo corta' }, 400)
      try {
        const results = await searchBottlePhotos(q)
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
