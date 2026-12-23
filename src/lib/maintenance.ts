import { maturityState, peakWindow } from './sommelier'
import type { CellarState, Tasting, Wine } from './types'

export type AlertPriority = 'alta' | 'media' | 'bassa'
export type AlertAction = 'open' | 'photo' | 'edit-window' | 'verify' | 'edit'
export interface MaintenanceAlert {
  id: string
  wineId: string | null
  priority: AlertPriority
  category: string
  title: string
  detail: string
  action: AlertAction
  suggestedWindow?: { drinkFrom: number; drinkTo: number }
}
export interface MaintenanceReport {
  alerts: MaintenanceAlert[]
  healthScore: number
  counts: Record<AlertPriority, number>
  checkedAt: string
}

const DAY = 86_400_000
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const monthsBetween = (from: Date, to: Date) => (to.getTime() - from.getTime()) / (30.44 * DAY)

export function suggestedWindow(wine: Wine, year = new Date().getFullYear()): { drinkFrom: number; drinkTo: number } {
  const base = wine.vintage ?? year
  const structured = /barolo|nebbiolo|sagrantino|aglianico|cabernet|bolgheri|brunello/i.test(`${wine.name} ${wine.denomination} ${wine.grapes}`)
  const span = wine.type === 'spumante' || wine.type === 'rosato' ? [0, 3]
    : wine.type === 'dolce' ? [0, 6]
    : wine.type === 'bianco' ? [1, 5]
    : structured ? [4, 14] : [2, 8]
  return { drinkFrom: base + span[0], drinkTo: base + span[1] }
}

function verifiedRecently(wine: Wine, now: Date): boolean {
  const m = wine.notes.match(/verificat[ao]\s+(\d{4}-\d{2}-\d{2})/i)
  return !!m && monthsBetween(new Date(m[1]), now) < 6
}

