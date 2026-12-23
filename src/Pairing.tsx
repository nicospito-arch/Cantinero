import { useEffect, useMemo, useRef, useState } from 'react'
import type { Wine } from './lib/types'
import {
  analyzeDishText, buildPairing, type DishAnalysis, type IdealWine, type PairingResult,
} from './lib/pairing'
import { MATURITY_META, maturityState, servingAdvice } from './lib/sommelier'
import { Icon } from './Icon'

/* Tipi minimi Web Speech API (come VoiceAdd). */
interface SpeechResult { isFinal: boolean; 0: { transcript: string } }
interface SpeechEvent { resultIndex: number; results: ArrayLike<SpeechResult> }
interface SpeechRecognitionLike {
  lang: string; interimResults: boolean; continuous: boolean
  onresult: ((e: SpeechEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void; stop: () => void
}
const RecognitionCtor = (): (new () => SpeechRecognitionLike) | null => {
  const w = window as unknown as Record<string, unknown>
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null
}

async function resizedDataUrl(file: File, max = 1600): Promise<string> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale))
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}

const IDEAS = ['Tagliata di manzo', 'Arrosticini', 'Sushi', 'Pasta al ragù', 'Formaggi stagionati', 'Aperitivo con salumi', 'Torta al cioccolato']

/**
 * Abbinamenti multimodale: descrizione, voce, foto piatto, foto menù.
 * Sempre due consigli: miglior vino da aprire in cantina (inventario reale)
 * e consiglio assoluto del sommelier, anche se non ce l'hai.
 */
