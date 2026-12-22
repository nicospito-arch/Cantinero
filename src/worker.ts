/**
 * Worker Cantinero: serve la SPA (static assets) e l'API opzionale Sommelier AI.
 * La chiave IA vive SOLO come secret Cloudflare (AI_API_KEY), mai nel client.
 * Senza secret l'API risponde 501 e il client usa il narratore locale.
 * Provider: endpoint OpenAI-compatibile configurabile con AI_BASE_URL / AI_MODEL.
 */
interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> }
  AI_API_KEY?: string
  AI_BASE_URL?: string
  AI_MODEL?: string
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === '/api/sommelier' && req.method === 'POST') {
      if (!env.AI_API_KEY) return json({ error: 'IA non configurata: usa il sommelier locale.' }, 501)
      let payload: { wine?: unknown; tasting?: unknown }
      try { payload = await req.json() } catch { return json({ error: 'JSON non valido' }, 400) }
      const base = (env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '')
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${env.AI_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: env.AI_MODEL || 'gpt-4o-mini',
          temperature: 0.7,
          max_tokens: 500,
          messages: [
            { role: 'system', content: 'Sei un sommelier AIS italiano. Scrivi una scheda di degustazione narrativa, precisa e sensoriale, in italiano, massimo 180 parole. Usa terminologia AIS: stato evolutivo, prontezza, equilibrio, persistenza, longevità. Non inventare dati non forniti.' },
            { role: 'user', content: `Vino: ${JSON.stringify(payload.wine ?? {})}\nDegustazione: ${JSON.stringify(payload.tasting ?? {})}` },
          ],
        }),
      })
      if (!res.ok) return json({ error: `Provider IA: HTTP ${res.status}` }, 502)
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
      const summary = data.choices?.[0]?.message?.content?.trim()
      return summary ? json({ summary }) : json({ error: 'Risposta IA vuota' }, 502)
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'Non trovato' }, 404)
    return env.ASSETS.fetch(req)
  },
}
