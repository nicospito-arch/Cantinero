import { useEffect, useState } from 'react'
import { installState, isIOS, isStandalone, type BeforeInstallPromptEvent } from './lib/pwa'

declare global {
  interface Window { __cantineroInstallPrompt?: BeforeInstallPromptEvent | null }
}

/**
 * Pulsante «Installa app»: prompt nativo Android/Chrome quando disponibile,
 * istruzioni Safari iOS (Condividi → Aggiungi a Home), nascosto se già
 * installata (standalone). `compact` per l'header, sezione completa in Altro.
 */
export function InstallPrompt({ compact }: { compact?: boolean }) {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(
    () => window.__cantineroInstallPrompt ?? null)
  const [standalone, setStandalone] = useState(() => isStandalone())
  const [showIos, setShowIos] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault()
      window.__cantineroInstallPrompt = e as BeforeInstallPromptEvent
      setPromptEvent(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => { setStandalone(true); setPromptEvent(null); setMsg('Cantinero installata: la trovi nella schermata Home.') }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const state = installState({ standalone, hasPrompt: !!promptEvent, ios: isIOS() })

  if (state === 'installed') {
    return compact ? null : (
      <div className="install-box">
        <strong>App installata</strong>
        <p className="muted">Stai usando Cantinero come app dalla schermata Home.</p>
      </div>
    )
  }
  if (state === 'unsupported' && compact) return null

  const install = async () => {
    if (state === 'prompt' && promptEvent) {
      await promptEvent.prompt()
      const choice = await promptEvent.userChoice
      if (choice.outcome === 'accepted') setMsg('Installazione avviata.')
      setPromptEvent(null); window.__cantineroInstallPrompt = null
    } else {
      setShowIos((v) => !v)
    }
  }

  if (compact) {
    return <button onClick={() => void install()} aria-label="Installa Cantinero come app">Installa app</button>
  }

  return (
    <div className="install-box">
      <strong>Installa Cantinero sul telefono</strong>
      <p className="muted">Come app dalla schermata Home, a schermo intero, anche con poca rete per la consultazione.</p>
      {state === 'prompt' && (
        <button className="primary" onClick={() => void install()}>Installa app</button>
      )}
      {state === 'ios-instructions' && (
        <>
          <button className="primary" onClick={() => void install()}>Installa app su iPhone/iPad</button>
          {showIos && (
            <ol className="install-steps">
              <li>Apri Cantinero in <strong>Safari</strong> (su iOS l’installazione parte solo da Safari).</li>
              <li>Tocca <strong>Condividi</strong> (quadrato con freccia in su).</li>
              <li>Scegli <strong>Aggiungi a Home</strong>, poi <strong>Aggiungi</strong>.</li>
            </ol>
          )}
        </>
      )}
      {state === 'unsupported' && (
        <p className="muted">Su questo browser l’installazione diretta non è disponibile: su Android usa Chrome (menu ⋮ → «Installa app»), su iPhone/iPad Safari (Condividi → «Aggiungi a Home»).</p>
      )}
      {msg && <p className="banner">{msg}</p>}
    </div>
  )
}

/** Banner nuova versione: il SW in attesa si attiva solo su richiesta. */
export function UpdateBanner() {
  const [reg, setReg] = useState<ServiceWorkerRegistration | null>(null)
  useEffect(() => {
    const onUpdate = (e: Event) => setReg((e as CustomEvent<ServiceWorkerRegistration>).detail)
    window.addEventListener('cantinero-sw-update', onUpdate)
    return () => window.removeEventListener('cantinero-sw-update', onUpdate)
  }, [])
  if (!reg) return null
  const apply = () => {
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
    reg.waiting?.postMessage({ type: 'SKIP_WAITING' })
  }
  return (
    <div className="banner update-banner" role="status">
      <span>Nuova versione di Cantinero disponibile.</span>
      <button className="primary" onClick={apply}>Aggiorna</button>
      <button onClick={() => setReg(null)}>Dopo</button>
    </div>
  )
}
