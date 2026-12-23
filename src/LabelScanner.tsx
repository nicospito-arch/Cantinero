import { useRef, useState } from 'react'
import { contentBounds, removeBackgroundPixels } from './lib/photo-core'
import type { ScanLabelResult } from './lib/scan-label'

export interface ScanDraft { result: ScanLabelResult; photo: Blob | null; preview: string }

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

export function LabelScanner({ onClose, onResult }: { onClose: () => void; onResult: (d: ScanDraft) => void }) {
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [savePhoto, setSavePhoto] = useState(true)
  const [doCutout, setDoCutout] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const pick = async (file: File | undefined) => {
    if (!file) return
    setError(''); setBusy('Preparo la foto…')
    try {
      const canvas = await resized(file, 1600)
      canvasRef.current = canvas
      setPreview(canvas.toDataURL('image/jpeg', 0.85))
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
      if (savePhoto) {
        const small = await resized(new File([await blob(canvas, 'image/jpeg', 0.9)], 'label.jpg', { type: 'image/jpeg' }), 900)
        photo = await blob(doCutout ? cutout(small) : small, 'image/png')
      }
      onResult({ result: data.result as ScanLabelResult, photo, preview })
    } catch (e) { setError(e instanceof Error ? e.message : 'Scansione non riuscita') }
    finally { setBusy('') }
  }

  return (
    <div className="sheet" role="dialog" aria-label="Scansiona etichetta">
      <button className="close" onClick={onClose} aria-label="Chiudi">×</button>
      <h2>📷 Scansiona etichetta</h2>
      <p className="muted">Fotografa l’etichetta frontale, dritta e ben illuminata. L’IA precompila la scheda: controlli e correggi tu prima di salvare.</p>
      <div className="row">
        <label className="file-btn primary">📷 Fotocamera
          <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
        <label className="file-btn">🖼️ Galleria
          <input type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
      </div>
      {preview && <div className="scan-preview"><img src={preview} alt="Anteprima etichetta" /></div>}
      {preview && <>
        <label className="check"><input type="checkbox" checked={savePhoto} onChange={(e) => setSavePhoto(e.target.checked)} /> Salva questa foto come foto bottiglia</label>
        {savePhoto && <label className="check"><input type="checkbox" checked={doCutout} onChange={(e) => setDoCutout(e.target.checked)} /> Scontornala (meglio su sfondo uniforme)</label>}
      </>}
      {busy && <p className="banner">{busy}</p>}
      {error && <p className="banner error">{error}</p>}
      {preview && <button className="primary big" disabled={!!busy} onClick={() => void scan()}>✨ Identifica bottiglia</button>}
    </div>
  )
}
