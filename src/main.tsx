import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { guardStaleChunks, registerServiceWorker } from './lib/pwa'

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>,
)

guardStaleChunks()
registerServiceWorker((reg) => {
  window.dispatchEvent(new CustomEvent('cantinero-sw-update', { detail: reg }))
})
