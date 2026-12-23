import { describe, expect, it } from 'vitest'
import { installState, isIOS, isSafari } from './pwa'
import manifestRaw from '../../public/manifest.webmanifest?raw'
import sw from '../../public/sw.js?raw'
import index from '../../index.html?raw'

const manifest = JSON.parse(manifestRaw)

describe('manifest PWA', () => {
  it('installabile: nome, standalone, colori, icone 192/512/maskable', () => {
    expect(manifest.name).toContain('Cantinero')
    expect(manifest.short_name).toBe('Cantinero')
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBe('/')
    expect(manifest.theme_color).toBe('#a05c3f')
    expect(manifest.background_color).toBe('#f7f4ef')
    const sizes = manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes}:${i.purpose}`)
    expect(sizes).toContain('192x192:any')
    expect(sizes).toContain('512x512:any')
    expect(sizes).toContain('512x512:maskable')
    for (const icon of manifest.icons) expect(icon.src).toMatch(/^\/icons\/.*\.png$/)
  })
  it('index.html: manifest, apple-touch-icon e meta iOS', () => {
    expect(index).toContain('rel="manifest"')
    expect(index).toContain('apple-touch-icon')
    expect(index).toContain('apple-mobile-web-app-capable')
    expect(index).toContain('apple-mobile-web-app-title')
  })
})

describe('service worker', () => {
  it('API mai in cache, navigazioni network-first, update su richiesta', () => {
    expect(sw).toContain("startsWith('/api/')")
    expect(sw).toContain("req.mode === 'navigate'")
    expect(sw).toContain('SKIP_WAITING')
    expect(sw.split('activate')[0]).not.toContain('skipWaiting') // mai automatico all'install
  })
})

describe('installState', () => {
  it('standalone = già installata', () => {
    expect(installState({ standalone: true, hasPrompt: true, ios: true })).toBe('installed')
  })
  it('Android con prompt, iOS con istruzioni, resto unsupported', () => {
    expect(installState({ standalone: false, hasPrompt: true, ios: false })).toBe('prompt')
    expect(installState({ standalone: false, hasPrompt: false, ios: true })).toBe('ios-instructions')
    expect(installState({ standalone: false, hasPrompt: false, ios: false })).toBe('unsupported')
  })
  it('riconosce iOS e Safari', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
    expect(isIOS(iphone)).toBe(true)
    expect(isSafari(iphone)).toBe(true)
    expect(isSafari(iphone.replace('Safari', 'CriOS'))).toBe(false)
  })
})
