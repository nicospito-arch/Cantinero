import { useCallback, useEffect, useRef, useState } from 'react'
import { contentBounds, hasTransparentBorder, removeBackgroundPixels, type PhotoCandidate } from './lib/photo-core'
import { BULK_PHOTO_CONFIDENCE, bestPhotoCandidate, photoQueryForWine, winesMissingPhoto } from './lib/photo-bulk'
import { store } from './lib/store'
import type { Wine } from './lib/types'

async function blobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(blob)
  const scale = Math.min(1, 900 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale))
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c
}
function trimCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = source.getContext('2d')!
  const img = ctx.getImageData(0, 0, source.width, source.height)
  const b = contentBounds(img.data, source.width, source.height)
  if (!b) return source
  const out = document.createElement('canvas'); out.width = b.width; out.height = b.height
  out.getContext('2d')!.drawImage(source, b.x, b.y, b.width, b.height, 0, 0, b.width, b.height)
  return out
}
function cutout(source: HTMLCanvasElement, tolerance: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = source.width; c.height = source.height
  const ctx = c.getContext('2d')!; ctx.drawImage(source, 0, 0)
  const img = ctx.getImageData(0, 0, c.width, c.height)
  // Già scontornata bene: non riscontornare, ritaglia solo il trasparente in eccesso.
  if (hasTransparentBorder(img.data, c.width, c.height)) return trimCanvas(source)
  removeBackgroundPixels(img.data, c.width, c.height, tolerance)
  ctx.putImageData(img, 0, 0)
  return trimCanvas(c)
}
const isAlreadyCutout = (source: HTMLCanvasElement) => {
  const img = source.getContext('2d')!.getImageData(0, 0, source.width, source.height)
  return hasTransparentBorder(img.data, source.width, source.height)
}
const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) =>
  c.toBlob((b) => b ? resolve(b) : reject(new Error('Conversione PNG fallita')), 'image/png'))

async function fetchCandidates(query: string, signal?: AbortSignal): Promise<PhotoCandidate[]> {
  const res = await fetch(`/api/bottle-photo?q=${encodeURIComponent(query)}`, { signal })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Ricerca non riuscita')
  return Array.isArray(data.results) ? data.results : []
}
async function downloadCandidate(candidate: PhotoCandidate): Promise<HTMLCanvasElement> {
  const res = await fetch(`/api/bottle-photo/image?url=${encodeURIComponent(candidate.url)}`)
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || 'Download non riuscito') }
  return blobToCanvas(await res.blob())
}

