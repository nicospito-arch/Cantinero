import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { contentBounds, hasTransparentBorder, removeBackgroundPixels } from './lib/photo-core'
import { matchPhotoChain, scanPhotoPreview, scanPhotoSource, type ScanLabelResult, type ScanPhotoMode } from './lib/scan-label'
import { exactCandidate, mergeCandidateIntoScan, type WineCandidate } from './lib/wine-candidates'
import { mergeCatalogAndWebCandidates } from './lib/wine-catalog'
import { store } from './lib/store'

export interface ScanDraft { result: ScanLabelResult; photo: Blob | null; preview: string; catalog?: WineCandidate | null; photoFromCatalog?: boolean }

type Phase = 'camera' | 'identifying' | 'candidates' | 'review'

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
  // Foto web già scontornata: non riscontornare, ritaglia solo il trasparente.
  if (!hasTransparentBorder(img.data, c.width, c.height)) removeBackgroundPixels(img.data, c.width, c.height, 18)
  ctx.putImageData(img, 0, 0)
  const b = contentBounds(img.data, c.width, c.height)
  if (!b) return c
  const out = document.createElement('canvas'); out.width = b.width; out.height = b.height
  out.getContext('2d')!.drawImage(c, b.x, b.y, b.width, b.height, 0, 0, b.width, b.height)
  return out
}

async function canvasFromBlob(source: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(source)
  const scale = Math.min(1, 900 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale))
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c
}

const PHOTO_MODES: { id: ScanPhotoMode; label: string }[] = [
  { id: 'cutout', label: 'Scontornata' },
  { id: 'original', label: 'Originale' },
  { id: 'none', label: 'Nessuna' },
]

function blankScan(query: string): ScanLabelResult {
  return {
    name: query.trim() || null, producer: null, vintage: null, type: 'rosso', region: null,
    denomination: null, grapes: null, alcohol: null, formatMl: 750, confidence: 0.4,
    notes: 'Aggiunta manuale da ricerca.', uncertainFields: ['producer', 'vintage', 'denomination', 'region'],
  }
}

