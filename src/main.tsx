import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { LegalPage, legalPage } from './Legal'
import './styles.css'
import { guardStaleChunks, registerServiceWorker } from './lib/pwa'

createRoot(document.getElementById('root')!).render(
  <StrictMode>{legalPage(window.location.pathname) ? <LegalPage page={legalPage(window.location.pathname)!} /> : <App />}</StrictMode>,
)

guardStaleChunks()
registerServiceWorker((reg) => {
  window.dispatchEvent(new CustomEvent('cantinero-sw-update', { detail: reg }))
})
