import { supabase } from './supabase'
import { AuthRequiredError } from './auth-state'
import { SEED_WINES } from './seed'
import type { CellarState, Tasting, Wine, Wish } from './types'

const LS_KEY = 'cantinero-state-v1'

function demoState(): CellarState {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (raw) { const st = JSON.parse(raw) as CellarState; for (const w of st.wines) if (w.labelPath?.startsWith('data:')) w.photoUrl = w.labelPath; return st }
  } catch { /* stato corrotto: riparte dal seed */ }
  return { wines: SEED_WINES, tastings: [], wishlist: [] }
}

function saveDemo(state: CellarState) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)) } catch { /* storage pieno/non disponibile */ }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const wineFromRow = (r: any): Wine => ({
  id: r.id, name: r.name, producer: r.producer ?? '', vintage: r.vintage, type: r.type,
  region: r.region ?? '', denomination: r.denomination ?? '', grapes: r.grapes ?? '',
  quantity: r.quantity, formatMl: r.format_ml, purchasePriceCents: r.purchase_price_cents,
  estimatedValueCents: r.estimated_value_cents, drinkFrom: r.drink_from, drinkTo: r.drink_to,
  location: r.location ?? '', pairings: r.pairings ?? '', notes: r.notes ?? '',
  valueCheckedAt: r.value_checked_at, valueSource: r.value_source ?? '',
  peakFrom: r.peak_from ?? null, peakTo: r.peak_to ?? null,
  servingTempC: r.serving_temp_c ?? '', decantMinutes: r.decant_minutes ?? null,
  glass: r.glass ?? '', alcohol: r.alcohol ?? null, labelPath: r.label_path ?? null,
})
const wineToRow = (w: Wine, ownerId: string) => ({
  owner_id: ownerId, name: w.name, producer: w.producer, vintage: w.vintage, type: w.type,
  region: w.region, denomination: w.denomination, grapes: w.grapes, quantity: w.quantity,
  format_ml: w.formatMl, purchase_price_cents: w.purchasePriceCents,
  estimated_value_cents: w.estimatedValueCents, drink_from: w.drinkFrom, drink_to: w.drinkTo,
  location: w.location, pairings: w.pairings, notes: w.notes,
  value_checked_at: w.valueCheckedAt, value_source: w.valueSource,
  peak_from: w.peakFrom ?? null, peak_to: w.peakTo ?? null,
  serving_temp_c: w.servingTempC ?? '', decant_minutes: w.decantMinutes ?? null,
  glass: w.glass ?? '', alcohol: w.alcohol ?? null,
  label_path: w.labelPath && !w.labelPath.startsWith('data:') ? w.labelPath : null,
})

export interface Store {
  mode: 'demo' | 'supabase'
  userEmail: string | null
  load(): Promise<CellarState>
  saveWine(w: Wine): Promise<Wine>
  deleteWine(id: string): Promise<void>
  saveWinePhoto(wine: Wine, png: Blob): Promise<Wine>
  saveTasting(t: Tasting): Promise<void>
  saveWish(w: Wish): Promise<void>
  deleteWish(id: string): Promise<void>
  signIn(email: string, password: string): Promise<void>
  signInWithGoogle(): Promise<void>
  signUp(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  /** True se esiste una sessione (anche appena tornata da OAuth). */
  hasSession(): Promise<boolean>
  /** Notifica login/logout; ritorna la funzione di unsubscribe. */
  onAuthChange(cb: (signedIn: boolean) => void): () => void
}

class DemoStore implements Store {
  mode = 'demo' as const
  userEmail = null
  private state = demoState()
  async load() { return this.state }
  private commit() { saveDemo(this.state); return this.state }
  async saveWine(w: Wine) {
    const i = this.state.wines.findIndex((x) => x.id === w.id)
    if (i >= 0) this.state.wines[i] = w; else this.state.wines.push(w)
    this.commit(); return w
  }
  async deleteWine(id: string) { this.state.wines = this.state.wines.filter((w) => w.id !== id); this.commit() }
  async saveWinePhoto(wine: Wine, png: Blob) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsDataURL(png)
    })
    return this.saveWine({ ...wine, labelPath: dataUrl, photoUrl: dataUrl })
  }
  async saveTasting(t: Tasting) { this.state.tastings.unshift(t); this.commit() }
  async saveWish(w: Wish) { this.state.wishlist.unshift(w); this.commit() }
  async deleteWish(id: string) { this.state.wishlist = this.state.wishlist.filter((w) => w.id !== id); this.commit() }
  async signIn() { throw new Error('Modalità demo: imposta VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY per il login.') }
  async signInWithGoogle() { return this.signIn() }
  async signUp() { return this.signIn() }
  async signOut() { /* demo */ }
  async hasSession() { return true }
  onAuthChange() { return () => {} }
}

class SupabaseStore implements Store {
  mode = 'supabase' as const
  userEmail: string | null = null
  private userId: string | null = null