export function PhotoFinder({ wine, onClose, onSaved }: { wine: Wine; onClose: () => void; onSaved: (w: Wine) => void }) {
  const [query, setQuery] = useState(() => photoQueryForWine(wine))
  const [candidates, setCandidates] = useState<PhotoCandidate[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [originalUrl, setOriginalUrl] = useState('')
  const [cutUrl, setCutUrl] = useState('')
  const [alreadyCutout, setAlreadyCutout] = useState(false)
  const [tolerance, setTolerance] = useState(18)
  const sourceRef = useRef<HTMLCanvasElement | null>(null)
  const cutRef = useRef<HTMLCanvasElement | null>(null)
  const requestRef = useRef(0)

  const search = useCallback(async (q: string, wineId: string) => {
    const request = ++requestRef.current
    setBusy('Cerco foto sul web…'); setError(''); setCandidates([])
    try {
      const results = await fetchCandidates(q)
      if (request !== requestRef.current || wineId !== wine.id) return
      setCandidates(results)
      if (!results.length) setError('Nessuna foto trovata: prova a modificare la ricerca.')
    } catch (e) {
      if (request === requestRef.current) setError(e instanceof Error ? e.message : 'Ricerca non riuscita')
    } finally { if (request === requestRef.current) setBusy('') }
  }, [wine.id])

  // Ogni apertura/cambio bottiglia riparte dai dati della bottiglia attuale:
  // niente query, candidati o anteprime ereditati dalla precedente.
  useEffect(() => {
    const q = photoQueryForWine(wine)
    setQuery(q); setCandidates([]); setOriginalUrl(''); setCutUrl(''); setAlreadyCutout(false)
    setTolerance(18); setError(''); sourceRef.current = null; cutRef.current = null
    void search(q, wine.id)
    return () => { requestRef.current++ }
  }, [wine, search])

  const applyTolerance = (tol: number) => {
    if (!sourceRef.current) return
    const cut = cutout(sourceRef.current, tol)
    cutRef.current = cut; setCutUrl(cut.toDataURL('image/png'))
  }
  const choose = async (cand: PhotoCandidate) => {
    setBusy('Scarico la foto…'); setError('')
    try {
      const canvas = await downloadCandidate(cand)
      const ready = isAlreadyCutout(canvas)
      sourceRef.current = canvas; setAlreadyCutout(ready)
      setOriginalUrl(canvas.toDataURL('image/png'))
      const cut = ready ? trimCanvas(canvas) : cutout(canvas, tolerance)
      cutRef.current = cut; setCutUrl(cut.toDataURL('image/png'))
    } catch (e) { setError(e instanceof Error ? e.message : 'Foto non utilizzabile, scegline un’altra.') }
    finally { setBusy('') }
  }
  const save = async (useCutout: boolean) => {
    const canvas = useCutout ? cutRef.current : sourceRef.current
    if (!canvas) return
    setBusy('Salvo la foto…'); setError('')
    try { onSaved(await store.saveWinePhoto(wine, await toBlob(canvas))); onClose() }
    catch (e) { setError(e instanceof Error ? e.message : 'Salvataggio non riuscito') }
    finally { setBusy('') }
  }

  return (
    <div className="sheet photo-sheet" role="dialog" aria-label={`Foto di ${wine.name}`}>
      <button className="close" onClick={onClose} aria-label="Chiudi">×</button>
      <h2>Foto bottiglia</h2>
      <p className="muted">{[wine.producer, wine.name, wine.vintage].filter(Boolean).join(' ')} — scegli tu la foto corretta{alreadyCutout ? ', è già scontornata' : ', poi la scontorno'}.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void search(query, wine.id) }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Ricerca foto" />
        <button className="primary" type="submit" disabled={!!busy}>Cerca</button>
      </form>
      {busy && <p className="banner">{busy}</p>}
      {error && <p className="banner error">{error}</p>}

      {!originalUrl && (
        <div className="photo-grid">
          {candidates.map((c) => (
            <button key={c.url} className="photo-candidate" onClick={() => void choose(c)} disabled={!!busy}>
              <img src={c.thumbnail || c.url} alt={c.title || 'Foto bottiglia candidata'} loading="lazy" />
              <small>{c.title || c.source}</small><small className="muted">{c.source}</small>
            </button>
          ))}
        </div>
      )}

      {originalUrl && (
        <>
          <div className="photo-compare">
            <figure><img src={originalUrl} alt="Foto originale" /><figcaption>Originale</figcaption></figure>
            <figure className="checker"><img src={cutUrl} alt="Foto scontornata" /><figcaption>{alreadyCutout ? 'Già scontornata' : 'Scontornata'}</figcaption></figure>
          </div>
          {alreadyCutout
            ? <p className="banner">Questa foto ha già i bordi trasparenti: la salvo così, senza riscontornarla.</p>
            : <>
              <label>Tolleranza scontorno: {tolerance}
                <input type="range" min="4" max="60" value={tolerance}
                  onChange={(e) => { const v = Number(e.target.value); setTolerance(v); applyTolerance(v) }} />
              </label>
              <p className="muted small">Lo scontorno funziona meglio su sfondo chiaro o uniforme. Se mangia etichetta o vetro, abbassa la tolleranza o salva l’originale.</p>
            </>}
          <div className="row">
            <button className="primary" disabled={!!busy} onClick={() => void save(true)}>{alreadyCutout ? 'Salva foto già scontornata' : 'Salva scontornata'}</button>
            {!alreadyCutout && <button disabled={!!busy} onClick={() => void save(false)}>Salva originale</button>}
            <button disabled={!!busy} onClick={() => { setOriginalUrl(''); setCutUrl(''); setAlreadyCutout(false) }}>← Altre foto</button>
          </div>
        </>
      )}
    </div>
  )
}

