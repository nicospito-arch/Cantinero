import { useEffect, useMemo, useRef, useState } from 'react'
import { parseVoiceAdd, type VoiceDraft } from './lib/voice-add'
import type { WineType } from './lib/types'

/* Tipi minimi Web Speech API (non ancora in lib.dom di TypeScript). */
interface SpeechResult { isFinal: boolean; 0: { transcript: string } }
interface SpeechEvent { resultIndex: number; results: ArrayLike<SpeechResult> }
interface SpeechErrorEvent { error: string }
interface SpeechRecognitionLike {
  lang: string; interimResults: boolean; continuous: boolean
  onresult: ((e: SpeechEvent) => void) | null
  onerror: ((e: SpeechErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void; stop: () => void
}
const RecognitionCtor = (): (new () => SpeechRecognitionLike) | null => {
  const w = window as unknown as Record<string, unknown>
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null
}

const TYPE_LABEL: Record<WineType, string> = { rosso: 'Rosso', bianco: 'Bianco', rosato: 'Rosato', spumante: 'Spumante', dolce: 'Dolce', altro: 'Altro' }
const EXAMPLES = [
  'Aggiungi Barolo 2019 cantina Fontanafredda due bottiglie',
  'Metti in cantina Ribolla Gialla Villa Folini 2023',
  'Aggiungi un magnum di Amarone 2018 pagata 45 euro posto 12',
]

export function VoiceAdd({ onClose, onConfirm }: { onClose: () => void; onConfirm: (d: VoiceDraft) => void }) {
  const supported = useMemo(() => RecognitionCtor() !== null, [])
  const [text, setText] = useState('')
  const [interim, setInterim] = useState('')
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const recRef = useRef<SpeechRecognitionLike | null>(null)
  const draft = useMemo(() => parseVoiceAdd(text), [text])
  const [edit, setEdit] = useState<VoiceDraft | null>(null)
  const shown = edit ?? draft

  useEffect(() => () => { recRef.current?.stop() }, [])

  const start = () => {
    const Ctor = RecognitionCtor()
    if (!Ctor) return
    setError(''); setEdit(null)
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
        ? 'Microfono non autorizzato: consenti l’accesso al microfono, oppure scrivi/detta nel campo qui sotto.'
        : e.error === 'no-speech' ? 'Non ho sentito nulla: riprova più vicino al microfono.'
        : 'Riconoscimento vocale non riuscito: puoi scrivere la frase nel campo qui sotto.')
    }
    rec.onend = () => { setListening(false); setInterim('') }
    recRef.current = rec
    try { rec.start(); setListening(true) } catch { setError('Microfono non avviabile in questo browser: scrivi la frase qui sotto.') }
  }
  const stop = () => { recRef.current?.stop(); setListening(false) }

  const set = (patch: Partial<VoiceDraft>) => setEdit({ ...shown, ...patch })
  const conf = (k: string) => shown.confidence[k] != null
    ? <span className="voice-conf">{Math.round(shown.confidence[k] * 100)}%</span> : null

  return (
    <div className="sheet voice-sheet" role="dialog" aria-label="Aggiungi bottiglia con la voce">
      <button className="close" onClick={() => { stop(); onClose() }} aria-label="Chiudi">×</button>
      <h2>🎙️ Aggiungi con la voce</h2>
      <p className="muted">Di’ vino, cantina, anno e quantità: per esempio «{EXAMPLES[0]}».</p>

      {supported ? (
        <button className={`primary big voice-mic ${listening ? 'listening' : ''}`} onClick={listening ? stop : start} aria-pressed={listening}>
          {listening ? '⏹ Sto ascoltando… tocca per fermare' : '🎙️ Tocca e parla'}
        </button>
      ) : (
        <p className="banner">Questo browser non supporta il riconoscimento vocale (Web Speech API): scrivi o incolla la frase qui sotto, il parser è lo stesso. Su Android/Chrome e desktop Chrome/Edge il microfono funziona; su iPhone Safari in genere no.</p>
      )}
      {error && <p className="banner error">{error}</p>}
      {interim && <p className="voice-interim" aria-live="polite">…{interim}</p>}

      <label>Frase {supported ? '(trascrizione, modificabile)' : ''}
        <textarea rows={2} value={text} placeholder={EXAMPLES[1]}
          onChange={(e) => { setText(e.target.value); setEdit(null) }} />
      </label>
      <div className="chips">
        {EXAMPLES.map((ex) => <button key={ex} className="chip" onClick={() => { setText(ex); setEdit(null) }}>{ex}</button>)}
      </div>

      {text.trim() && (
        <>
          <h3 className="group-title">Anteprima · confidenza {Math.round(shown.overall * 100)}%</h3>
          {shown.clarification && <p className="banner error">{shown.clarification}</p>}
          <label>Nome * {conf('name')}<input value={shown.name} onChange={(e) => set({ name: e.target.value, clarification: e.target.value ? null : shown.clarification })} placeholder="Es. Barolo" /></label>
          <div className="grid2">
            <label>Cantina / produttore {conf('producer')}<input value={shown.producer} onChange={(e) => set({ producer: e.target.value })} /></label>
            <label>Annata {conf('vintage')}<input type="number" value={shown.vintage ?? ''} onChange={(e) => set({ vintage: e.target.value ? Number(e.target.value) : null })} /></label>
            <label>Quantità {conf('quantity')}<input type="number" min="1" value={shown.quantity} onChange={(e) => set({ quantity: Math.max(1, Number(e.target.value) || 1) })} /></label>
            <label>Tipologia {conf('type')}
              <select value={shown.type ?? ''} onChange={(e) => set({ type: (e.target.value || null) as WineType | null })}>
                <option value="">Da definire</option>
                {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select></label>
            <label>Denominazione {conf('denomination')}<input value={shown.denomination} onChange={(e) => set({ denomination: e.target.value })} /></label>
            <label>Formato ml {conf('formatMl')}<input type="number" value={shown.formatMl ?? ''} placeholder="750" onChange={(e) => set({ formatMl: e.target.value ? Number(e.target.value) : null })} /></label>
            <label>Prezzo pagato € {conf('purchasePriceCents')}
              <input inputMode="decimal" value={shown.purchasePriceCents != null ? shown.purchasePriceCents / 100 : ''}
                onChange={(e) => set({ purchasePriceCents: e.target.value ? Math.round(Number(e.target.value.replace(',', '.')) * 100) : null })} /></label>
            <label>Posizione {conf('location')}<input value={shown.location} placeholder="Posto 12" onChange={(e) => set({ location: e.target.value })} /></label>
          </div>
          <button className="primary big" disabled={!shown.name.trim()} onClick={() => onConfirm(shown)}>
            Conferma e completa la scheda
          </button>
          <p className="muted small">Niente viene salvato finché non confermi nella scheda bottiglia.</p>
        </>
      )}
    </div>
  )
}