  async hasSession() {
    const { data } = await supabase!.auth.getSession()
    return !!data.session
  }
  onAuthChange(cb: (signedIn: boolean) => void) {
    const { data } = supabase!.auth.onAuthStateChange((_event, session) => cb(!!session))
    return () => data.subscription.unsubscribe()
  }
  private async requireUser() {
    // Prima la sessione locale (gestisce anche il ritorno OAuth con token
    // in hash): se manca è un problema di login, non di dati.
    if (!(await this.hasSession())) throw new AuthRequiredError()
    const { data, error } = await supabase!.auth.getUser()
    if (error || !data.user) throw error ?? new AuthRequiredError()
    this.userId = data.user.id; this.userEmail = data.user.email ?? null
    return data.user
  }

  async load(): Promise<CellarState> {
    await this.requireUser()
    const [wines, tastings, wishlist] = await Promise.all([
      supabase!.from('wines').select('*').order('name'),
      supabase!.from('tastings').select('*').order('date', { ascending: false }),
      supabase!.from('wishlist').select('*').order('created_at', { ascending: false }),
    ])
    for (const r of [wines, tastings, wishlist]) if (r.error) throw r.error
    const mapped = (wines.data ?? []).map(wineFromRow)
    const paths = mapped.map((w) => w.labelPath).filter((x): x is string => !!x)
    if (paths.length) {
      const { data: signed } = await supabase!.storage.from('labels').createSignedUrls(paths, 60 * 60 * 12)
      const byPath = new Map((signed ?? []).map((x) => [x.path, x.signedUrl]))
      for (const w of mapped) if (w.labelPath) w.photoUrl = byPath.get(w.labelPath) ?? null
    }
    return {
      wines: mapped,
      tastings: (tastings.data ?? []).map((r: any) => ({
        id: r.id, wineId: r.wine_id, wineName: r.wine_name, date: r.date, score: r.score,
        visual: r.visual ?? '', nose: r.nose ?? '', palate: r.palate ?? '', notes: r.notes ?? '',
        occasion: r.occasion ?? '', food: r.food ?? '', aromas: r.aromas ?? [],
        evolution: r.evolution ?? '', readiness: r.readiness ?? '', balance: r.balance ?? '',
        persistence: r.persistence ?? '', summary: r.summary ?? '', rebuy: r.rebuy ?? '',
        servingTempC: r.serving_temp_c ?? '', decantMinutes: r.decant_minutes ?? null,
      })),
      wishlist: (wishlist.data ?? []).map((r: any) => ({
        id: r.id, name: r.name, producer: r.producer ?? '', vintage: r.vintage, notes: r.notes ?? '',
      })),
    }
  }

  async saveWine(w: Wine): Promise<Wine> {
    const user = await this.requireUser()
    const row = wineToRow(w, user.id)
    const isNew = w.id.startsWith('new-') || w.id.startsWith('seed-')
    const q = isNew
      ? supabase!.from('wines').insert(row).select().single()
      : supabase!.from('wines').update(row).eq('id', w.id).select().single()
    const { data, error } = await q
    if (error) throw error
    return wineFromRow(data)
  }

  async deleteWine(id: string) {
    const { error } = await supabase!.from('wines').delete().eq('id', id)
    if (error) throw error
  }
  async saveWinePhoto(wine: Wine, png: Blob) {
    const user = await this.requireUser()
    const path = `${user.id}/${wine.id}.png`
    const { error } = await supabase!.storage.from('labels')
      .upload(path, png, { contentType: 'image/png', upsert: true })
    if (error) throw error
    const saved = await this.saveWine({ ...wine, labelPath: path })
    const { data } = await supabase!.storage.from('labels').createSignedUrl(path, 60 * 60 * 12)
    return { ...saved, photoUrl: data?.signedUrl ?? null }
  }

  async saveTasting(t: Tasting) {
    const user = await this.requireUser()
    const { error } = await supabase!.from('tastings').insert({
      owner_id: user.id, wine_id: t.wineId && !t.wineId.startsWith('seed-') ? t.wineId : null,
      wine_name: t.wineName, date: t.date, score: t.score,
      visual: t.visual, nose: t.nose, palate: t.palate, notes: t.notes,
      occasion: t.occasion ?? '', food: t.food ?? '', aromas: t.aromas ?? [],
      evolution: t.evolution ?? '', readiness: t.readiness ?? '', balance: t.balance ?? '',
      persistence: t.persistence ?? '', summary: t.summary ?? '', rebuy: t.rebuy ?? '',
      serving_temp_c: t.servingTempC ?? '', decant_minutes: t.decantMinutes ?? null,
    })
    if (error) throw error
  }

  async saveWish(w: Wish) {
    const user = await this.requireUser()
    const { error } = await supabase!.from('wishlist').insert({
      owner_id: user.id, name: w.name, producer: w.producer, vintage: w.vintage, notes: w.notes,
    })
    if (error) throw error
  }

  async deleteWish(id: string) {
    const { error } = await supabase!.from('wishlist').delete().eq('id', id)
    if (error) throw error
  }

  async signIn(email: string, password: string) {
    const { error } = await supabase!.auth.signInWithPassword({ email, password })
    if (error) throw error
  }
  async signInWithGoogle() {
    const { error } = await supabase!.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    })
    if (error) throw error
  }
  async signUp(email: string, password: string) {
    const { error } = await supabase!.auth.signUp({ email, password })
    if (error) throw error
  }
  async signOut() { await supabase!.auth.signOut(); this.userEmail = null; this.userId = null }
}

export const store: Store = supabase ? new SupabaseStore() : new DemoStore()
export const uid = () => `new-${crypto.randomUUID()}`
