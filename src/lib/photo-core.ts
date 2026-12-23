export interface PhotoCandidate { url: string; thumbnail: string; source: string; title: string }

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal)$/i
function isPrivateIp(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224
  }
  const h = host.toLowerCase().replace(/^\[|\]$/g, '')
  return h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')
}
/** Solo https pubblici: niente localhost, IP privati o credenziali in URL. */
export function validateImageUrl(raw: string): URL | null {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' || u.username || u.password) return null
    if (PRIVATE_HOST.test(u.hostname) || isPrivateIp(u.hostname)) return null
    if (!u.hostname.includes('.')) return null
    return u
  } catch { return null }
}

/**
 * Scontorno per flood-fill dai bordi: rimuove lo sfondo connesso ai bordi
 * con colore vicino a quello dei bordi (chiaro o quasi uniforme).
 * Modifica `data` in loco; ritorna quanti pixel sono diventati trasparenti.
 */
export function removeBackgroundPixels(data: Uint8ClampedArray, width: number, height: number, tolerance: number): number {
  if (width < 2 || height < 2) return 0
  // Colore di riferimento: media dei 4 angoli (robusta se un angolo è sporco).
  const corners = [0, width - 1, (height - 1) * width, height * width - 1]
  const ref = [0, 0, 0]
  for (const c of corners) for (let k = 0; k < 3; k++) ref[k] += data[c * 4 + k] / 4
  const tol = Math.max(4, tolerance) * 2.55
  const dist = (i: number) => Math.hypot(data[i * 4] - ref[0], data[i * 4 + 1] - ref[1], data[i * 4 + 2] - ref[2])
  const seen = new Uint8Array(width * height)
  const queue: number[] = []
  const push = (i: number) => { if (!seen[i] && dist(i) <= tol) { seen[i] = 1; queue.push(i) } }
  for (let x = 0; x < width; x++) { push(x); push((height - 1) * width + x) }
  for (let y = 0; y < height; y++) { push(y * width); push(y * width + width - 1) }
  let removed = 0
  while (queue.length) {
    const i = queue.pop()!
    data[i * 4 + 3] = 0; removed++
    const x = i % width, y = (i / width) | 0
    if (x > 0) push(i - 1)
    if (x < width - 1) push(i + 1)
    if (y > 0) push(i - width)
    if (y < height - 1) push(i + width)
  }
  // Rifinitura: alpha parziale sui pixel di bordo vicini al colore sfondo.
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3] === 0) continue
    const x = i % width, y = (i / width) | 0
    const nearCut = (x > 0 && data[(i - 1) * 4 + 3] === 0) || (x < width - 1 && data[(i + 1) * 4 + 3] === 0) ||
      (y > 0 && data[(i - width) * 4 + 3] === 0) || (y < height - 1 && data[(i + width) * 4 + 3] === 0)
    if (nearCut) {
      const d = dist(i)
      if (d < tol * 1.8) data[i * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0.15, (d - tol) / (tol * 0.8))))
    }
  }
  return removed
}

/** Bounding box del contenuto non trasparente, con margine. Null se tutto trasparente. */
export function contentBounds(data: Uint8ClampedArray, width: number, height: number, pad = 4) {
  let minX = width, minY = height, maxX = -1, maxY = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] > 12) {
      if (x < minX) minX = x; if (x > maxX) maxX = x
      if (y < minY) minY = y; if (y > maxY) maxY = y
    }
  }
  if (maxX < 0) return null
  return {
    x: Math.max(0, minX - pad), y: Math.max(0, minY - pad),
    width: Math.min(width, maxX + pad + 1) - Math.max(0, minX - pad),
    height: Math.min(height, maxY + pad + 1) - Math.max(0, minY - pad),
  }
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()
}

function braveOriginalUrl(thumbnail: string): string | null {
  try {
    const url = new URL(thumbnail)
    const marker = '/g:ce/'
    const index = url.pathname.indexOf(marker)
    if (index < 0) return null
    const encoded = url.pathname.slice(index + marker.length).replace(/\//g, '')
    const padded = encoded + '='.repeat((4 - encoded.length % 4) % 4)
    const binary = atob(padded.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const original = new TextDecoder().decode(bytes)
    return validateImageUrl(original)?.href ?? null
  } catch { return null }
}

/** Estrae foto e titoli dalla pagina immagini Brave, usata perché DDG/Bing bloccano spesso il Worker. */
export function parseBraveImageResults(html: string): PhotoCandidate[] {
  const out: PhotoCandidate[] = []
  for (const match of html.matchAll(/<img\b[^>]*\bdata-rank="(\d+)"[^>]*>/gi)) {
    const tag = match[0]
    const src = tag.match(/\bsrc="([^"]+)"/i)?.[1]
    const alt = tag.match(/\balt="([^"]*)"/i)?.[1] ?? ''
    if (!src) continue
    const thumbnail = decodeHtml(src)
    const original = braveOriginalUrl(thumbnail)
    if (!original) continue
    out.push({
      url: original,
      thumbnail,
      source: new URL(original).hostname,
      title: decodeHtml(alt),
    })
    if (out.length >= 24) break
  }
  return out
}

/** True se la foto è già scontornata: bordi in gran parte trasparenti. */
export function hasTransparentBorder(data: Uint8ClampedArray, width: number, height: number): boolean {
  if (width < 4 || height < 4) return false
  let border = 0, borderTransparent = 0, transparent = 0
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const alpha = data[(y * width + x) * 4 + 3]
    if (alpha < 16) transparent++
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
      border++
      if (alpha < 16) borderTransparent++
    }
  }
  return borderTransparent / border > 0.65 && transparent / (width * height) > 0.08
}
