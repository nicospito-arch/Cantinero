// Genera supabase/catalog-seed.sql dai vini Open Food Facts.
// Uso: node scripts/import-openfoodfacts.mjs [italy] [france] [spain]
// Dati: Open Food Facts, ODbL. Immagini: CC BY-SA. Attribuzione nel README e in app.
import { writeFile } from 'node:fs/promises'

const countries = process.argv.slice(2).length ? process.argv.slice(2) : ['italy']
const fields = [
  'code', 'product_name', 'product_name_it', 'brands', 'quantity', 'product_quantity',
  'product_quantity_unit', 'categories_tags', 'labels_tags', 'origins',
  'manufacturing_places', 'image_front_url', 'image_url', 'countries_tags',
].join(',')

const normalize = (value = '') => String(value).toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ')
const sql = (value) => value == null || value === '' ? 'null' : `'${String(value).replaceAll("'", "''")}'`
const firstBrand = (brands = '') => String(brands).split(',').map((x) => x.trim()).filter(Boolean)[0] ?? ''

function formatMl(product) {
  const quantity = Number(product.product_quantity)
  const unit = String(product.product_quantity_unit ?? '').toLowerCase()
  if (Number.isFinite(quantity) && quantity > 0) {
    if (unit === 'l' || unit === 'liter' || unit === 'liters') return Math.round(quantity * 1000)
    if (unit === 'cl') return Math.round(quantity * 10)
    if (unit === 'ml') return Math.round(quantity)
  }
  const match = String(product.quantity ?? '').toLowerCase().match(/([\d.,]+)\s*(ml|cl|l)\b/)
  if (!match) return 750
  const value = Number(match[1].replace(',', '.'))
  return Math.round(match[2] === 'l' ? value * 1000 : match[2] === 'cl' ? value * 10 : value)
}

function wineType(product, name) {
  const haystack = normalize(`${name} ${(product.categories_tags ?? []).join(' ')}`)
  if (/prosecco|spumante|sparkling|champagne|franciacorta|lambrusco/.test(haystack)) return 'spumante'
  if (/rosato|rose wine|pink wine/.test(haystack)) return 'rosato'
  if (/bianco|white wine|chardonnay|pinot grigio|sauvignon|vermentino|gavi|soave/.test(haystack)) return 'bianco'
  if (/dolce|sweet wine|moscato|passito|vin santo/.test(haystack)) return 'dolce'
  return 'rosso'
}

function denomination(product, name) {
  const haystack = `${name} ${(product.categories_tags ?? []).join(' ')} ${(product.labels_tags ?? []).join(' ')}`
  const known = [
    'Primitivo di Manduria DOC', 'Chianti Classico DOCG', 'Chianti DOCG', 'Barolo DOCG',
    'Barbaresco DOCG', 'Brunello di Montalcino DOCG', 'Valpolicella Ripasso DOC',
    'Amarone della Valpolicella DOCG', 'Prosecco DOC', 'Franciacorta DOCG',
    'Montefalco Sagrantino DOCG', 'Taurasi DOCG', 'Etna DOC', 'Barbera d’Asti DOCG',
  ]
  return known.find((item) => normalize(haystack).includes(normalize(item.replace(/ DOCG?$/, '')))) ?? ''
}

async function fetchCountry(country) {
  const products = []
  let page = 1
  let count = Infinity
  while (products.length < count) {
    const params = new URLSearchParams({
      categories_tags_en: 'wines', countries_tags_en: country,
      page_size: '100', page: String(page), fields,
    })
    let res
    for (let attempt = 0; attempt < 8; attempt += 1) {
      res = await fetch(`https://world.openfoodfacts.org/api/v2/search?${params}`, {
        headers: { 'user-agent': 'Cantinero/0.1 (personal cellar catalog import)' },
      }).catch(() => null)
      if (res?.ok) break
      await new Promise((resolve) => setTimeout(resolve, 5000 * (attempt + 1)))
    }
    if (!res?.ok) throw new Error(`Open Food Facts ${country} pagina ${page}: HTTP ${res?.status ?? 'rete'}`)
    const data = await res.json()
    count = data.count ?? 0
    products.push(...(data.products ?? []))
    if (!data.products?.length) break
    page += 1
    await new Promise((resolve) => setTimeout(resolve, 1200))
  }
  return products
}

const byBarcode = new Map()
for (const country of countries) {
  for (const product of await fetchCountry(country)) {
    if (product.code) byBarcode.set(product.code, product)
  }
}

const rows = []
for (const product of byBarcode.values()) {
  const name = String(product.product_name_it || product.product_name || '').trim()
  if (name.length < 3) continue
  const producer = firstBrand(product.brands)
  const format = formatMl(product)
  if (format < 100 || format > 3000) continue
  const denom = denomination(product, name)
  const region = String(product.origins || product.manufacturing_places || '').trim()
  const image = product.image_front_url || product.image_url || null
  const quality = Math.min(92, 45 + (producer ? 15 : 0) + (image ? 15 : 0) + (denom ? 10 : 0) + (region ? 7 : 0))
  const searchText = normalize([producer, name, denom, region, product.code].join(' '))
  rows.push(`('openfoodfacts', ${sql(product.code)}, ${sql(product.code)}, ${sql(name)}, ${sql(producer)}, null, ${sql(wineType(product, name))}, ${sql(region)}, ${sql(denom)}, '', ${format}, null, ${sql(image)}, ${sql(`https://world.openfoodfacts.org/product/${product.code}`)}, '{}', ${sql(searchText)}, ${quality}, 0)`)
}

const chunks = []
for (let i = 0; i < rows.length; i += 250) chunks.push(rows.slice(i, i + 250))
const output = `-- Catalogo Cantinero: seed Open Food Facts (${rows.length} vini, paesi: ${countries.join(', ')}).
-- Generato da scripts/import-openfoodfacts.mjs. Dati ODbL, immagini CC BY-SA.
-- Eseguire DOPO supabase/schema.sql. Rieseguibile: aggiorna i campi seed senza azzerare le conferme.
${chunks.map((chunk) => `insert into public.wine_catalog
  (source, source_id, barcode, name, producer, vintage, type, region, denomination, grapes, format_ml, alcohol, image_url, source_url, aliases, search_text, quality, confirmations)
values
${chunk.join(',\n')}
on conflict (source, source_id) do update set
  barcode = excluded.barcode, name = excluded.name, producer = excluded.producer,
  type = excluded.type, region = excluded.region, denomination = excluded.denomination,
  format_ml = excluded.format_ml, image_url = coalesce(excluded.image_url, public.wine_catalog.image_url),
  source_url = excluded.source_url, search_text = excluded.search_text,
  quality = greatest(public.wine_catalog.quality, excluded.quality);`).join('\n\n')}
`
await writeFile(new URL('../supabase/catalog-seed.sql', import.meta.url), output)
console.log(`Catalogo: ${rows.length} vini scritti in supabase/catalog-seed.sql`)
