import { useRef, useState } from 'react'
import { Icon } from './Icon'
import { contentBounds, removeBackgroundPixels } from './lib/photo-core'
import type { ScanLabelResult } from './lib/scan-label'

export interface ScanDraft { result: ScanLabelResult; photo: Blob | null; preview: string }

type PhotoMode = 'cutout' | 'original' | 'none'

async function resized(file: File, max: number): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale))
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c
}
const blob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((res, rej) =>
  c.toBlob((b) => b ? res(b) : rej(new Error('Conversione immagine fallita')), type, q))

function scaledCanvas(source: HTMLCanvasElement, max: number): HTMLCanvasElement {
  const scale = Math.min(1, max / Math.max(source.width, source.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(source.width * scale)); c.height = Math.max(1, Math.round(source.height * scale))
  c.getContext('2d')!.drawImage(source, 0, 0, c.width, c.height)
  return c
}

function cutout(source: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = source.width; c.height = source.height
  const ctx = c.getContext('2d')!; ctx.drawImage(source, 0, 0)
  const img = ctx.getImageData(0, 0, c.width, c.height)
  removeBackgroundPixels(img.data, c.width, c.height, 18)
  ctx.putImageData(img, 0, 0)
  const b = contentBounds(img.data, c.width, c.height)
  if (!b) return c
  const out = document.createElement('canvas'); out.width = b.width; out.height = b.height
  out.getContext('2d')!.drawImage(c, b.x, b.y, b.width, b.height, 0, 0, b.width, b.height)
  return out
}

const PHOTO_MODES: { id: PhotoMode; label: string; hint: string }[] = [
  { id: 'cutout', label: 'Scontornata', hint: 'Bottiglia pulita, senza sfondo: è la foto che vedrai in cantina.' },
  { id: 'original', label: 'Originale', hint: 'Salva la foto così com’è, con il suo sfondo.' },
  { id: 'none', label: 'Nessuna', hint: 'Identifica soltanto l’etichetta, senza salvare la foto.' },
]

export function LabelScanner({ onClose, onResult }: { onClose: () => void; onResult: (d: ScanDraft) => void }) {
  const [preview, setPreview] = useState('')
  const [cutoutPreview, setCutoutPreview] = useState('')
  const [photoMode, setPhotoMode] = useState<PhotoMode>('cutout')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const photoRef = useRef<HTMLCanvasElement | null>(null)
  const cutoutRef = useRef<HTMLCanvasElement | null>(null)

  const pick = async (file: File | undefined) => {
    if (!file) return
    setError(''); setBusy('Preparo la foto…')
    try {
      const canvas = await resized(file, 1600)
      const photo = scaledCanvas(canvas, 900)
      const cut = cutout(photo)
      canvasRef.current = canvas
      photoRef.current = photo
      cutoutRef.current = cut
      setPreview(canvas.toDataURL('image/jpeg', 0.85))
      setCutoutPreview(cut.toDataURL('image/png'))
      setPhotoMode('cutout')
    } catch { setError('Foto non leggibile: riprova con un’altra immagine.') }
    finally { setBusy('') }
  }

  const scan = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    setBusy('Leggo l’etichetta con l’IA…'); setError('')
    try {
      const image = canvas.toDataURL('image/jpeg', 0.85)
      const res = await fetch('/api/scan-label', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Scansione non riuscita')
      let photo: Blob | null = null
      if (photoMode === 'cutout' && cutoutRef.current) photo = await blob(cutoutRef.current, 'image/png')
      else if (photoMode === 'original' && photoRef.current) photo = await blob(photoRef.current, 'image/png')
      onResult({ result: data.result as ScanLabelResult, photo, preview })
    } catch (e) { setError(e instanceof Error ? e.message : 'Scansione non riuscita') }
    finally { setBusy('') }
  }

  const shownPreview = photoMode === 'cutout' && cutoutPreview ? cutoutPreview : preview
  const activeHint = PHOTO_MODES.find((m) => m.id === photoMode)?.hint

  return (
    <div className="sheet scan-sheet" role="dialog" aria-label="Scansiona etichetta">
      <button className="close" onClick={onClose} aria-label="Chiudi">×</button>
      <p className="hero-kicker">Aggiungi bottiglia · Passo 1 di 2</p>
      <h2>Scansiona l’etichetta</h2>
      <p className="muted scan-intro">Inquadra tutta la bottiglia, con l’etichetta frontale e ben illuminata. Poi controlli tu i dati prima di salvare.</p>

      {!preview ? (
        <>
          <div className="scan-viewfinder" aria-hidden>
            <span className="scan-corner tl" /><span className="scan-corner tr" />
            <span className="scan-corner bl" /><span className="scan-corner br" />
            <span className="scan-bottle"><Icon name="bottle" /></span>
            <p>Etichetta al centro</p>
          </div>
          <ul className="scan-tips">
            <li>Frontale</li><li>Buona luce</li><li>Senza riflessi</li>
          </ul>
        </>
      ) : (
        <>
          <div className={`scan-stage ${photoMode === 'cutout' ? 'is-cutout' : ''}`}>
            <img src={shownPreview} alt={photoMode === 'cutout' ? 'Anteprima bottiglia scontornata' : 'Anteprima etichetta'} />
            <span className="scan-stage-badge">{photoMode === 'cutout' ? 'Scontornata' : photoMode === 'original' ? 'Originale' : 'Solo identificazione'}</span>
            {busy && <div className="scan-busy" role="status"><span className="spinner" aria-hidden />{busy}</div>}
          </div>

          <div className="scan-photo-choice">
            <div>
              <strong>Foto della bottiglia</strong>
              <p>{activeHint}</p>
            </div>
            <div className="segmented" role="radiogroup" aria-label="Foto da salvare">
              {PHOTO_MODES.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  role="radio"
                  aria-checked={photoMode === mode.id}
                  className={photoMode === mode.id ? 'on' : ''}
                  onClick={() => setPhotoMode(mode.id)}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      <div className="scan-actions">
        <label className="file-btn primary"><Icon name="camera" />{preview ? 'Rifai la foto' : 'Fotocamera'}
          <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        <label className="file-btn">Galleria
          <input type="file" accept="image/*" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
        </label>
      </div>

      {!preview && busy && <p className="banner" role="status">{busy}</p>}
      {error && <p className="banner error">{error}</p>}
      {preview && (
        <div className="scan-footer">
          <button className="primary big" disabled={!!busy} onClick={() => void scan()}>
            {busy ? 'Identificazione in corso…' : 'Identifica bottiglia'}
          </button>
          <p>Passo 2: verifichi nome, produttore e annata.</p>
        </div>
      )}
    </div>
  )
}