type BulkResult = { wine: Wine; status: 'applicata' | 'da-rivedere' | 'errore'; detail: string }

export function BulkPhotoCompleter({ wines, canEdit, onSaved, onReview }: {
  wines: Wine[]; canEdit: boolean; onSaved: (w: Wine) => void; onReview: (w: Wine) => void
}) {
  const missing = winesMissingPhoto(wines)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState('')
  const [results, setResults] = useState<BulkResult[]>([])
  const stopRef = useRef(false)

  const run = async () => {
    const queue = winesMissingPhoto(wines)
    stopRef.current = false; setRunning(true); setResults([])
    const done: BulkResult[] = []
    for (const [index, wine] of queue.entries()) {
      if (stopRef.current) break
      setProgress(`Foto ${index + 1} di ${queue.length}: ${[wine.producer, wine.name].filter(Boolean).join(' ')}…`)
      try {
        const candidates = await fetchCandidates(photoQueryForWine(wine))
        const best = bestPhotoCandidate(wine, candidates)
        if (!best || best.confidence < BULK_PHOTO_CONFIDENCE) {
          done.push({ wine, status: 'da-rivedere', detail: best ? `confidenza ${Math.round(best.confidence * 100)}% (${best.reason})` : 'nessuna foto trovata' })
        } else {
          const canvas = await downloadCandidate(best.candidate)
          const ready = isAlreadyCutout(canvas)
          const finalCanvas = ready ? trimCanvas(canvas) : cutout(canvas, 18)
          const saved = await store.saveWinePhoto(wine, await toBlob(finalCanvas))
          onSaved(saved)
          done.push({ wine: saved, status: 'applicata', detail: `confidenza ${Math.round(best.confidence * 100)}% · ${best.candidate.source}${ready ? ' · già scontornata, non riscontornata' : ' · scontornata'}` })
        }
      } catch (e) {
        done.push({ wine, status: 'errore', detail: e instanceof Error ? e.message : 'Errore imprevisto' })
      }
      setResults([...done])
    }
    setProgress(stopRef.current ? `Interrotto: ${done.length} di ${queue.length} bottiglie elaborate.` : `Completato: ${done.filter((r) => r.status === 'applicata').length} foto applicate, ${done.filter((r) => r.status !== 'applicata').length} da rivedere/errori.`)
    setRunning(false)
  }

  return (
    <>
      <h2>Foto bottiglie in blocco</h2>
      <p className="muted">{missing.length} referenze senza foto. Cerco per ciascuna con nome e produttore attuali e applico solo foto con confidenza almeno {Math.round(BULK_PHOTO_CONFIDENCE * 100)}%; le altre restano da rivedere. Non sovrascrivo mai foto esistenti.</p>
      <div className="row wrap">
        <button className="primary" disabled={!canEdit || running || !missing.length} onClick={() => void run()}>
          {running ? 'Completo le foto…' : `Completa foto mancanti (${missing.length})`}
        </button>
        {running && <button onClick={() => { stopRef.current = true }}>Stop</button>}
      </div>
      {progress && <p className="banner" aria-live="polite">{progress}</p>}
      {results.map((r) => (
        <div className="card static" key={r.wine.id}>
          <span className="card-main">
            <strong>{[r.wine.producer, r.wine.name, r.wine.vintage].filter(Boolean).join(' ')}</strong>
            <small>{r.status === 'applicata' ? '✓ Foto applicata' : r.status === 'da-rivedere' ? 'Da rivedere' : 'Errore'} · {r.detail}</small>
          </span>
          {r.status !== 'applicata' && <button onClick={() => onReview(r.wine)}>Trova foto</button>}
        </div>
      ))}
    </>
  )
}