export function LabelScanner({ onClose, onResult }: { onClose: () => void; onResult: (d: ScanDraft) => void }) {
  const [phase, setPhase] = useState<Phase>('camera')
  const [cameraOn, setCameraOn] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [preview, setPreview] = useState('')
  const [cutoutPreview, setCutoutPreview] = useState('')
  const [photoMode, setPhotoMode] = useState<ScanPhotoMode>('cutout')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [scanResult, setScanResult] = useState<ScanLabelResult | null>(null)
  const [candidates, setCandidates] = useState<WineCandidate[]>([])
  const [query, setQuery] = useState('')
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const photoRef = useRef<HTMLCanvasElement | null>(null)
  const cutoutRef = useRef<HTMLCanvasElement | null>(null)

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setCameraOn(false)
  }, [])

  const startCamera = useCallback(async () => {
    setCameraError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Fotocamera live non disponibile in questo browser: usa Fotocamera o Galleria qui sotto.')
      return
    }
    try {
      stopCamera()
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        audio: false,
      })
      streamRef.current = stream
      setCameraOn(true)
    } catch {
      setCameraOn(false)
      setCameraError('Permesso fotocamera non concesso. Puoi riprovare oppure scegliere una foto dalla galleria.')
    }
  }, [stopCamera])

  useEffect(() => {
    void startCamera()
    return () => { streamRef.current?.getTracks().forEach((track) => track.stop()) }
  }, [startCamera])

  useEffect(() => {
    if (videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current
      void videoRef.current.play().catch(() => undefined)
    }
  }, [cameraOn, phase])

  const close = () => { stopCamera(); onClose() }

  const identify = async (canvas: HTMLCanvasElement) => {
    setPhase('identifying'); setError('')
    const stages = ['Leggo l’etichetta…', 'Cerco le corrispondenze…', 'Ordino i candidati per confidenza…']
    let stage = 0
    setBusy(stages[0])
    const timer = window.setInterval(() => {
      stage = Math.min(stage + 1, stages.length - 1)
      setBusy(stages[stage])
    }, 4500)
    try {
      const image = canvas.toDataURL('image/jpeg', 0.85)
      const res = await fetch('/api/scan-label', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image, includeCandidates: false }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Scansione non riuscita')
      const result = data.result as ScanLabelResult
      const nextQuery = typeof data.query === 'string' ? data.query : ''
      setScanResult(result)
      setQuery(nextQuery)
      setBusy('Cerco nel catalogo Cantinero…')
      const local = await store.searchCatalog(nextQuery).catch(() => [] as WineCandidate[])
      let merged = local
      if (!local.length || local[0].confidence < 0.9 || local.length < 3) {
        setBusy('Ordino i candidati per confidenza…')
        const webRes = await fetch('/api/wine-candidates', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: nextQuery }),
        }).catch(() => null)
        const webData = webRes ? await webRes.json().catch(() => ({})) : {}
        const web = Array.isArray(webData.candidates) ? webData.candidates as WineCandidate[] : []
        merged = mergeCatalogAndWebCandidates(local, web)
      }
      if (!merged.length) {
        const exact = exactCandidate(result)
        if (exact) merged = [exact]
      }
      setCandidates(merged)
      setPhase('candidates')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Scansione non riuscita')
      setPhase('review')
    } finally {
      window.clearInterval(timer)
      setBusy('')
    }
  }

  const processCanvas = async (canvas: HTMLCanvasElement) => {
    stopCamera()
    const photo = scaledCanvas(canvas, 900)
    const cut = cutout(photo)
    canvasRef.current = canvas
    photoRef.current = photo
    cutoutRef.current = cut
    setPreview(canvas.toDataURL('image/jpeg', 0.85))
    setCutoutPreview(cut.toDataURL('image/png'))
    setPhotoMode('cutout')
    await identify(canvas)
  }

  const capture = async () => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('La fotocamera si sta ancora avviando: attendi un istante e riprova.')
      return
    }
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
    await processCanvas(canvas)
  }

  const pick = async (file: File | undefined) => {
    if (!file) return
    setError(''); setBusy('Preparo la foto…')
    try { await processCanvas(await resized(file, 1600)) }
    catch { setError('Foto non leggibile: riprova con un’altra immagine.'); setBusy('') }
  }

  const searchCandidates = async () => {
    const q = query.trim()
    if (q.length < 3) { setError('Scrivi almeno produttore o nome del vino.'); return }
    setBusy('Cerco nel catalogo Cantinero…'); setError('')
    try {
      const local = await store.searchCatalog(q).catch(() => [] as WineCandidate[])
      if (local.length >= 3 && local[0].confidence >= 0.9) {
        setCandidates(local)
        setPhase('candidates')
        return
      }
      setBusy('Cerco anche sul web…')
      const res = await fetch('/api/wine-candidates', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: q }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Ricerca non riuscita')
      const web = Array.isArray(data.candidates) ? data.candidates as WineCandidate[] : []
      setCandidates(mergeCatalogAndWebCandidates(local, web))
      setPhase('candidates')
    } catch (e) { setError(e instanceof Error ? e.message : 'Ricerca non riuscita') }
    finally { setBusy('') }
  }

  // Match selezionato: foto e dati arrivano direttamente dal catalogo/DB.
  // Se il match non ha foto (o il download fallisce) si ripiega sulla foto
  // dell'utente scontornata/originale secondo la scelta qui sotto.
  const resolvePhoto = async (candidate?: WineCandidate): Promise<{ photo: Blob | null; preview: string; fromCatalog: boolean }> => {
    for (const source of matchPhotoChain(photoMode, !!photoRef.current, !!candidate?.photoUrl)) {
      if (source === 'candidate' && candidate?.photoUrl) {
        try {
          const res = await fetch(`/api/bottle-photo/image?url=${encodeURIComponent(candidate.photoUrl)}`)
          if (res.ok) {
            const cut = cutout(await canvasFromBlob(await res.blob()))
            return { photo: await blob(cut, 'image/png'), preview: cut.toDataURL('image/png'), fromCatalog: true }
          }
        } catch { /* fallback alla foto dell'utente */ }
        continue
      }
      if (source === 'user-cutout' || source === 'user-original') {
        const canvas = source === 'user-original'
          ? photoRef.current
          : cutoutRef.current ?? (photoRef.current ? (cutoutRef.current = cutout(photoRef.current)) : null)
        if (canvas) return {
          photo: await blob(canvas, 'image/png'),
          preview: scanPhotoPreview(source, preview, cutoutPreview),
          fromCatalog: false,
        }
      }
    }
    return { photo: null, preview: '', fromCatalog: false }
  }

  const chooseCandidate = async (candidate: WineCandidate) => {
    setBusy('Preparo la scheda…'); setError('')
    try {
      const { photo, preview: shown, fromCatalog } = await resolvePhoto(candidate)
      const base = scanResult ?? blankScan(query)
      stopCamera()
      onResult({ result: mergeCandidateIntoScan(base, candidate), photo, preview: shown, catalog: candidate, photoFromCatalog: fromCatalog })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Non riesco a preparare la scheda.')
      setBusy('')
    }
  }

  const addManually = async () => {
    setBusy('Preparo la scheda manuale…'); setError('')
    try {
      const { photo, preview: shown } = await resolvePhoto()
      stopCamera()
      onResult({ result: scanResult ?? blankScan(query), photo, preview: shown, catalog: null })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Non riesco a preparare la scheda.')
      setBusy('')
    }
  }

  const retake = () => {
    setPhase('camera'); setError(''); setBusy(''); setCandidates([]); setScanResult(null)
    setQuery(''); setPreview(''); setCutoutPreview(''); setPhotoMode('cutout')
    canvasRef.current = null; photoRef.current = null; cutoutRef.current = null
    void startCamera()
  }

  const shownPreview = scanPhotoPreview(scanPhotoSource(photoMode, !!preview, false), preview, cutoutPreview)
  const manualCard = (
    <div className="manual-wine-card">
      <div>
        <p>Non trovi il tuo vino?</p>
        <strong>Aggiungilo manualmente!</strong>
        <span>Bastano pochi secondi: verifichi i dati letti dall’etichetta.</span>
      </div>
      <button type="button" className="manual-wine-button" disabled={!!busy} onClick={() => void addManually()}>
        <Icon name="plus" /> Manuale
      </button>
    </div>
  )

  return (
    <div className="sheet scan-sheet" role="dialog" aria-label="Scansiona etichetta">
      <button className="close" onClick={close} aria-label="Chiudi">×</button>

      {phase === 'camera' && (
        <>
          <p className="hero-kicker">Aggiungi bottiglia · Passo 1 di 2</p>
          <h2>Scansiona l’etichetta</h2>
          <p className="muted scan-intro">Fotocamera live: inquadra tutta la bottiglia, etichetta frontale e ben illuminata.</p>
          <div className="live-camera">
            {cameraOn
              ? <video ref={videoRef} playsInline muted autoPlay aria-label="Anteprima fotocamera live" />
              : (
                <div className="live-camera-empty">
                  <span className="scan-bottle"><Icon name="bottle" /></span>
                  <p>{cameraError || 'Avvio la fotocamera…'}</p>
                  {cameraError && <button type="button" onClick={() => void startCamera()}>Riprova fotocamera</button>}
                </div>
              )}
            <span className="scan-corner tl" /><span className="scan-corner tr" />
            <span className="scan-corner bl" /><span className="scan-corner br" />
            {cameraOn && <span className="live-badge"><i /> Live</span>}
          </div>
          <ul className="scan-tips"><li>Frontale</li><li>Buona luce</li><li>Senza riflessi</li></ul>
          <div className="camera-controls">
            <label className="camera-gallery" aria-label="Scegli dalla galleria">
              <Icon name="image" /><span>Galleria</span>
              <input type="file" accept="image/*" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
            </label>
            <button type="button" className="capture-button" disabled={!cameraOn || !!busy} onClick={() => void capture()} aria-label="Scatta la foto">
              <span />
            </button>
            <label className="camera-gallery" aria-label="Usa la fotocamera del telefono">
              <Icon name="camera" /><span>Telefono</span>
              <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
            </label>
          </div>
          {busy && <p className="banner" role="status">{busy}</p>}
          {error && <p className="banner error">{error}</p>}
        </>
      )}

      {phase === 'identifying' && (
        <>
          <p className="hero-kicker">Aggiungi bottiglia · Passo 1 di 2</p>
          <h2>Cerco il vino</h2>
          <div className="scan-stage">
            <img src={preview} alt="Foto appena scattata" />
            <div className="scan-busy" role="status"><span className="spinner" aria-hidden />{busy || 'Leggo l’etichetta…'}</div>
          </div>
          <p className="muted scan-intro">Confronto produttore, nome e denominazione, poi ti propongo i candidati in ordine di confidenza.</p>
        </>
      )}

      {phase === 'review' && (
        <>
          <p className="hero-kicker">Aggiungi bottiglia · Passo 1 di 2</p>
          <h2>Foto pronta</h2>
          <div className={`scan-stage ${photoMode === 'cutout' ? 'is-cutout' : ''}`}>
            <img src={shownPreview || preview} alt="Anteprima bottiglia" />
            <span className="scan-stage-badge">{photoMode === 'cutout' ? 'Scontornata' : photoMode === 'original' ? 'Originale' : 'Solo identificazione'}</span>
          </div>
          {error && <p className="banner error">{error}</p>}
          <div className="scan-actions">
            <button type="button" onClick={retake}>Rifai la foto</button>
            <button type="button" className="primary" disabled={!!busy || !canvasRef.current} onClick={() => canvasRef.current && void identify(canvasRef.current)}>
              Riprova identificazione
            </button>
          </div>
          <button type="button" className="primary big" disabled={!!busy} onClick={() => void addManually()}>Aggiungi manualmente</button>
        </>
      )}

      {phase === 'candidates' && (
        <>
          <p className="hero-kicker">Aggiungi bottiglia · Passo 1 di 2</p>
          <h2>Scegli il vino</h2>
          <p className="muted scan-intro">Candidati ordinati per confidenza. Tocca quello corretto oppure aggiungilo manualmente.</p>
          <form className="candidate-search" onSubmit={(e) => { e.preventDefault(); void searchCandidates() }}>
            <label>
              <span>Sii preciso!</span>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Produttore + nome del vino" aria-label="Cerca un vino" />
            </label>
            <button type="button" className="candidate-camera" onClick={retake} aria-label="Scansiona un’altra etichetta"><Icon name="camera" /></button>
            <button type="submit" className="primary candidate-search-button" disabled={!!busy}><Icon name="search" /> Cerca</button>
          </form>

          {busy && <p className="banner" role="status">{busy}</p>}
          {error && <p className="banner error">{error}</p>}
          {!candidates.length && !busy && <p className="banner">Nessun candidato affidabile: modifica la ricerca oppure aggiungilo manualmente.</p>}

          <div className="scan-photo-choice">
            <div>
              <strong>Foto e dati dal catalogo</strong>
              <p>Se scegli un match usiamo direttamente la sua immagine e le informazioni recuperate: potrai correggerle prima di salvare. La tua foto serve solo se il match non ne ha una:</p>
            </div>
            <div className="segmented" role="radiogroup" aria-label="Foto da salvare">
              {PHOTO_MODES.map((mode) => (
                <button key={mode.id} type="button" role="radio" aria-checked={photoMode === mode.id}
                  className={photoMode === mode.id ? 'on' : ''} onClick={() => setPhotoMode(mode.id)}>
                  {mode.label}
                </button>
              ))}
            </div>
            {shownPreview
              ? <img className="scan-photo-preview" src={shownPreview} alt="Foto scattata da te" />
              : <p>Nessuna foto verrà salvata sulla scheda.</p>}
          </div>

          <div className="candidate-list">
            {candidates.map((candidate, index) => (
              <div key={candidate.id} className="candidate-wrap">
                <button type="button" className="wine-candidate" disabled={!!busy} onClick={() => void chooseCandidate(candidate)}>
                  <span className="wine-candidate-photo">
                    {candidate.thumbnailUrl || candidate.photoUrl
                      ? <img src={candidate.thumbnailUrl || candidate.photoUrl || ''} alt="" loading="lazy" />
                      : <Icon name="bottle" />}
                  </span>
                  <span className="wine-candidate-main">
                    <span className="wine-candidate-top">
                      <small>{candidate.producer || candidate.region || 'Produttore da verificare'}</small>
                      <span className={`confidence-pill ${candidate.confidence >= 0.85 ? 'high' : candidate.confidence >= 0.65 ? 'medium' : 'low'}`}>
                        {Math.round(candidate.confidence * 100)}%
                      </span>
                    </span>
                    <strong>{candidate.name}{candidate.vintage ? ` ${candidate.vintage}` : ''}</strong>
                    <span className="wine-candidate-meta">
                      {[candidate.denomination, candidate.region].filter(Boolean).join(' · ') || 'Denominazione da verificare'}
                    </span>
                    {candidate.reason && <span className="wine-candidate-reason">{candidate.reason}</span>}
                    {candidate.source && <span className="wine-candidate-source">{candidate.source}</span>}
                    <span className="wine-candidate-bottom">
                      <span className="confidence-bar"><i style={{ width: `${Math.round(candidate.confidence * 100)}%` }} /></span>
                      <span>{candidate.formatMl ? `${Math.round(candidate.formatMl / 10)}cl` : '75cl'}</span>
                    </span>
                  </span>
                </button>
                {index === Math.min(2, candidates.length - 1) && manualCard}
              </div>
            ))}
            {!candidates.length && manualCard}
          </div>

        </>
      )}
    </div>
  )
}
