import { useCallback, useEffect, useRef, useState } from 'react'
import { contentBounds, removeBackgroundPixels, type PhotoCandidate } from './lib/photo-core'
import { store } from './lib/store'
import type { Wine } from './lib/types'

async function blobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(blob)
  const scale = Math.min(1, 900 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c
}
function cutout(source: HTMLCanvasElement, tolerance: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = source.width; c.height = source.height
  const ctx = c.getContext('2d')!; ctx.drawImage(source, 0, 0)
  const img = ctx.getImageData(0, 0, c.width, c.height)
  removeBackgroundPixels(img.data, c.width, c.height, tolerance)
  ctx.putImageData(img, 0, 0)
  const b = contentBounds(img.data, c.width, c.height)
  if (!b) return c
  const out = document.createElement('canvas'); out.width = b.width; out.height = b.height
  out.getContext('2d')!.drawImage(c, b.x, b.y, b.width, b.height, 0, 0, b.width, b.height)
  return out
}
const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) =>
  c.toBlob((b) => b ? resolve(b) : reject(new Error('Conversione PNG fallita')), 'image/png'))

export function PhotoFinder({ wine, onClose, onSaved }: { wine: Wine; onClose: () => void; onSaved: (w: Wine) => void }) {
  const query0 = [wine.producer, wine.name, wine.vintage, 'bottiglia vino'].filter(Boolean).join(' ')
  const [query, setQuery] = useState(query0)
  const [candidates, setCandidates] = useState<PhotoCandidate[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [originalUrl, setOriginalUrl] = useState('')
  const [cutUrl, setCutUrl] = useState('')
  const [tolerance, setTolerance] = useState(18)
  const sourceRef = useRef<HTMLCanvasElement | null>(null)
  const cutRef = useRef<HTMLCanvasElement | null>(null)

  const search = useCallback(async (q: string) => {
    setBusy('Cerco foto sul web…'); setError('')
    try {
      const res = await fetch(`/api/bottle-photo?q=${encodeURIComponent(q)}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Ricerca non riuscita')
      setCandidates(data.results ?? [])
      if (!data.results?.length) setError('Nessuna foto trovata: prova a modificare la ricerca.')
    } catch (e) { setError(e instanceof Error ? e.message : 'Ricerca non riuscita') }
    finally { setBusy('') }
  }, [])
  useEffect(() => { void search(query0) }, [search, query0])

  const applyTolerance = (tol: number) => {
    if (!sourceRef.current) return
    const cut = cutout(sourceRef.current, tol)
    cutRef.current = cut; setCutUrl(cut.toDataURL('image/png'))
  }
  const choose = async (cand: PhotoCandidate) => {
    setBusy('Scarico e scontorno la foto…'); setError('')
    try {
      const res = await fetch(`/api/bottle-photo/image?url=${encodeURIComponent(cand.url)}`)
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || 'Download non riuscito') }
      const canvas = await blobToCanvas(await res.blob())
      sourceRef.current = canvas
      setOriginalUrl(canvas.toDataURL('image/png'))
      applyTolerance(tolerance)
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
      <h2>📸 Foto bottiglia</h2>
      <p className="muted">{wine.name}{wine.vintage ? ` ${wine.vintage}` : ''} — scegli tu la foto corretta, poi la scontorno.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void search(query) }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Ricerca foto" />
        <button className="primary" type="submit" disabled={!!busy}>Cerca</button>
      </form>
      {busy && <p className="banner">{busy}</p>}
      {error && <p className="banner error">{error}</p>}

      {!originalUrl && (
        <div className="photo-grid">
          {candidates.map((c) => (
            <button key={c.url} className="photo-candidate" onClick={() => choose(c)} disabled={!!busy}>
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
            <figure className="checker"><img src={cutUrl} alt="Foto scontornata" /><figcaption>Scontornata</figcaption></figure>
          </div>
          <label>Tolleranza scontorno: {tolerance}
            <input type="range" min="4" max="60" value={tolerance}
              onChange={(e) => { const v = Number(e.target.value); setTolerance(v); applyTolerance(v) }} />
          </label>
          <p className="muted small">Lo scontorno funziona meglio su sfondo chiaro o uniforme. Se mangia etichetta o vetro, abbassa la tolleranza o salva l’originale.</p>
          <div className="row">
            <button className="primary" disabled={!!busy} onClick={() => save(true)}>Salva scontornata</button>
            <button disabled={!!busy} onClick={() => save(false)}>Salva originale</button>
            <button disabled={!!busy} onClick={() => { setOriginalUrl(''); setCutUrl('') }}>← Altre foto</button>
          </div>
        </>
      )}
    </div>
  )
}