export function maintenanceReport(state: CellarState, now = new Date()): MaintenanceReport {
  const year = now.getFullYear()
  const alerts: MaintenanceAlert[] = []
  const add = (a: MaintenanceAlert) => alerts.push(a)
  const active = state.wines.filter((w) => w.quantity > 0)

  for (const w of state.wines) {
    const label = `${w.name}${w.vintage ? ` ${w.vintage}` : ''}`
    const st = maturityState(w, year)
    if (w.quantity === 0) add({ id: `zero:${w.id}`, wineId: w.id, priority: 'bassa', category: 'Quantità', title: `${label}: quantità zero`, detail: 'Scheda senza bottiglie: rimuovila o aggiorna la quantità se ne hai ancora.', action: 'open' })
    if (w.quantity > 0 && st === 'oltre') add({ id: `oltre:${w.id}`, wineId: w.id, priority: 'alta', category: 'Da aprire', title: `${label} oltre finestra`, detail: `Finestra ${w.drinkFrom}–${w.drinkTo}: apri e verifica, rischio ossidazione.`, action: 'open' })
    else if (w.quantity > 0 && st === 'declino') add({ id: `declino:${w.id}`, wineId: w.id, priority: 'alta', category: 'Da aprire', title: `${label} in declino`, detail: `Ultimo tratto di finestra (fino al ${w.drinkTo}): programma l’apertura presto.`, action: 'open' })
    const peak = peakWindow(w)
    if (w.quantity > 0 && peak && year >= peak.from && peak.to - year <= 1 && st !== 'oltre' && st !== 'declino')
      add({ id: `apogeo:${w.id}`, wineId: w.id, priority: 'media', category: 'Apogeo', title: `${label}: apogeo in scadenza`, detail: `Apogeo stimato fino al ${peak.to}: è il momento migliore per stapparla.`, action: 'open' })

    const windowWrong = (w.drinkFrom != null && w.drinkTo != null && w.drinkTo < w.drinkFrom)
      || (w.vintage != null && w.drinkFrom != null && w.drinkFrom < w.vintage)
      || (w.vintage != null && w.drinkTo != null && w.drinkTo < w.vintage)
    if (w.quantity > 0 && (w.drinkFrom == null || w.drinkTo == null || windowWrong)) {
      const sug = suggestedWindow(w, year)
      add({ id: `finestra:${w.id}`, wineId: w.id, priority: 'media', category: 'Finestra', title: `${label}: finestra ${windowWrong ? 'errata' : 'mancante'}`, detail: `Suggerita ${sug.drinkFrom}–${sug.drinkTo} da tipologia/vitigni/annata: conferma o correggi.`, action: 'edit-window', suggestedWindow: sug })
    }
    if (w.quantity > 0 && (!w.vintage || !w.producer.trim() || /da verificare|\?|verificare/i.test(`${w.name} ${w.producer} ${w.notes}`)) && !verifiedRecently(w, now))
      add({ id: `identita:${w.id}`, wineId: w.id, priority: 'media', category: 'Identità', title: `${label}: annata/produttore da verificare`, detail: 'Controlla etichetta/retroetichetta e segna verificata.', action: 'verify' })
    if (w.quantity > 0 && !w.labelPath && !w.photoUrl)
      add({ id: `foto:${w.id}`, wineId: w.id, priority: 'bassa', category: 'Foto', title: `${label}: foto mancante`, detail: 'Trova la foto corretta sul web e scontornala.', action: 'photo' })
    if (w.quantity > 0) {
      const checked = w.valueCheckedAt ? new Date(w.valueCheckedAt) : null
      if (w.estimatedValueCents == null || !checked || Number.isNaN(checked.getTime()) || monthsBetween(checked, now) > 6)
        add({ id: `valore:${w.id}`, wineId: w.id, priority: 'bassa', category: 'Valore', title: `${label}: valore da aggiornare`, detail: w.estimatedValueCents == null ? 'Nessun valore stimato.' : w.valueCheckedAt ? `Ultima verifica ${w.valueCheckedAt}: oltre 6 mesi.` : 'Valore stimato senza data di verifica.', action: 'verify' })
    }
    if (w.quantity > 0 && !w.location.trim())
      add({ id: `posizione:${w.id}`, wineId: w.id, priority: 'bassa', category: 'Posizione', title: `${label}: posizione mancante`, detail: 'Assegna posto/scaffale per ritrovarla subito.', action: 'edit' })
  }

  const byKey = new Map<string, Wine[]>()
  for (const w of active) {
    const key = `${norm(w.name)}|${norm(w.producer)}|${w.vintage ?? ''}`
    byKey.set(key, [...(byKey.get(key) ?? []), w])
  }
  for (const group of byKey.values()) if (group.length > 1)
    add({ id: `duplicato:${group.map((w) => w.id).sort().join('-')}`, wineId: group[0].id, priority: 'media', category: 'Duplicati', title: `Probabile duplicato: ${group[0].name}`, detail: `${group.length} schede con stesso nome/produttore/annata: unisci le quantità in una scheda.`, action: 'open' })

  const byLocation = new Map<string, Wine[]>()
  for (const w of active) if (w.location.trim()) {
    const key = norm(w.location)
    byLocation.set(key, [...(byLocation.get(key) ?? []), w])
  }
  for (const [loc, group] of byLocation) if (group.length > 1 && !/posti|e\s+\d/i.test(loc))
    add({ id: `posdup:${loc}`, wineId: group[0].id, priority: 'bassa', category: 'Posizione', title: `Posizione condivisa: ${group[0].location}`, detail: `${group.length} referenze nello stesso posto: verifica che sia voluto.`, action: 'open' })

  const lastByWine = new Map<string, Tasting>()
  for (const t of state.tastings) if (t.wineId && (!lastByWine.has(t.wineId) || t.date > lastByWine.get(t.wineId)!.date)) lastByWine.set(t.wineId, t)
  for (const [wineId, t] of lastByWine) {
    const w = state.wines.find((x) => x.id === wineId)
    if (!w || w.quantity === 0) continue
    const ageMonths = monthsBetween(new Date(t.date), now)
    if (ageMonths > 12 && !t.rebuy)
      add({ id: `riacquisto:${wineId}`, wineId, priority: 'bassa', category: 'Degustazioni', title: `${w.name}: degustazione vecchia senza riacquisto`, detail: `Ultima degustazione ${t.date}, nessuna intenzione di riacquisto registrata.`, action: 'open' })
  }

  const order: Record<AlertPriority, number> = { alta: 0, media: 1, bassa: 2 }
  alerts.sort((a, b) => order[a.priority] - order[b.priority] || a.title.localeCompare(b.title, 'it'))
  const counts = { alta: 0, media: 0, bassa: 0 }
  for (const a of alerts) counts[a.priority]++
  const penalty = counts.alta * 8 + counts.media * 3 + counts.bassa * 1
  const denominator = Math.max(1, active.length)
  const healthScore = Math.max(0, Math.min(100, Math.round(100 - penalty / denominator * 4)))
  return { alerts, healthScore, counts, checkedAt: now.toISOString() }
}

export interface WeeklySummary { lastCheck: string | null; newAlerts: number; due: boolean }
export function weeklySummary(report: MaintenanceReport, previous: { checkedAt: string; alertIds: string[] } | null, now = new Date()): WeeklySummary {
  if (!previous) return { lastCheck: null, newAlerts: report.alerts.length, due: true }
  const known = new Set(previous.alertIds)
  return {
    lastCheck: previous.checkedAt,
    newAlerts: report.alerts.filter((a) => !known.has(a.id)).length,
    due: now.getTime() - new Date(previous.checkedAt).getTime() >= 7 * DAY,
  }
}
