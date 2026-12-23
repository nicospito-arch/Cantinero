/** Helper PWA puri/testabili: installazione Android/iOS, standalone. */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function isStandalone(win: Window = window): boolean {
  const nav = win.navigator as Navigator & { standalone?: boolean }
  return win.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true
}

export function isIOS(ua: string = navigator.userAgent): boolean {
  return /iphone|ipad|ipod/i.test(ua)
    || (/macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
}

export function isSafari(ua: string = navigator.userAgent): boolean {
  return /safari/i.test(ua) && !/crios|fxios|edgios|chrome|android/i.test(ua)
}

export type InstallState = 'installed' | 'prompt' | 'ios-instructions' | 'unsupported'

export function installState(opts: {
  standalone: boolean
  hasPrompt: boolean
  ios: boolean
}): InstallState {
  if (opts.standalone) return 'installed'
  if (opts.hasPrompt) return 'prompt'
  if (opts.ios) return 'ios-instructions'
  return 'unsupported'
}

/** Registra il SW (solo produzione) e segnala le nuove versioni in attesa. */
export function registerServiceWorker(onUpdate: (reg: ServiceWorkerRegistration) => void): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      if (reg.waiting && navigator.serviceWorker.controller) onUpdate(reg)
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing
        if (!sw) return
        sw.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) onUpdate(reg)
        })
      })
    }).catch(() => { /* PWA è un di più: l'app web resta pienamente usabile */ })
  })
}

/** Ricarica una sola volta se un chunk hashato non esiste più dopo un deploy. */
export function guardStaleChunks(): void {
  const reloadOnce = () => {
    try {
      if (sessionStorage.getItem('cantinero-chunk-reload')) return
      sessionStorage.setItem('cantinero-chunk-reload', '1')
    } catch { /* storage non disponibile: ricarica comunque una volta */ }
    location.reload()
  }
  window.addEventListener('error', (e) => {
    if (/chunk|loading.*(script|module)|failed to fetch dynamically/i.test(e.message ?? '')) reloadOnce()
  })
  window.addEventListener('unhandledrejection', (e) => {
    const msg = e.reason instanceof Error ? e.reason.message : String(e.reason ?? '')
    if (/chunk|loading.*(script|module)|failed to fetch dynamically/i.test(msg)) reloadOnce()
  })
}
