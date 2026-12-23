import { supabase } from './supabase'
import { AuthRequiredError } from './auth-state'
import { SEED_WINES } from './seed'
import type { CellarState, Tasting, Wine, Wish } from './types'
import { cellarLabel, normalizeEmail, type CellarAccess, type CellarRole, type Collaborator, type GuestRole, type PendingInvite } from './collaborators'
import { catalogRowToCandidate, catalogSearchText, normalizeCatalogText, wineToCatalogPayload, type CatalogRow } from './wine-catalog'
import type { WineCandidate } from './wine-candidates'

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
  /** Cantine accessibili (propria + condivise) e quella attiva. */
  cellars: CellarAccess[]
  activeRole: CellarRole
  activeCellarId: string | null
  setActiveCellar(ownerId: string): void
  collaborators(): Promise<{ collaborators: Collaborator[]; invites: PendingInvite[] }>
  inviteCollaborator(email: string, role: GuestRole): Promise<void>
  setCollaboratorRole(guestId: string, role: GuestRole): Promise<void>
  removeCollaborator(guestId: string): Promise<void>
  setInviteRole(id: string, role: GuestRole): Promise<void>
  revokeInvite(id: string): Promise<void>
  load(): Promise<CellarState>
  searchCatalog(query: string): Promise<WineCandidate[]>
  learnCatalog(wine: Wine, candidate?: WineCandidate | null): Promise<void>
  importCatalog(onProgress?: (done: number, total: number) => void): Promise<number>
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
  cellars: CellarAccess[] = [{ ownerId: 'demo', role: 'owner', label: 'Mia cantina' }]
  activeRole: CellarRole = 'owner'
  activeCellarId: string | null = 'demo'
  setActiveCellar() { /* demo: una sola cantina */ }
  async collaborators() { return { collaborators: [], invites: [] } }
  async inviteCollaborator(): Promise<void> { throw new Error('Modalità demo: collega Supabase per invitare collaboratori.') }
  async setCollaboratorRole(): Promise<void> { throw new Error('Modalità demo.') }
  async removeCollaborator(): Promise<void> { throw new Error('Modalità demo.') }
  async setInviteRole(): Promise<void> { throw new Error('Modalità demo.') }
  async revokeInvite(): Promise<void> { throw new Error('Modalità demo.') }
  private state = demoState()
  async load() { return this.state }
  async searchCatalog(query: string): Promise<WineCandidate[]> {
    const q = normalizeCatalogText(query)
    if (q.length < 3) return []
    const tokens = q.split(' ').filter((t) => t.length > 2)
    return this.state.wines
      .map((wine) => {
        const haystack = catalogSearchText([wine.producer, wine.name, wine.denomination, wine.region, wine.grapes])
        const hits = tokens.filter((token) => haystack.includes(token)).length
        const score = tokens.length ? hits / tokens.length : 0
        return { wine, score }
      })
      .filter(({ score }) => score >= 0.34)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map(({ wine, score }) => ({
        id: `catalog-demo-${wine.id}`, catalogId: wine.id, name: wine.name,
        producer: wine.producer || null, vintage: wine.vintage,
        denomination: wine.denomination || null, region: wine.region || null,
        formatMl: wine.formatMl, confidence: Math.min(0.98, 0.55 + score * 0.43),
        photoUrl: wine.photoUrl ?? null, thumbnailUrl: wine.photoUrl ?? null,
        source: 'Catalogo Cantinero', reason: 'Già presente nella tua cantina.', exactLabel: score >= 0.9,
      }))
  }
  async learnCatalog(): Promise<void> { /* demo: la bottiglia salvata è già il catalogo locale */ }
  async importCatalog(): Promise<number> { throw new Error('Modalità demo: collega Supabase per importare il catalogo.') }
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
  cellars: CellarAccess[] = []
  activeRole: CellarRole = 'owner'
  activeCellarId: string | null = null
  private userId: string | null = null
  private activeOwnerId: string | null = null
  setActiveCellar(ownerId: string) {
    const c = this.cellars.find((x) => x.ownerId === ownerId)
    if (c) { this.activeOwnerId = c.ownerId; this.activeCellarId = c.ownerId; this.activeRole = c.role }
  }
  private ownerId(userId: string) { return this.activeOwnerId ?? userId }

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

  private async refreshCellars(userId: string) {
    // Inviti ricevuti per email diventano collaborazioni al primo accesso.
    // Se la migrazione inviti non è ancora eseguita, non bloccare l'app.
    const claim = await supabase!.rpc('claim_cellar_invites')
    if (claim.error && !/claim_cellar_invites|function/i.test(claim.error.message)) throw claim.error
    const { data: guests, error } = await supabase!.from('cellar_guests')
      .select('owner_id, role').eq('guest_id', userId)
    if (error) throw error
    const shared = (guests ?? []) as { owner_id: string; role: GuestRole }[]
    const profiles = new Map<string, { display_name: string; email: string }>()
    if (shared.length) {
      const { data } = await supabase!.from('profiles')
        .select('id, display_name, email').in('id', shared.map((g) => g.owner_id))
      for (const r of (data ?? []) as any[]) profiles.set(r.id, r)
    }
    this.cellars = [
      { ownerId: userId, role: 'owner' as const, label: cellarLabel('owner', '', '') },
      ...shared.map((g) => ({
        ownerId: g.owner_id, role: g.role,
        label: cellarLabel(g.role, profiles.get(g.owner_id)?.display_name ?? '', profiles.get(g.owner_id)?.email ?? ''),
      })),
    ]
    if (!this.cellars.some((c) => c.ownerId === this.activeOwnerId)) this.setActiveCellar(userId)
    else this.setActiveCellar(this.activeOwnerId!)
  }

  async collaborators() {
    const user = await this.requireUser()
    const [guests, invites] = await Promise.all([
      supabase!.from('cellar_guests').select('guest_id, role').eq('owner_id', user.id),
      supabase!.from('cellar_invites').select('id, email, role, created_at').eq('owner_id', user.id).order('created_at'),
    ])
    if (guests.error) throw guests.error
    if (invites.error) throw new Error(`Inviti non disponibili: esegui la migrazione in supabase/schema.sql (${invites.error.message})`)
    const rows = (guests.data ?? []) as { guest_id: string; role: GuestRole }[]
    const profiles = new Map<string, { display_name: string; email: string }>()
    if (rows.length) {
      const { data } = await supabase!.from('profiles')
        .select('id, display_name, email').in('id', rows.map((g) => g.guest_id))
      for (const r of (data ?? []) as any[]) profiles.set(r.id, r)
    }
    return {
      collaborators: rows.map((g) => ({
        guestId: g.guest_id, role: g.role,
        email: profiles.get(g.guest_id)?.email ?? '', name: profiles.get(g.guest_id)?.display_name ?? '',
      })),
      invites: ((invites.data ?? []) as any[]).map((r) => ({ id: r.id, email: r.email, role: r.role, createdAt: r.created_at })),
    }
  }
  async inviteCollaborator(email: string, role: GuestRole) {
    const user = await this.requireUser()
    const { error } = await supabase!.from('cellar_invites')
      .upsert({ owner_id: user.id, email: normalizeEmail(email), role }, { onConflict: 'owner_id,email' })
    if (error) throw error
  }
  async setCollaboratorRole(guestId: string, role: GuestRole) {
    const user = await this.requireUser()
    const { error } = await supabase!.from('cellar_guests').update({ role })
      .eq('owner_id', user.id).eq('guest_id', guestId)
    if (error) throw error
  }
  async removeCollaborator(guestId: string) {
    const user = await this.requireUser()
    const { error } = await supabase!.from('cellar_guests').delete()
      .eq('owner_id', user.id).eq('guest_id', guestId)
    if (error) throw error
  }
  async setInviteRole(id: string, role: GuestRole) {
    const user = await this.requireUser()
    const { error } = await supabase!.from('cellar_invites').update({ role })
      .eq('owner_id', user.id).eq('id', id)
    if (error) throw error
  }
  async revokeInvite(id: string) {
    const user = await this.requireUser()
    const { error } = await supabase!.from('cellar_invites').delete()
      .eq('owner_id', user.id).eq('id', id)
    if (error) throw error
  }

  async load(): Promise<CellarState> {
    const user = await this.requireUser()
    await this.refreshCellars(user.id)
    const owner = this.ownerId(user.id)
    const [wines, tastings, wishlist] = await Promise.all([
      supabase!.from('wines').select('*').eq('owner_id', owner).order('name'),
      supabase!.from('tastings').select('*').eq('owner_id', owner).order('date', { ascending: false }),
      supabase!.from('wishlist').select('*').eq('owner_id', owner).order('created_at', { ascending: false }),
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

  async searchCatalog(query: string): Promise<WineCandidate[]> {
    const q = query.trim()
    if (q.length < 3) return []
    const { data, error } = await supabase!.rpc('search_wine_catalog', { query_text: q, max_results: 6 })
    if (error) {
      // Prima della migrazione catalogo l'app continua con la ricerca web.
      if (/search_wine_catalog|wine_catalog|function|schema cache/i.test(error.message)) return []
      throw error
    }
    return ((data ?? []) as CatalogRow[]).map(catalogRowToCandidate)
  }

  async learnCatalog(wine: Wine, candidate?: WineCandidate | null): Promise<void> {
    await this.requireUser()
    const { error } = await supabase!.rpc('learn_wine_catalog', { payload: wineToCatalogPayload(wine, candidate) })
    if (error && !/learn_wine_catalog|wine_catalog|function|schema cache/i.test(error.message)) throw error
  }

  async importCatalog(onProgress?: (done: number, total: number) => void): Promise<number> {
    const user = await this.requireUser()
    const res = await fetch('/catalog-seed.json')
    if (!res.ok) throw new Error(`Seed catalogo non raggiungibile (HTTP ${res.status}).`)
    const rows = await res.json() as Record<string, unknown>[]
    let done = 0
    for (let i = 0; i < rows.length; i += 250) {
      const batch = rows.slice(i, i + 250).map((row) => ({ ...row, created_by: user.id }))
      const { error } = await supabase!.from('wine_catalog')
        .upsert(batch, { onConflict: 'source,source_id' })
      if (error) throw new Error(`Import catalogo interrotto a ${done}/${rows.length}: ${error.message}`)
      done += batch.length
      onProgress?.(done, rows.length)
    }
    return done
  }

  async saveWine(w: Wine): Promise<Wine> {
    const user = await this.requireUser()
    const row = wineToRow(w, this.ownerId(user.id))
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
    const path = `${this.ownerId(user.id)}/${wine.id}.png`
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
      owner_id: this.ownerId(user.id), wine_id: t.wineId && !t.wineId.startsWith('seed-') ? t.wineId : null,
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
      owner_id: this.ownerId(user.id), name: w.name, producer: w.producer, vintage: w.vintage, notes: w.notes,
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
  async signOut() { await supabase!.auth.signOut(); this.userEmail = null; this.userId = null; this.cellars = []; this.activeOwnerId = null; this.activeCellarId = null; this.activeRole = 'owner' }
}

export const store: Store = supabase ? new SupabaseStore() : new DemoStore()
export const uid = () => `new-${crypto.randomUUID()}`
