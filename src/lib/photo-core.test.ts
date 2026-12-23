import { describe, expect, it } from 'vitest'
import { contentBounds, hasTransparentBorder, parseBraveImageResults, removeBackgroundPixels, validateImageUrl } from './photo-core'

describe('validateImageUrl', () => {
  it('accetta https pubblico', () => expect(validateImageUrl('https://cdn.example.com/a.jpg')?.hostname).toBe('cdn.example.com'))
  it('rifiuta http, localhost, IP privati, credenziali', () => {
    for (const u of ['http://example.com/a.jpg', 'https://localhost/a.jpg', 'https://127.0.0.1/a.jpg',
      'https://192.168.1.5/a.jpg', 'https://10.0.0.2/a.jpg', 'https://user:pass@example.com/a.jpg', 'non-un-url'])
      expect(validateImageUrl(u)).toBeNull()
  })
})

describe('removeBackgroundPixels', () => {
  const img = (w: number, h: number, bg: number[], fg: (x: number, y: number) => boolean) => {
    const d = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, c = fg(x, y) ? [90, 20, 30] : bg
      d.set([...c, 255], i)
    }
    return d
  }
  it('rimuove sfondo bianco connesso ai bordi, conserva la bottiglia', () => {
    const d = img(10, 10, [255, 255, 255], (x, y) => x >= 4 && x <= 5 && y >= 2 && y <= 8)
    const removed = removeBackgroundPixels(d, 10, 10, 18)
    expect(removed).toBeGreaterThan(70)
    expect(d[(5 * 10 + 4) * 4 + 3]).toBe(255) // centro bottiglia intatto
    expect(d[3]).toBe(0) // angolo trasparente
    const b = contentBounds(d, 10, 10, 0)!
    expect(b.x).toBe(4); expect(b.width).toBe(2)
  })
  it('non rimuove zone chiare interne non connesse ai bordi (etichetta)', () => {
    const d = img(10, 10, [250, 250, 250], (x, y) => x >= 3 && x <= 6 && y >= 1 && y <= 8)
    // etichetta bianca dentro la bottiglia
    for (let y = 4; y <= 5; y++) for (let x = 4; x <= 5; x++) d.set([255, 255, 255, 255], (y * 10 + x) * 4)
    removeBackgroundPixels(d, 10, 10, 18)
    expect(d[(4 * 10 + 4) * 4 + 3]).toBe(255)
  })
  it('contentBounds null se tutto trasparente', () => {
    expect(contentBounds(new Uint8ClampedArray(16), 2, 2)).toBeNull()
  })
})


describe('parseBraveImageResults', () => {
  it('decodifica URL originale, thumbnail e titolo', () => {
    const original = 'https://images.vivino.com/thumbs/test_375x500.jpg'
    const encoded = btoa(original).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const chunks = encoded.match(/.{1,16}/g)?.join('/') ?? encoded
    const html = `<img src="https://imgs.search.brave.com/hash/rs:fit:500:0:1:0/g:ce/${chunks}" alt="Torrevento I Crinali Primitivo" data-rank="0">`
    expect(parseBraveImageResults(html)).toEqual([{
      url: original,
      thumbnail: `https://imgs.search.brave.com/hash/rs:fit:500:0:1:0/g:ce/${chunks}`,
      source: 'images.vivino.com',
      title: 'Torrevento I Crinali Primitivo',
    }])
  })
})

describe('hasTransparentBorder', () => {
  it('riconosce PNG già scontornato e rifiuta foto opaca', () => {
    const cut = new Uint8ClampedArray(10 * 10 * 4)
    for (let y = 2; y < 9; y++) for (let x = 4; x < 7; x++) cut.set([80,20,30,255], (y*10+x)*4)
    expect(hasTransparentBorder(cut, 10, 10)).toBe(true)
    const opaque = new Uint8ClampedArray(10 * 10 * 4)
    for (let i = 0; i < 100; i++) opaque.set([255,255,255,255], i*4)
    expect(hasTransparentBorder(opaque, 10, 10)).toBe(false)
  })
})