export function Pairing({ wines, onOpen }: { wines: Wine[]; onOpen: (w: Wine) => void }) {
  const [text, setText] = useState('')
  const [preview, setPreview] = useState('')
  const [photoKind, setPhotoKind] = useState<'dish' | 'menu'>('dish')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState<PairingResult | null>(null)
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const recRef = useRef<SpeechRecognitionLike | null>(null)
  const speechSupported = useMemo(() => RecognitionCtor() !== null, [])
  useEffect(() => () => { recRef.current?.stop() }, [])

  const localResult = (dishText: string, note: string) =>
    setResult(buildPairing(analyzeDishText(dishText), wines, undefined, note))

  const askAI = async (payload: { text?: string; image?: string; kind: 'dish' | 'menu' }) => {
    const res = await fetch('/api/pairing', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    })
    const data = await res.json().catch(() => ({})) as {
      error?: string; code?: string
      result?: { analysis: DishAnalysis; ideal: IdealWine }
    }
    if (!res.ok || !data.result) {
      const err = new Error(data.error || 'Abbinamento IA non riuscito') as Error & { code?: string }
      err.code = data.code
      throw err
    }
    return data.result
  }

  const analyzeText = async (dishText: string) => {
    const t = dishText.trim()
    if (!t) return
    setBusy('Il sommelier sta pensando…'); setError('')
    try {
      const { analysis, ideal } = await askAI({ text: t, kind: 'dish' })
      setResult(buildPairing(analysis, wines, ideal, 'Analisi IA del piatto; scelta in cantina calcolata sul tuo inventario reale.'))
    } catch (e) {
      // Senza secret IA (o IA giù): fallback locale trasparente da testo/voce.
      const msg = e instanceof Error ? e.message : ''
      localResult(t, `Abbinamento locale (regole trasparenti): ${msg || 'IA non disponibile.'}`)
    } finally { setBusy('') }
  }

  const analyzePhoto = async (file: File | undefined, kind: 'dish' | 'menu') => {
    if (!file) return
    setPhotoKind(kind); setError(''); setBusy(kind === 'menu' ? 'Leggo il menù…' : 'Guardo il piatto…')
    try {
      const image = await resizedDataUrl(file)
      setPreview(image)
      const { analysis, ideal } = await askAI({ image, kind })
      setResult(buildPairing(analysis, wines, ideal,
        kind === 'menu'
          ? 'Menù letto dall’IA: consiglio sulla portata principale; tocca un altro piatto per cambiare.'
          : 'Piatto riconosciuto dall’IA; scelta in cantina calcolata sul tuo inventario reale.'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Analisi foto non riuscita')
    } finally { setBusy('') }
  }

  const chooseDish = (dish: string) => {
    setText(dish); setPreview('')
    localResult(dish, 'Piatto scelto dal menù: abbinamento ricalcolato localmente sul tuo inventario.')
  }

  const startVoice = () => {
    const Ctor = RecognitionCtor()
    if (!Ctor) return
    setError('')
    const rec = new Ctor()
    rec.lang = 'it-IT'; rec.interimResults = true; rec.continuous = false
    rec.onresult = (e) => {
      let fin = '', tmp = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) fin += e.results[i][0].transcript
        else tmp += e.results[i][0].transcript
      }
      if (fin) setText((t) => `${t} ${fin}`.trim())
      setInterim(tmp)
    }
    rec.onerror = (e) => {
      setListening(false); setInterim('')
      setError(e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'Microfono non autorizzato: consenti l’accesso, oppure descrivi il piatto nel campo qui sotto.'
        : 'Riconoscimento vocale non riuscito: descrivi il piatto nel campo qui sotto.')
    }
    rec.onend = () => { setListening(false); setInterim('') }
    recRef.current = rec
    try { rec.start(); setListening(true) } catch { setError('Microfono non avviabile: descrivi il piatto qui sotto.') }
  }

  const top = result?.cellar[0]
  const alternatives = result?.cellar.slice(1, 3) ?? []

  return (
    <section>
      <h2>Cosa apro con…</h2>
      <p className="muted">Descrivi il piatto, dillo a voce, oppure fotografa il piatto o il menù: ti consiglio la bottiglia da aprire dalla tua cantina e, a parte, il miglior vino in assoluto per quel piatto.</p>

      <label>Piatto o menù a parole
        <textarea rows={2} value={text} placeholder="Es. tagliata di manzo al rosmarino con patate arrosto"
          onChange={(e) => setText(e.target.value)} />
      </label>
      {interim && <p className="voice-interim" aria-live="polite">…{interim}</p>}
      <div className="row pairing-actions">
        <button className="primary" disabled={!!busy || !text.trim()} onClick={() => void analyzeText(text)}>
          Consigliami il vino
        </button>
        {speechSupported
          ? <button className={listening ? 'voice-mic listening' : ''} aria-pressed={listening}
              onClick={listening ? () => { recRef.current?.stop(); setListening(false) } : startVoice}>
              <Icon name="mic" /> {listening ? 'Sto ascoltando…' : 'Voce'}
            </button>
          : <span className="muted small">Voce non supportata da questo browser: scrivi il piatto qui sopra.</span>}
      </div>
      <div className="row pairing-actions">
        <label className="file-btn"><Icon name="camera" /> Foto del piatto
          <input type="file" accept="image/*" capture="environment" hidden
            onChange={(e) => void analyzePhoto(e.target.files?.[0], 'dish')} />
        </label>
        <label className="file-btn"><Icon name="camera" /> Foto del menù
          <input type="file" accept="image/*" capture="environment" hidden
            onChange={(e) => void analyzePhoto(e.target.files?.[0], 'menu')} />
        </label>
        <label className="file-btn">Galleria
          <input type="file" accept="image/*" hidden
            onChange={(e) => void analyzePhoto(e.target.files?.[0], photoKind)} />
        </label>
      </div>
      <div className="chips" style={{ marginTop: 10 }}>
        {IDEAS.map((i) => (
          <button key={i} type="button" className={text === i ? 'chip on' : 'chip'}
            onClick={() => { setText(i); void analyzeText(i) }}>{i}</button>
        ))}
      </div>

      {preview && <div className="scan-preview"><img src={preview} alt={photoKind === 'menu' ? 'Foto del menù' : 'Foto del piatto'} /></div>}
      {busy && <p className="banner" aria-live="polite">{busy}</p>}
      {error && <p className="banner error">{error}</p>}

      {result && (
        <div className="pairing-result">
          <p className="ais-note">
            <strong>{result.analysis.dish}</strong>
            {result.analysis.ingredients.length > 0 && <> · {result.analysis.ingredients.join(', ')}</>}
            {result.analysis.cooking && <> · {result.analysis.cooking}</>}
            {' '}· intensità {result.analysis.intensity}/5
            {result.analysis.source === 'ai' ? ' · letto dall’IA' : ' · analisi locale'}
          </p>
          {result.analysis.dishes.length > 1 && (
            <>
              <p className="muted small">Piatti nel menù — tocca per abbinare un’altra portata:</p>
              <div className="chips">
                {result.analysis.dishes.map((d) => (
                  <button key={d} type="button" className={d === result.analysis.dish ? 'chip on' : 'chip'}
                    onClick={() => chooseDish(d)}>{d}</button>
                ))}
              </div>
            </>
          )}

          <article className="pairing-card cellar-pick">
            <p className="hero-kicker">Da aprire dalla tua cantina</p>
            {top ? (
              <>
                <button className="pairing-wine" onClick={() => onOpen(top.wine)}>
                  {top.wine.photoUrl && <img src={top.wine.photoUrl} alt="" />}
                  <span>
                    <strong>{top.wine.name}{top.wine.vintage ? ` ${top.wine.vintage}` : ''}</strong>
                    <small>{[top.wine.producer, top.wine.denomination].filter(Boolean).join(' · ')}</small>
                    <small>{MATURITY_META[maturityState(top.wine)].label} · {top.wine.quantity} in cantina{top.wine.location ? ` · ${top.wine.location}` : ''}</small>
                  </span>
                </button>
                <p className="why">{top.why}. Servizio {servingAdvice(top.wine).temp}, decantazione {servingAdvice(top.wine).decant.toLowerCase()}.</p>
                {alternatives.length > 0 && (
                  <>
                    <p className="muted small">Alternative in cantina:</p>
                    {alternatives.map(({ wine, why }) => (
                      <button key={wine.id} className="pairing-alt" onClick={() => onOpen(wine)}>
                        <span><strong>{wine.name}{wine.vintage ? ` ${wine.vintage}` : ''}</strong>
                        <small>{MATURITY_META[maturityState(wine)].label} · {why}</small></span>
                      </button>
                    ))}
                  </>
                )}
              </>
            ) : (
              <p className="muted">Nessuna bottiglia disponibile in cantina per questo piatto: guarda il consiglio del sommelier qui sotto.</p>
            )}
          </article>

          <article className="pairing-card ideal-pick">
            <p className="hero-kicker">Consiglio del sommelier · il migliore in assoluto</p>
            <h3>{result.ideal.denomination}</h3>
            <p>{result.ideal.style}</p>
            <dl className="pairing-meta">
              <div><dt>Produttore tipo</dt><dd>{result.ideal.producerType}</dd></div>
              <div><dt>Annata ideale</dt><dd>{result.ideal.vintageIdeal}</dd></div>
              <div><dt>Fascia di prezzo</dt><dd>{result.ideal.priceBand}</dd></div>
            </dl>
            <p className="why">{result.ideal.why}</p>
            {result.idealInCellar && top
              ? <p className="banner">Buona notizia: ce l’hai già in cantina — è proprio {top.wine.name}{top.wine.vintage ? ` ${top.wine.vintage}` : ''}.</p>
              : <p className="muted small">Questo è il riferimento ideale anche se non ce l’hai: da cercare o mettere in wishlist.</p>}
          </article>

          {result.note && <p className="muted small">{result.note}</p>}
        </div>
      )}
    </section>
  )
}
