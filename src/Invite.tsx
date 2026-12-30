import { useEffect, useRef, useState } from 'react'
import qrcode from 'qrcode-generator'
import { inviteShareText, inviteUrl } from './lib/invite'

/** Disegna il QR localmente su canvas (nessun servizio esterno). */
export function drawInviteQr(canvas: HTMLCanvasElement, url: string, size = 720) {
  const qr = qrcode(0, 'M')
  qr.addData(url)
  qr.make()
  const count = qr.getModuleCount()
  const quiet = 4
  const cell = Math.floor(size / (count + quiet * 2))
  const dim = cell * (count + quiet * 2)
  canvas.width = dim
  canvas.height = dim
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, dim, dim)
  ctx.fillStyle = '#1e1a16'
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell)
    }
  }
}

export function InviteFriendSection() {
  const url = inviteUrl(window.location.origin)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [msg, setMsg] = useState('')
  useEffect(() => { if (canvasRef.current) drawInviteQr(canvasRef.current, url) }, [url])

  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setMsg('Link invito copiato.') }
    catch { setMsg(url) }
  }
  const share = async () => {
    const text = inviteShareText(url)
    if (navigator.share) {
      try { await navigator.share({ title: 'Cantinero', text, url }) } catch { /* condivisione annullata */ }
    } else {
      try { await navigator.clipboard.writeText(text); setMsg('Testo invito copiato: incollalo dove vuoi.') }
      catch { setMsg(text) }
    }
  }
  const download = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const a = document.createElement('a')
    a.href = canvas.toDataURL('image/png')
    a.download = 'cantinero-invito-qr.png'
    a.click()
    setMsg('QR scaricato in PNG.')
  }
  return (
    <>
      <h2>Invita un amico</h2>
      <p className="muted"><strong>Invita a creare la sua cantina:</strong> chi inquadra il QR si registra con Google e parte con una cantina personale vuota, separata dalla tua, con catalogo vini e sommelier IA inclusi. Non vede le tue bottiglie.</p>
      <div className="invite-qr">
        <canvas ref={canvasRef} role="img" aria-label={`Codice QR di invito a Cantinero: ${url}`} />
        <p className="muted small">{url}</p>
        <div className="row wrap invite-actions">
          <button className="primary" onClick={() => void share()}>Condividi invito</button>
          <button onClick={() => void copy()}>Copia link</button>
          <button onClick={download}>Scarica QR PNG</button>
        </div>
        {msg && <p className="banner" aria-live="polite">{msg}</p>}
      </div>
    </>
  )
}
