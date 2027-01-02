import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { eur, stats } from './lib/cellar'
import {
  AIS_SCALES, AROMA_FAMILIES, MATURITY_META, maturityCurve, maturityPosition,
  maturityState, openNowOrder, personalRating, servingAdvice, sommelierSummary,
  tasteProfile, type MaturityState,
} from './lib/sommelier'
import { store, uid } from './lib/store'
import { isDemoMode } from './lib/supabase'
import { phaseAfterLoad, type AppPhase } from './lib/auth-state'
import type { CellarState, Tasting, Wine, Wish } from './lib/types'
import { BulkPhotoCompleter, PhotoFinder } from './PhotoFinder'
import { LabelScanner, type ScanDraft } from './LabelScanner'
import { VoiceAdd } from './VoiceAdd'
import { Pairing } from './Pairing'
import { InviteFriendSection } from './Invite'
import { isInviteLocation } from './lib/invite'
import { Icon } from './Icon'
import { InstallPrompt, UpdateBanner } from './InstallPrompt'
import { wineFromVoice, type VoiceDraft } from './lib/voice-add'
import { wineFromScan, type ScanLabelResult } from './lib/scan-label'
import type { WineCandidate } from './lib/wine-candidates'
import { finalAssessment, tastingGuidance, type TastingStep } from './lib/ai-guidance'
import { maintenanceReport, weeklySummary, type MaintenanceAlert } from './lib/maintenance'
import { ROLE_LABEL, inviteError, inviteText, permissions, type Collaborator, type GuestRole, type PendingInvite } from './lib/collaborators'

type Tab = 'oggi' | 'cantina' | 'degusta' | 'abbinamenti' | 'altro'
const TABS: { id: Tab; label: string }[] = [
  { id: 'oggi', label: 'Oggi' },
  { id: 'cantina', label: 'Cantina' },
  { id: 'degusta', label: 'Degusta' },
  { id: 'abbinamenti', label: 'Abbinamenti' },
  { id: 'altro', label: 'Altro' },
]
const TYPE_LABEL: Record<Wine['type'], string> = { rosso: 'Rosso', bianco: 'Bianco', rosato: 'Rosato', spumante: 'Spumante', dolce: 'Dolce', altro: 'Altro' }
const STATE_ORDER: MaturityState[] = ['oltre', 'declino', 'matura', 'apogeo', 'pronta', 'affinamento', 'giovane', 'ignota']


/** Conferma in-app in due tocchi: window.confirm non è affidabile in PWA/webview. */
function ConfirmButton({ label, confirmLabel, className, onConfirm }: {
  label: string; confirmLabel: string; className?: string; onConfirm: () => void
}) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 4000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <button type="button" className={className} aria-live="polite"
      onClick={() => { if (armed) { setArmed(false); onConfirm() } else setArmed(true) }}>
      {armed ? confirmLabel : label}
    </button>
  )
}

export function MaturityBadge({ wine, big }: { wine: Wine; big?: boolean }) {
  const st = maturityState(wine)
  const m = MATURITY_META[st]
  return (
    <span className={`badge ${big ? 'big-badge' : ''}`} style={{ ['--badge' as string]: m.color }} title={`${m.ais}. ${m.advice}`}>
      {m.label}
      {wine.drinkFrom ? <span className="badge-window"> {wine.drinkFrom}–{wine.drinkTo}</span> : null}
    </span>
  )
}

export default function App() {
  const [tab, setTab] = useState<Tab>('oggi')
  const [state, setState] = useState<CellarState | null>(null)
  const [error, setError] = useState('')
  const [phase, setPhase] = useState<AppPhase>('loading')
  const [selected, setSelected] = useState<Wine | null>(null)
  const [editing, setEditing] = useState<Wine | null>(null)
  const [tasteWineId, setTasteWineId] = useState('')
  const [photoWine, setPhotoWine] = useState<Wine | null>(null)
  const [scanning, setScanning] = useState(false)
  const [voicing, setVoicing] = useState(false)
  const [scanInfo, setScanInfo] = useState<{ result: ScanLabelResult; preview: string; source?: string | null; photoFromCatalog?: boolean } | null>(null)
  const [savedNotice, setSavedNotice] = useState('')
  const [pendingPhoto, setPendingPhoto] = useState<Blob | null>(null)
  const [pendingCatalog, setPendingCatalog] = useState<WineCandidate | null | undefined>(undefined)

  const loadingRef = useRef(false)
  const reload = useCallback(async () => {
    if (loadingRef.current) return
    loadingRef.current = true
    try {
      const hasSession = isDemoMode || await store.hasSession()
      if (!hasSession) { setPhase('login'); return }
      try {
        setState(await store.load()); setError(''); setPhase('ready')
      } catch (e) {
        // Sessione presente ma dati non caricati (es. schema Supabase non
        // ancora eseguito): errore reale con Riprova/Esci, mai login,
        // altrimenti dopo Google si rientra in loop.
        setError(e instanceof Error ? e.message : 'Errore di caricamento')
        setPhase(phaseAfterLoad(true, e))
      }
    } finally {
      loadingRef.current = false
      // Pulisci token/errori OAuth dall'URL dopo averli processati.
      if (/access_token=|error_description=/.test(window.location.hash)) {
        history.replaceState(null, '', window.location.pathname + window.location.search)
      }
    }
  }, [])
  useEffect(() => {
    void reload()
    return store.onAuthChange((signedIn) => {
      if (signedIn) void reload()
      else { setState(null); setPhase('login') }
    })
  }, [reload])

  if (phase === 'login') return <Login onDone={reload} />
  if (phase === 'load-error') return (
    <div className="splash login">
      <h1>Cantinero</h1>
      <p>Accesso riuscito{store.userEmail ? ` come ${store.userEmail}` : ''}, ma non riesco a caricare i dati della cantina.</p>
      <p className="banner error">{error}</p>
      <p className="muted">Se lo schema Supabase non è ancora stato eseguito, le tabelle mancano: esegui supabase/schema.sql e poi supabase/seed.sql, quindi riprova.</p>
      <button className="primary big" onClick={() => { setPhase('loading'); void reload() }}>Riprova</button>
      <button onClick={async () => { await store.signOut(); setState(null); setPhase('login') }}>Esci</button>
    </div>
  )
  if (!state) return <div className="splash"><h1>Cantinero</h1><p>{error || 'Apro la cantina…'}</p></div>

  const s = stats(state.wines)
  const perms = permissions(store.activeRole)
  const switchCellar = async (ownerId: string) => { store.setActiveCellar(ownerId); setSelected(null); setEditing(null); setPhotoWine(null); await reload() }
  const saveWine = async (w: Wine) => {
    let saved = await store.saveWine(w)
    if (pendingPhoto) { try { saved = await store.saveWinePhoto(saved, pendingPhoto) } catch { /* scheda salvata, foto riprovabile da Trova foto */ } setPendingPhoto(null); setScanInfo(null) }
    if (pendingCatalog !== undefined) {
      try { await store.learnCatalog(saved, pendingCatalog) } catch { /* catalogo: apprendimento best effort, scheda già salvata */ }
      setPendingCatalog(undefined)
    }
    setState((st) => st && ({ ...st, wines: st.wines.some((x) => x.id === w.id) ? st.wines.map((x) => x.id === w.id ? saved : x) : [...st.wines, saved] }))
    setEditing(null); setSelected(saved)
    setSavedNotice(`✓ Salvata in cantina: ${saved.name}${saved.vintage ? ` ${saved.vintage}` : ''} ×${saved.quantity}`)
  }
  const adjust = async (w: Wine, delta: number) => saveWine({ ...w, quantity: Math.max(0, w.quantity + delta) })

  return (
    <div className="app">
      <header>
        <div>
          <h1>Cantinero</h1>
          <p>{s.bottles} bottiglie · {s.references} referenze · valore {eur(s.totalValueCents)} su {s.valuedBottles} valutate</p>
        </div>
        {perms.canEdit && <div className="row header-actions"><InstallPrompt compact /><button onClick={() => setVoicing(true)}><Icon name="mic" /> Voce</button><button onClick={() => setScanning(true)}><Icon name="camera" /> Etichetta</button><button className="primary" onClick={() => { setScanInfo(null); setPendingPhoto(null); setPendingCatalog(undefined); setEditing(blankWine()) }}><Icon name="plus" /> Bottiglia</button></div>}
      </header>
      <UpdateBanner />
      {!isDemoMode && store.cellars.length > 1 && (
        <label className="cellar-switch">Cantina
          <select value={store.activeCellarId ?? store.cellars[0].ownerId} onChange={(e) => void switchCellar(e.target.value)} aria-label="Seleziona cantina">
            {store.cellars.map((c) => <option key={c.ownerId} value={c.ownerId}>{c.label}</option>)}
          </select>
        </label>
      )}
      {!isDemoMode && store.activeRole !== 'owner' && <p className="banner">Stai guardando una cantina condivisa: {ROLE_LABEL[store.activeRole]}.</p>}
      {isDemoMode && <p className="banner">Modalità demo locale: i dati restano su questo dispositivo. Collega Supabase per sincronizzarli (vedi README).</p>}
      {error && <p className="banner error">{error}</p>}
      {savedNotice && <p className="banner saved-notice" role="status">{savedNotice}<button type="button" aria-label="Chiudi conferma" onClick={() => setSavedNotice('')}>×</button></p>}

      {state.wines.length === 0 && perms.canEdit && store.activeRole === 'owner' && (
        <div className="hero onboarding">
          <p className="hero-kicker">Benvenuto in Cantinero</p>
          <h3>La tua cantina personale è pronta</h3>
          <p className="muted">È vuota e separata da quella di chi ti ha invitato. Aggiungi la prima bottiglia: scansiona l'etichetta e l'IA compila la scheda dal catalogo vini, oppure inseriscila a mano.</p>
          <div className="row wrap">
            <button className="primary" onClick={() => setScanning(true)}><Icon name="camera" /> Scansiona etichetta</button>
            <button onClick={() => { setScanInfo(null); setPendingPhoto(null); setPendingCatalog(undefined); setEditing(blankWine()) }}><Icon name="plus" /> Aggiungi a mano</button>
          </div>
        </div>
      )}
      <main>
        {tab === 'oggi' && <Oggi state={state} canEdit={perms.canEdit} onOpen={setSelected} onTaste={(w) => { setTasteWineId(w.id); setTab('degusta') }} onMaintenance={() => setTab('altro')} />}
        {tab === 'cantina' && <Cantina wines={state.wines} tastings={state.tastings} canEdit={perms.canEdit} onOpen={setSelected} onScan={() => setScanning(true)} onVoice={() => setVoicing(true)} />}
        {tab === 'degusta' && !perms.canEdit && (
          <section><h2>Degustazioni</h2><p className="banner">Sola lettura: puoi leggere lo storico, ma non salvare nuove degustazioni in questa cantina.</p>
          {state.tastings.length === 0 ? <p className="muted">Ancora nessuna degustazione.</p> : state.tastings.map((t) => <TastingRow key={t.id} t={t} />)}</section>
        )}
        {tab === 'degusta' && perms.canEdit && (
          <Degusta wines={state.wines} tastings={state.tastings} initialWineId={tasteWineId} onSave={async (t, wine) => {
            await store.saveTasting(t)
            if (wine) await adjust(wine, -1)
            setState((st) => st && ({ ...st, tastings: [t, ...st.tastings] }))
          }} />
        )}
        {tab === 'abbinamenti' && <Pairing wines={state.wines} onOpen={setSelected} />}
        {tab === 'altro' && (
          <Altro state={state} canEdit={perms.canEdit} canDelete={perms.canDelete} onOpen={setSelected} onPhoto={setPhotoWine} onEditWine={setEditing} onPhotoSaved={(w) => setState((st) => st && ({ ...st, wines: st.wines.map((x) => x.id === w.id ? w : x) }))}
            onSaveWine={async (w) => { const saved = await store.saveWine(w); setState((st) => st && ({ ...st, wines: st.wines.map((x) => x.id === saved.id ? saved : x) })) }}
            onWish={async (w) => { await store.saveWish(w); setState((st) => st && ({ ...st, wishlist: [w, ...st.wishlist] })) }}
            onDeleteWish={async (id) => { await store.deleteWish(id); setState((st) => st && ({ ...st, wishlist: st.wishlist.filter((x) => x.id !== id) })) }} />
        )}
      </main>

      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            <Icon name={t.id} />{t.label}
          </button>
        ))}
      </nav>

      {selected && !editing && (
        <WineDetail wine={selected} canEdit={perms.canEdit} canDelete={perms.canDelete} tastings={state.tastings} onClose={() => setSelected(null)} onEdit={() => setEditing(selected)}
          onAdjust={(d) => adjust(selected, d)}
          onTaste={() => { setTasteWineId(selected.id); setSelected(null); setTab('degusta') }}
          onPhoto={() => setPhotoWine(selected)}
          onDelete={async () => { await store.deleteWine(selected.id); setState((st) => st && ({ ...st, wines: st.wines.filter((x) => x.id !== selected.id) })); setSelected(null) }} />
      )}
      {photoWine && <PhotoFinder key={photoWine.id} wine={photoWine} onClose={() => setPhotoWine(null)} onSaved={(w) => {
        setState((st) => st && ({ ...st, wines: st.wines.map((x) => x.id === w.id ? w : x) })); setSelected(w)
      }} />}
      {scanning && <LabelScanner onClose={() => setScanning(false)} onResult={(d: ScanDraft) => {
        setScanning(false); setScanInfo({ result: d.result, preview: d.preview, source: d.catalog?.source ?? null, photoFromCatalog: d.photoFromCatalog }); setPendingPhoto(d.photo); setPendingCatalog(d.catalog ?? null)
        setEditing(wineFromScan(blankWine(), d.result))
      }} />}
      {voicing && <VoiceAdd onClose={() => setVoicing(false)} onConfirm={(d: VoiceDraft) => {
        setVoicing(false); setScanInfo(null); setPendingPhoto(null); setPendingCatalog(undefined); setEditing(wineFromVoice(blankWine(), d))
      }} />}
      {editing && <WineForm wine={editing} scanInfo={scanInfo} onClose={() => { setEditing(null); setScanInfo(null); setPendingPhoto(null); setPendingCatalog(undefined) }} onSave={saveWine} />}
    </div>
  )
}

function blankWine(): Wine {
  return { id: uid(), name: '', producer: '', vintage: null, type: 'rosso', region: '', denomination: '', grapes: '', quantity: 1, formatMl: 750, purchasePriceCents: null, estimatedValueCents: null, drinkFrom: null, drinkTo: null, location: '', pairings: '', notes: '', valueCheckedAt: null, valueSource: '' }
}

function Oggi({ state, canEdit, onOpen, onTaste, onMaintenance }: { state: CellarState; canEdit: boolean; onOpen: (w: Wine) => void; onTaste: (w: Wine) => void; onMaintenance: () => void }) {
  const maint = maintenanceReport(state)
  const ordered = openNowOrder(state.wines)
  const groups = STATE_ORDER.map((st) => ({ st, wines: ordered.filter((w) => maturityState(w) === st) })).filter((g) => g.wines.length)
  const counts = STATE_ORDER.map((st) => ({ st, n: state.wines.filter((w) => w.quantity > 0 && maturityState(w) === st).reduce((a, w) => a + w.quantity, 0) })).filter((c) => c.n)
  const total = counts.reduce((a, c) => a + c.n, 0) || 1
  const hero = ordered[0]
  return (
    <section>
      <h2>Stato evolutivo della cantina</h2>
      <div className="maturity-bar" role="img" aria-label={counts.map((c) => `${MATURITY_META[c.st].label} ${c.n}`).join(', ')}>
        {counts.map((c) => <span key={c.st} style={{ width: `${(c.n / total) * 100}%`, background: MATURITY_META[c.st].color }} title={`${MATURITY_META[c.st].label}: ${c.n} bottiglie`} />)}
      </div>
      <p className="legend">{counts.map((c) => <span key={c.st}><i style={{ background: MATURITY_META[c.st].color }} />{MATURITY_META[c.st].label} {c.n}</span>)}</p>

      {hero && (
        <div className="hero">
          <p className="hero-kicker">Il sommelier consiglia stasera</p>
          <h3>{hero.name}{hero.vintage ? ` ${hero.vintage}` : ''}</h3>
          <p><MaturityBadge wine={hero} big /> <span className="muted">{MATURITY_META[maturityState(hero)].advice}</span></p>
          <p className="muted">Servizio: {servingAdvice(hero).temp} · decantazione {servingAdvice(hero).decant.toLowerCase()} · {servingAdvice(hero).glass.toLowerCase()}</p>
          <div className="row">
            {canEdit && <button className="primary" onClick={() => onTaste(hero)}>Degustala ora</button>}
            <button onClick={() => onOpen(hero)}>Scheda</button>
          </div>
        </div>
      )}

      <h2>Da aprire ora, per urgenza</h2>
      {groups.filter((g) => ['oltre', 'declino', 'matura', 'apogeo', 'pronta'].includes(g.st)).map((g) => (
        <div key={g.st}>
          <h3 className="group-title" style={{ color: MATURITY_META[g.st].color }}>{MATURITY_META[g.st].label} <small className="muted">— {MATURITY_META[g.st].ais}</small></h3>
          {g.wines.map((w) => <WineCard key={w.id} wine={w} tastings={state.tastings} onOpen={onOpen} />)}
        </div>
      ))}
      {groups.filter((g) => ['affinamento', 'giovane', 'ignota'].includes(g.st)).map((g) => (
        <div key={g.st}>
          <h3 className="group-title" style={{ color: MATURITY_META[g.st].color }}>{MATURITY_META[g.st].label} <small className="muted">— {MATURITY_META[g.st].advice}</small></h3>
          {g.wines.map((w) => <WineCard key={w.id} wine={w} tastings={state.tastings} onOpen={onOpen} />)}
        </div>
      ))}

      <div className="hero maintenance-hero">
        <p className="hero-kicker">Manutenzione proattiva</p>
        <h3>Salute cantina {maint.healthScore}/100</h3>
        <p className="muted">{maint.alerts.length} alert: {maint.counts.alta} alta priorità, {maint.counts.media} media, {maint.counts.bassa} bassa. Controlli locali immediati, notifiche solo in app.</p>
        <button className="primary" onClick={onMaintenance}>Apri manutenzione</button>
      </div>
      <h2>Ultime degustazioni</h2>
      {state.tastings.length === 0
        ? <div className="empty"><strong>Nessuna degustazione</strong>Apri una bottiglia e raccontala in «Degusta».</div>
        : state.tastings.slice(0, 5).map((t) => <TastingRow key={t.id} t={t} />)}
    </section>
  )
}

function WineCard({ wine, tastings, onOpen }: { wine: Wine; tastings?: Tasting[]; onOpen: (w: Wine) => void }) {
  const rating = tastings ? personalRating(wine.id, tastings) : null
  return (
    <button className="card" onClick={() => onOpen(wine)}>
      {wine.photoUrl ? <img className="card-photo" src={wine.photoUrl} alt="" loading="lazy" decoding="async" /> : <span className="bottle-placeholder" aria-hidden><Icon name="bottle" /></span>}
      <span className="card-main">
        <strong>{wine.name}{wine.vintage ? ` ${wine.vintage}` : ''}</strong>
        <small>{[wine.producer, wine.denomination || wine.region, wine.location].filter(Boolean).join(' · ')}</small>
        <span className="card-badges"><MaturityBadge wine={wine} />{rating != null && <span className="rating">★ {rating.toFixed(1)} tuo voto</span>}</span>
      </span>
      <span className="card-side"><strong>×{wine.quantity}</strong><small>{eur(wine.estimatedValueCents)}</small></span>
    </button>
  )
}

function Cantina({ wines, tastings, canEdit, onOpen, onScan, onVoice }: { wines: Wine[]; tastings: Tasting[]; canEdit: boolean; onOpen: (w: Wine) => void; onScan: () => void; onVoice: () => void }) {
  const [q, setQ] = useState('')
  const [type, setType] = useState('tutti')
  const [stateFilter, setStateFilter] = useState('tutti')
  const [sort, setSort] = useState('urgenza')
  const filtered = useMemo(() => {
    const list = wines
      .filter((w) => type === 'tutti' || w.type === type)
      .filter((w) => stateFilter === 'tutti' || maturityState(w) === stateFilter)
      .filter((w) => `${w.name} ${w.producer} ${w.region} ${w.denomination} ${w.grapes} ${w.location}`.toLowerCase().includes(q.toLowerCase()))
    if (sort === 'urgenza') return openNowOrder(list)
    if (sort === 'valore') return [...list].sort((a, b) => (b.estimatedValueCents ?? -1) - (a.estimatedValueCents ?? -1))
    if (sort === 'annata') return [...list].sort((a, b) => (a.vintage ?? 9999) - (b.vintage ?? 9999))
    return [...list].sort((a, b) => a.name.localeCompare(b.name, 'it'))
  }, [wines, q, type, stateFilter, sort])
  return (
    <section>
      <h2>Cantina</h2>
      {canEdit && <p className="row"><button className="primary" onClick={onVoice}><Icon name="mic" /> Aggiungi con la voce</button><button onClick={onScan}><Icon name="camera" /> Scansiona etichetta</button></p>}
      <div className="filters">
        <input type="search" placeholder="Cerca vino, produttore, regione, posto…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="filters wrap">
        <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)} aria-label="Stato evolutivo">
          <option value="tutti">Ogni stato</option>
          {STATE_ORDER.map((st) => <option key={st} value={st}>{MATURITY_META[st].label}</option>)}
        </select>
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Tipologia">
          <option value="tutti">Ogni tipologia</option>
          {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordina">
          <option value="urgenza">Urgenza di apertura</option>
          <option value="nome">Nome</option>
          <option value="annata">Annata</option>
          <option value="valore">Valore</option>
        </select>
      </div>
      <p className="muted">{filtered.length} referenze · {filtered.reduce((n, w) => n + w.quantity, 0)} bottiglie</p>
      {filtered.map((w) => <WineCard key={w.id} wine={w} tastings={tastings} onOpen={onOpen} />)}
      {filtered.length === 0 && <div className="empty"><strong>Nessun vino trovato</strong>Prova a cambiare ricerca o filtri.</div>}
    </section>
  )
}

function MaturityCurve({ wine }: { wine: Wine }) {
  const pts = maturityCurve(wine)
  const pos = maturityPosition(wine)
  if (!pts.length || pos == null) return <p className="muted">Curva di maturazione non stimabile: imposta finestra di consumo e annata.</p>
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${(100 - p.y).toFixed(1)}`).join(' ')
  const year = new Date().getFullYear()
  const yAt = pts.reduce((best, p) => Math.abs(p.x - pos) < Math.abs(best.x - pos) ? p : best, pts[0]).y
  return (
    <figure className="curve">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`Curva di maturazione, oggi ${year}: ${MATURITY_META[maturityState(wine)].label}`}>
        <path d={`${path} L100,100 L0,100 Z`} className="curve-area" />
        <path d={path} className="curve-line" />
        <line x1={pos} y1="0" x2={pos} y2="100" className="curve-now" />
        <circle cx={pos} cy={100 - yAt} r="2.6" className="curve-dot" />
      </svg>
      <figcaption>
        <span>{wine.vintage ?? ''} vendemmia</span>
        <span>finestra {wine.drinkFrom}–{wine.drinkTo}</span>
        <span>oggi {year}</span>
      </figcaption>
    </figure>
  )
}

function WineDetail({ wine, canEdit, canDelete, tastings, onClose, onEdit, onAdjust, onTaste, onDelete, onPhoto }: { wine: Wine; canEdit: boolean; canDelete: boolean; tastings: Tasting[]; onClose: () => void; onEdit: () => void; onAdjust: (d: number) => void; onTaste: () => void; onDelete: () => void; onPhoto: () => void }) {
  const st = maturityState(wine)
  const meta = MATURITY_META[st]
  const advice = servingAdvice(wine)
  const rating = personalRating(wine.id, tastings)
  const mine = tastings.filter((t) => t.wineId === wine.id)
  return (
    <div className="sheet" role="dialog" aria-label={wine.name}>
      <button className="close" onClick={onClose} aria-label="Chiudi">×</button>
      <h2>{wine.name}{wine.vintage ? ` ${wine.vintage}` : ''}</h2>
      <p className="muted">{[wine.producer, wine.denomination, wine.region].filter(Boolean).join(' · ')}</p>
      <p><MaturityBadge wine={wine} big /> {rating != null && <span className="rating">★ {rating.toFixed(1)} tuo voto ({mine.length} degustazioni)</span>}</p>
      <p className="ais-note"><strong>{meta.ais}.</strong> {meta.advice}</p>
      {wine.photoUrl && <div className="detail-photo checker"><img src={wine.photoUrl} alt={`Bottiglia ${wine.name}`} decoding="async" /></div>}
      {canEdit && <div className="row"><button onClick={onPhoto}><Icon name="camera" /> {wine.photoUrl ? 'Cambia foto' : 'Trova foto'}</button></div>}
      <MaturityCurve wine={wine} />
      <dl>
        <div><dt>Tipologia</dt><dd>{TYPE_LABEL[wine.type]} · {wine.formatMl} ml{wine.alcohol ? ` · ${wine.alcohol}% vol` : ''}</dd></div>
        <div><dt>Vitigni</dt><dd>{wine.grapes || '—'}</dd></div>
        <div><dt>Posizione</dt><dd>{wine.location || '—'}</dd></div>
        <div><dt>Valore stimato</dt><dd>{eur(wine.estimatedValueCents)}{wine.valueCheckedAt ? ` (verificato ${wine.valueCheckedAt})` : ''}</dd></div>
        <div><dt>Prezzo acquisto</dt><dd>{eur(wine.purchasePriceCents)}</dd></div>
        <div><dt>Abbinamenti</dt><dd>{wine.pairings || '—'}</dd></div>
      </dl>
      <h3 className="group-title plain">Servizio da sommelier</h3>
      <dl>
        <div><dt>Temperatura</dt><dd>{advice.temp}</dd></div>
        <div><dt>Decantazione</dt><dd>{advice.decant}</dd></div>
        <div><dt>Calice</dt><dd>{advice.glass}</dd></div>
        <div><dt>Apertura</dt><dd>{advice.openBefore}</dd></div>
      </dl>
      {wine.valueSource && <p className="muted small">Fonte valore: {wine.valueSource}</p>}
      {wine.notes && <p className="notes">{wine.notes}</p>}
      {mine.length > 0 && <><h3 className="group-title plain">Le tue degustazioni</h3>{mine.map((t) => <TastingRow key={t.id} t={t} />)}</>}
      <div className="row">
        <span>Bottiglie: <strong>{wine.quantity}</strong></span>
        {canEdit && <><button onClick={() => onAdjust(-1)} disabled={wine.quantity === 0}>−1 aperta</button>
        <button onClick={() => onAdjust(1)}>+1</button></>}
      </div>
      <div className="row">
        {canEdit && <button className="primary" onClick={onTaste} disabled={wine.quantity === 0}><Icon name="glass" /> Degusta con il Sommelier</button>}
        {canEdit && <button onClick={onEdit}>Modifica</button>}
        {canDelete && <ConfirmButton className="danger" label="Elimina" confirmLabel={`Conferma elimina ${wine.name}`} onConfirm={() => void onDelete()} />}
      </div>
    </div>
  )
}

function WineForm({ wine, scanInfo, onClose, onSave }: { wine: Wine; scanInfo?: { result: ScanLabelResult; preview: string; source?: string | null; photoFromCatalog?: boolean } | null; onClose: () => void; onSave: (w: Wine) => Promise<void> }) {
  const [f, setF] = useState(wine)
  const set = (k: keyof Wine, v: string) => setF((prev) => ({ ...prev, [k]: v }))
  const num = (k: keyof Wine, v: string) => setF((prev) => ({ ...prev, [k]: v === '' ? null : Number(v) }))
  const unc = (k: string) => scanInfo?.result.uncertainFields.includes(k) ? 'uncertain' : undefined
  const money = (k: 'purchasePriceCents' | 'estimatedValueCents', v: string) =>
    setF((prev) => ({ ...prev, [k]: v === '' ? null : Math.round(Number(v.replace(',', '.')) * 100) }))
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    setSaving(true); setSaveError('')
    try { await onSave(f) }
    catch (err) { setSaveError(err instanceof Error ? err.message : 'Salvataggio non riuscito: riprova.'); setSaving(false) }
  }
  return (
    <form className="sheet" onSubmit={submit}>
      <button type="button" className="close" onClick={onClose} aria-label="Chiudi">×</button>
      {scanInfo && <p className="hero-kicker">Aggiungi bottiglia · Passo 2 di 2</p>}
      <h2>{scanInfo ? 'Verifica la bottiglia' : wine.name ? 'Modifica bottiglia' : 'Nuova bottiglia'}</h2>
      {scanInfo && (
        <div className="scan-result oeni-confirm">
          {scanInfo.preview
            ? <img src={scanInfo.preview} alt={scanInfo.photoFromCatalog ? 'Foto dal catalogo' : 'Foto da salvare'} />
            : <span className="oeni-confirm-nophoto"><Icon name="bottle" /></span>}
          <div>
            <strong>{f.name || 'Vino da verificare'}{f.vintage ? ` ${f.vintage}` : ''}</strong>
            <p>{[f.producer, f.denomination || f.region].filter(Boolean).join(' · ') || 'Produttore da verificare'}</p>
            <p className="oeni-confirm-meta">
              {scanInfo.photoFromCatalog ? 'Foto e dati dal catalogo' : scanInfo.source ? `Dati: ${scanInfo.source}` : 'Dati letti dall’etichetta'}
              {' · '}confidenza <strong>{Math.round(scanInfo.result.confidence * 100)}%</strong>
            </p>
            <p>Ultime modifiche qui sotto, poi salva. I campi evidenziati sono incerti.</p>
          </div>
        </div>
      )}
      <label className={unc('name')}>Nome *<input required value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
      <label className={unc('producer')}>Produttore<input value={f.producer} onChange={(e) => set('producer', e.target.value)} /></label>
      <div className="grid2">
        <label className={unc('vintage')}>Annata<input type="number" value={f.vintage ?? ''} onChange={(e) => num('vintage', e.target.value)} /></label>
        <label className={unc('type')}>Tipologia<select value={f.type} onChange={(e) => set('type', e.target.value)}>
          {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className={unc('region')}>Regione<input value={f.region} onChange={(e) => set('region', e.target.value)} /></label>
        <label className={unc('denomination')}>Denominazione<input value={f.denomination} onChange={(e) => set('denomination', e.target.value)} /></label>
        <label className={unc('grapes')}>Vitigni<input value={f.grapes} onChange={(e) => set('grapes', e.target.value)} /></label>
        <label>Quantità<input type="number" min="0" value={f.quantity} onChange={(e) => num('quantity', e.target.value)} /></label>
        <label className={unc('formatMl')}>Formato ml<input type="number" value={f.formatMl} onChange={(e) => num('formatMl', e.target.value)} /></label>
        <label className={unc('alcohol')}>Alcol % vol<input type="number" step="0.1" min="0" max="30" value={f.alcohol ?? ''} onChange={(e) => num('alcohol', e.target.value)} /></label>
        <label>Posizione<input value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="Posto 12" /></label>
        <label>Prezzo acquisto €<input inputMode="decimal" defaultValue={f.purchasePriceCents != null ? f.purchasePriceCents / 100 : ''} onChange={(e) => money('purchasePriceCents', e.target.value)} /></label>
        <label>Valore stimato €<input inputMode="decimal" defaultValue={f.estimatedValueCents != null ? f.estimatedValueCents / 100 : ''} onChange={(e) => money('estimatedValueCents', e.target.value)} /></label>
        <label>Bere da<input type="number" value={f.drinkFrom ?? ''} onChange={(e) => num('drinkFrom', e.target.value)} /></label>
        <label>Bere entro<input type="number" value={f.drinkTo ?? ''} onChange={(e) => num('drinkTo', e.target.value)} /></label>
        <label>Apogeo da (facoltativo)<input type="number" value={f.peakFrom ?? ''} onChange={(e) => num('peakFrom', e.target.value)} /></label>
        <label>Apogeo a (facoltativo)<input type="number" value={f.peakTo ?? ''} onChange={(e) => num('peakTo', e.target.value)} /></label>
        <label>Temperatura servizio<input value={f.servingTempC ?? ''} onChange={(e) => set('servingTempC', e.target.value)} placeholder="16–18 °C" /></label>
        <label>Decantazione minuti<input type="number" min="0" value={f.decantMinutes ?? ''} onChange={(e) => num('decantMinutes', e.target.value)} /></label>
      </div>
      {f.drinkFrom && f.drinkTo ? <p><MaturityBadge wine={f} big /> <span className="muted">{MATURITY_META[maturityState(f)].advice}</span></p> : null}
      <label>Abbinamenti<input value={f.pairings} onChange={(e) => set('pairings', e.target.value)} /></label>
      <label>Note<textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} rows={3} /></label>
      {saveError && <p className="banner error" role="alert">{saveError}</p>}
      <div className="scan-footer">
        <button className="primary big" type="submit" disabled={saving}>{saving ? 'Salvo…' : scanInfo ? 'Salva in cantina' : 'Salva'}</button>
      </div>
    </form>
  )
}

/* ---------- Degustazione Sommelier AI ---------- */

const STEPS = ['Prepara', 'Vista', 'Olfatto', 'Gusto', 'Finale'] as const

function Degusta({ wines, tastings, initialWineId, onSave }: { wines: Wine[]; tastings: Tasting[]; initialWineId: string; onSave: (t: Tasting, wine: Wine | null) => Promise<void> }) {
  const [wineId, setWineId] = useState(initialWineId)
  const [step, setStep] = useState(0)
  const [score, setScore] = useState<number | null>(null)
  const [sel, setSel] = useState<Record<string, string>>({})
  const [aromas, setAromas] = useState<string[]>([])
  const [free, setFree] = useState({ visual: '', nose: '', palate: '', notes: '', occasion: '', food: '' })
  const [rebuy, setRebuy] = useState<Tasting['rebuy']>('')
  const [scale, setScale] = useState(false)
  const [done, setDone] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiNote, setAiNote] = useState('')
  const [summaryOverride, setSummaryOverride] = useState('')
  const wine = wines.find((w) => w.id === wineId) ?? null
  useEffect(() => { if (initialWineId) { setWineId(initialWineId); setStep(0) } }, [initialWineId])

  const pick = (label: string, option: string) =>
    setSel((s) => ({ ...s, [label]: s[label] === option ? '' : option }))
  const joinScale = (labels: readonly { label: string }[]) =>
    labels.map((l) => sel[l.label]).filter(Boolean).join(', ')
  const draft: Partial<Tasting> = {
    wineName: wine ? `${wine.name}${wine.vintage ? ` ${wine.vintage}` : ''}` : '',
    visual: [joinScale(AIS_SCALES.visual), free.visual].filter(Boolean).join(' — '),
    nose: [joinScale(AIS_SCALES.nose), free.nose].filter(Boolean).join(' — '),
    palate: [joinScale(AIS_SCALES.palate), free.palate].filter(Boolean).join(' — '),
    aromas, score, rebuy, food: free.food, occasion: free.occasion, notes: free.notes,
    balance: sel['Equilibrio'] ?? '', persistence: sel['Persistenza'] ?? '',
    evolution: wine ? MATURITY_META[maturityState(wine)].ais : '',
    readiness: wine ? MATURITY_META[maturityState(wine)].label : '',
  }
  const localSummary = wine ? sommelierSummary(draft, wine) : ''
  const guidance = wine ? tastingGuidance(wine, step as TastingStep) : null
  const assessment = wine ? finalAssessment(wine, draft) : null
  const summary = summaryOverride || localSummary
  const feedback = !wine ? 'Scegli una bottiglia: ti guido come in una degustazione AIS, un senso alla volta.'
    : step === 0 ? `${MATURITY_META[maturityState(wine)].ais}. ${MATURITY_META[maturityState(wine)].advice}`
    : step === 1 ? 'Osserva contro luce bianca, calice inclinato: limpidezza, colore, archetti della consistenza.'
    : step === 2 ? 'Prima a calice fermo, poi roteando: intensità, complessità e famiglie aromatiche.'
    : step === 3 ? 'Un sorso, aria in bocca: struttura, tannini, freschezza, equilibrio e persistenza in secondi.'
    : 'Tira le somme: voto, abbinamento, intenzione di riacquisto. La scheda narrativa si compone da sola.'

  const askAi = async () => {
    if (!wine) return
    setAiBusy(true); setAiNote('')
    try {
      const res = await fetch('/api/sommelier', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'tasting', wine, tasting: draft, guidance, assessment }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.summary) { setSummaryOverride(data.summary); setAiNote('Scheda narrativa rifinita dal Sommelier AI.') }
      else setAiNote(data.error ? `Sommelier AI non riuscito: ${data.error}. Resta guida e scheda locale, già complete.` : 'Sommelier AI non riuscito: resta guida e scheda locale, già complete.')
    } catch { setAiNote('API non raggiungibile in locale/demo: resta la scheda locale, già completa.') }
    finally { setAiBusy(false) }
  }

  const scaleGroup = (group: readonly { label: string; options: readonly string[] }[]) => group.map((g) => (
    <div key={g.label} className="scale-group">
      <p className="scale-label">{g.label}{sel[g.label] ? <span className="muted"> · {sel[g.label]}</span> : <span className="muted"> · non valutato</span>}</p>
      <div className="chips">
        {g.options.map((o) => (
          <button type="button" key={o} className={sel[g.label] === o ? 'chip on' : 'chip'} onClick={() => pick(g.label, o)}>{o}</button>
        ))}
      </div>
    </div>
  ))

  return (
    <section>
      <h2>Degustazione con il Sommelier</h2>
      <div className="sommelier-box" aria-live="polite"><span className="icon-badge" aria-hidden><Icon name="glass" /></span><p>{feedback}</p></div>
      <label>Bottiglia
        <select value={wineId} onChange={(e) => { setWineId(e.target.value); setStep(0); setSummaryOverride('') }}>
          <option value="">Scegli dalla cantina…</option>
          {openNowOrder(wines).map((w) => (
            <option key={w.id} value={w.id}>{w.name}{w.vintage ? ` ${w.vintage}` : ''} — {MATURITY_META[maturityState(w)].label} (×{w.quantity})</option>
          ))}
        </select>
      </label>

      {wine && (
        <>
          <ol className="steps" aria-label="Passi degustazione">
            {STEPS.map((label, i) => (
              <li key={label}><button type="button" className={i === step ? 'step on' : i < step ? 'step done' : 'step'} onClick={() => setStep(i)}>{i + 1}. {label}</button></li>
            ))}
          </ol>
          <div className="progress"><span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
          {guidance && <div className="ai-guidance" aria-live="polite">
            <p className="hero-kicker">Sommelier AI locale · {guidance.title}</p>
            <p>{guidance.prompt}</p>
            <div className="chips">{guidance.expected.map((x) => <span key={x} className={aromas.includes(x) ? 'chip on' : 'chip expected'}>{x}{aromas.includes(x) ? ' ✓' : ''}</span>)}</div>
            <ul>{guidance.questions.map((q) => <li key={q}>{q}</li>)}</ul>
          </div>}

          {step === 0 && (
            <fieldset><legend>Preparazione e servizio</legend>
              <p><MaturityBadge wine={wine} big /></p>
              <MaturityCurve wine={wine} />
              <dl>
                <div><dt>Temperatura</dt><dd>{servingAdvice(wine).temp}</dd></div>
                <div><dt>Decantazione</dt><dd>{servingAdvice(wine).decant}</dd></div>
                <div><dt>Calice</dt><dd>{servingAdvice(wine).glass}</dd></div>
                <div><dt>Apertura</dt><dd>{servingAdvice(wine).openBefore}</dd></div>
                <div><dt>Posizione</dt><dd>{wine.location || '—'}</dd></div>
                <div><dt>Abbinamenti noti</dt><dd>{wine.pairings || '—'}</dd></div>
              </dl>
              <div className="grid2">
                <label>Occasione<input placeholder="Cena con Albana, domenica…" value={free.occasion} onChange={(e) => setFree({ ...free, occasion: e.target.value })} /></label>
                <label>Piatto in tavola<input placeholder="Tagliata, arrosticini…" value={free.food} onChange={(e) => setFree({ ...free, food: e.target.value })} /></label>
              </div>
            </fieldset>
          )}
          {step === 1 && (
            <fieldset><legend>Esame visivo</legend>
              {scaleGroup(AIS_SCALES.visual)}
              <input placeholder="Note libere vista (facoltativo)" value={free.visual} onChange={(e) => setFree({ ...free, visual: e.target.value })} />
            </fieldset>
          )}
          {step === 2 && (
            <fieldset><legend>Esame olfattivo — ruota degli aromi</legend>
              {scaleGroup(AIS_SCALES.nose)}
              {AROMA_FAMILIES.map((fam) => (
                <div key={fam.family} className="scale-group">
                  <p className="scale-label">{fam.family}</p>
                  <div className="chips">
                    {fam.aromas.map((a) => (
                      <button type="button" key={a} className={aromas.includes(a) ? 'chip on' : 'chip'}
                        onClick={() => setAromas((xs) => xs.includes(a) ? xs.filter((x) => x !== a) : [...xs, a])}>{a}</button>
                    ))}
                  </div>
                </div>
              ))}
              <input placeholder="Note libere olfatto (facoltativo)" value={free.nose} onChange={(e) => setFree({ ...free, nose: e.target.value })} />
            </fieldset>
          )}
          {step === 3 && (
            <fieldset><legend>Esame gusto-olfattivo</legend>
              {scaleGroup(AIS_SCALES.palate)}
              <input placeholder="Note libere gusto (facoltativo)" value={free.palate} onChange={(e) => setFree({ ...free, palate: e.target.value })} />
            </fieldset>
          )}
          {step === 4 && (
            <fieldset><legend>Finale: giudizio e scheda narrativa</legend>
              <div className="stars">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button type="button" key={n} aria-label={`${n} stelle`} className={score != null && n <= score ? 'on' : ''} onClick={() => setScore(score === n ? null : n)}>★</button>
                ))}
                <span className="muted">{score ? `${score}/5` : 'non valutato'}</span>
              </div>
              <p className="scale-label">Lo ricompreresti?</p>
              <div className="chips">
                {([['si', 'Sì, ricompra'], ['forse', 'Forse'], ['no', 'No']] as const).map(([v, l]) => (
                  <button type="button" key={v} className={rebuy === v ? 'chip on' : 'chip'} onClick={() => setRebuy(rebuy === v ? '' : v)}>{l}</button>
                ))}
              </div>
              <label>Conclusioni libere<textarea rows={2} value={free.notes} onChange={(e) => setFree({ ...free, notes: e.target.value })} /></label>
              <div className="summary-box">
                <p className="hero-kicker">Scheda del sommelier</p>
                <p>{summary}</p>
                {assessment && <div className="assessment">
                  <p><strong>Voto suggerito: {assessment.suggestedScore}/5</strong> — {assessment.rationale} Decidi tu con le stelle.</p>
                  <p>{assessment.expectedVsObserved}</p>
                  <p>{assessment.evolution}</p>
                  <p>{assessment.pairing}</p>
                  {score == null && <button type="button" onClick={() => setScore(assessment.suggestedScore)}>Usa voto suggerito</button>}
                </div>}
                <button type="button" disabled={aiBusy} onClick={askAi}>{aiBusy ? 'Il Sommelier AI sta scrivendo…' : 'Rifinisci con Sommelier AI'}</button>
                {aiNote && <p className="muted small">{aiNote}</p>}
              </div>
              <label className="check"><input type="checkbox" checked={scale} onChange={(e) => setScale(e.target.checked)} /> Scala una bottiglia dalla cantina</label>
            </fieldset>
          )}

          <div className="row nav-row">
            <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>← Indietro</button>
            {step < STEPS.length - 1
              ? <button type="button" className="primary" onClick={() => setStep(step + 1)}>Avanti: {STEPS[step + 1]} →</button>
              : (
                <button type="button" className="primary" onClick={async () => {
                  await onSave({
                    id: uid(), wineId: wine.id, wineName: draft.wineName!, date: new Date().toISOString().slice(0, 10),
                    score, visual: draft.visual ?? '', nose: draft.nose ?? '', palate: draft.palate ?? '', notes: free.notes,
                    occasion: free.occasion, food: free.food, aromas, evolution: draft.evolution, readiness: draft.readiness,
                    balance: draft.balance, persistence: draft.persistence, summary, rebuy,
                    servingTempC: servingAdvice(wine).temp,
                  }, scale ? wine : null)
                  setDone(`Degustazione di ${wine.name} salvata nello storico.`); setWineId(''); setStep(0); setScore(null)
                  setSel({}); setAromas([]); setRebuy(''); setSummaryOverride('')
                  setFree({ visual: '', nose: '', palate: '', notes: '', occasion: '', food: '' })
                }}>Salva degustazione</button>
              )}
          </div>
        </>
      )}
      {done && <p className="banner">{done}</p>}
      <h2>Storico degustazioni</h2>
      {tastings.length === 0 ? <p className="muted">Ancora nessuna degustazione.</p> : tastings.map((t) => <TastingRow key={t.id} t={t} />)}
    </section>
  )
}

function TastingRow({ t }: { t: Tasting }) {
  return (
    <div className="card static">
      <span className="card-main">
        <strong>{t.wineName}</strong>
        <small>{t.date}{t.score ? ` · ${'★'.repeat(t.score)}` : ''}{t.readiness ? ` · ${t.readiness}` : ''}{t.occasion ? ` · ${t.occasion}` : ''}{t.food ? ` · con ${t.food}` : ''}{t.rebuy === 'si' ? ' · da ricomprare' : ''}</small>
        {t.aromas?.length ? <small>Aromi: {t.aromas.join(', ')}</small> : null}
        {t.summary ? <small className="summary-text">{t.summary}</small>
          : [t.visual, t.nose, t.palate, t.notes].filter(Boolean).map((x, i) => <small key={i}>{x}</small>)}
      </span>
    </div>
  )
}


function Altro({ state, canEdit, canDelete, onOpen, onPhoto, onEditWine, onPhotoSaved, onSaveWine, onWish, onDeleteWish }: { state: CellarState; canEdit: boolean; canDelete: boolean; onOpen: (w: Wine) => void; onPhoto: (w: Wine) => void; onEditWine: (w: Wine) => void; onPhotoSaved: (w: Wine) => void; onSaveWine: (w: Wine) => Promise<void>; onWish: (w: Wish) => Promise<void>; onDeleteWish: (id: string) => Promise<void> }) {
  const s = stats(state.wines)
  const profile = tasteProfile(state.tastings, state.wines)
  const by = (key: (w: Wine) => string) => {
    const m = new Map<string, number>()
    for (const w of state.wines) if (w.quantity > 0) m.set(key(w), (m.get(key(w)) ?? 0) + w.quantity)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }
  const [wish, setWish] = useState('')
  const bars = (rows: { name: string; count: number }[]) => {
    const max = Math.max(1, ...rows.map((r) => r.count))
    return rows.map((r) => (
      <div className="bar-row" key={r.name}><span>{r.name}</span><div className="bar"><span style={{ width: `${(r.count / max) * 100}%` }} /></div><strong>{r.count}</strong></div>
    ))
  }
  return (
    <section>
      <h2>Statistiche</h2>
      <div className="statgrid">
        <div><strong>{s.bottles}</strong><small>bottiglie</small></div>
        <div><strong>{s.references}</strong><small>referenze</small></div>
        <div><strong>{eur(s.totalValueCents)}</strong><small>valore su {s.valuedBottles} valutate</small></div>
        <div><strong>{eur(s.investedCents)}</strong><small>investito noto su {s.investedBottles}</small></div>
        <div><strong>{profile.avgScore ? profile.avgScore.toFixed(1) : '—'}</strong><small>voto medio tuo</small></div>
        <div><strong>{state.tastings.length}</strong><small>degustazioni</small></div>
      </div>
      <h3 className="group-title plain">Per stato evolutivo</h3>
      {bars(STATE_ORDER.map((st) => ({ name: MATURITY_META[st].label, count: state.wines.filter((w) => w.quantity > 0 && maturityState(w) === st).reduce((a, w) => a + w.quantity, 0) })).filter((r) => r.count))}
      <h3 className="group-title plain">Per tipologia</h3>
      {bars(by((w) => TYPE_LABEL[w.type]).map(([name, count]) => ({ name, count })))}
      <h3 className="group-title plain">Per regione</h3>
      {bars(by((w) => w.region || '—').slice(0, 8).map(([name, count]) => ({ name, count })))}

      <h2>Il tuo profilo di gusto</h2>
      <p className="ais-note">{profile.insight}</p>
      {profile.topAromas.length > 0 && <><h3 className="group-title plain">Aromi che riconosci più spesso</h3>{bars(profile.topAromas)}</>}
      {profile.topTypes.length > 0 && <p className="muted">{profile.topTypes.map((t) => `${TYPE_LABEL[t.name as Wine['type']] ?? t.name}: ${t.count} degustazioni${t.avg ? `, voto medio ${t.avg.toFixed(1)}` : ''}`).join(' · ')}</p>}
      {profile.rebuyRate != null && <p className="muted">Ricomprare: sì nel {Math.round(profile.rebuyRate * 100)}% delle degustazioni valutate.</p>}

      <h2>Wishlist</h2>
      {canEdit && <form className="row" onSubmit={async (e) => { e.preventDefault(); if (wish.trim()) { await onWish({ id: uid(), name: wish.trim(), producer: '', vintage: null, notes: '' }); setWish('') } }}>
        <input placeholder="Vino desiderato" value={wish} onChange={(e) => setWish(e.target.value)} />
        <button className="primary" type="submit">Aggiungi</button>
      </form>}
      {state.wishlist.map((w) => (
        <div className="card static" key={w.id}>
          <span className="card-main"><strong>{w.name}</strong>{w.notes && <small>{w.notes}</small>}</span>
          {canDelete && <button onClick={() => onDeleteWish(w.id)}>Rimuovi</button>}
        </div>
      ))}

      <CatalogImportSection canEdit={canEdit} />
      <BulkPhotoCompleter wines={state.wines} canEdit={canEdit} onSaved={onPhotoSaved} onReview={onPhoto} />
      <MaintenanceSection state={state} canEdit={canEdit} onOpen={onOpen} onPhoto={onPhoto} onEditWine={onEditWine} onSaveWine={onSaveWine} />
      <InviteFriendSection />
      <CollaboratorsSection />
      <h2>App sul telefono</h2>
      <InstallPrompt />
      <h2>Dati</h2>
      <p className="muted">{isDemoMode
        ? 'Modalità demo: dati salvati solo su questo dispositivo. Collega Supabase (README) per account, sincronizzazione e ospiti.'
        : `Collegato a Supabase${store.userEmail ? ` come ${store.userEmail}` : ''}.`}</p>
      {!isDemoMode && <button onClick={async () => { await store.signOut(); location.reload() }}>Esci</button>}
      <button onClick={() => {
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cantinero-export.json'; a.click()
      }}>Esporta JSON</button>
    </section>
  )
}


function CatalogImportSection({ canEdit }: { canEdit: boolean }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const run = async () => {
    setBusy(true); setMsg('Scarico il catalogo…')
    try {
      const total = await store.importCatalog((done, all) => setMsg(`Importo il catalogo: ${done.toLocaleString('it-IT')} / ${all.toLocaleString('it-IT')} vini…`))
      setMsg(`Catalogo importato: ${total.toLocaleString('it-IT')} vini Open Food Facts. Ora scansione e ricerca interrogano prima il database locale.`)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Import catalogo non riuscito.')
    } finally { setBusy(false) }
  }
  return (
    <>
      <h2>Catalogo vini</h2>
      <p className="muted">Database locale stile Oeni: 3.092 vini venduti in Italia da Open Food Facts (dati ODbL, immagini CC BY-SA, © Open Food Facts contributors), più le bottiglie che confermi tu. Importalo una volta; rieseguirlo aggiorna senza duplicare.</p>
      {canEdit && !isDemoMode && <button className="primary" disabled={busy} onClick={() => void run()}>{busy ? 'Import in corso…' : 'Importa catalogo vini'}</button>}
      {msg && <p className="banner">{msg}</p>}
    </>
  )
}

function MaintenanceSection({ state, canEdit, onOpen, onPhoto, onEditWine, onSaveWine }: {
  state: CellarState; canEdit: boolean; onOpen: (w: Wine) => void; onPhoto: (w: Wine) => void
  onEditWine: (w: Wine) => void; onSaveWine: (w: Wine) => Promise<void>
}) {
  const report = useMemo(() => maintenanceReport(state), [state])
  const [filter, setFilter] = useState<'tutte' | 'alta' | 'media' | 'bassa'>('tutte')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiText, setAiText] = useState('')
  const [msg, setMsg] = useState('')
  const previous = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('cantinero-maintenance-check') ?? 'null') as { checkedAt: string; alertIds: string[] } | null }
    catch { return null }
  }, [])
  const weekly = weeklySummary(report, previous)
  const markChecked = () => {
    localStorage.setItem('cantinero-maintenance-check', JSON.stringify({ checkedAt: new Date().toISOString(), alertIds: report.alerts.map((a) => a.id) }))
    setMsg('Controllo registrato: il prossimo riepilogo settimanale confronterà i nuovi alert. Notifiche solo in app, nessuna push.')
  }
  const act = async (alert: MaintenanceAlert) => {
    const wine = state.wines.find((w) => w.id === alert.wineId)
    if (!wine) return
    if (alert.action === 'photo') return onPhoto(wine)
    if (alert.action === 'edit' || alert.action === 'edit-window') {
      return onEditWine(alert.suggestedWindow ? { ...wine, ...alert.suggestedWindow } : wine)
    }
    if (alert.action === 'verify' && canEdit) {
      const today = new Date().toISOString().slice(0, 10)
      await onSaveWine({ ...wine, valueCheckedAt: today, notes: `${wine.notes}${wine.notes ? '\n' : ''}Verificata ${today} (manutenzione proattiva).` })
      setMsg(`${wine.name} segnata verificata oggi.`)
      return
    }
    onOpen(wine)
  }
  const askAi = async () => {
    setAiBusy(true); setAiText('')
    try {
      const res = await fetch('/api/sommelier', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'maintenance', maintenance: { healthScore: report.healthScore, counts: report.counts, alerts: report.alerts.slice(0, 30) } }) })
      const data = await res.json().catch(() => ({}))
      setAiText(res.ok && data.summary ? data.summary : data.error ? `Suggerimenti AI non riusciti: ${data.error}. Restano gli alert locali trasparenti qui sotto.` : 'Suggerimenti AI non riusciti: restano gli alert locali trasparenti qui sotto.')
    } catch { setAiText('API non raggiungibile in locale/demo: restano gli alert locali trasparenti qui sotto.') }
    finally { setAiBusy(false) }
  }
  const shown = report.alerts.filter((a) => filter === 'tutte' || a.priority === filter)
  return (
    <>
      <h2>Manutenzione proattiva</h2>
      <div className="hero maintenance-hero">
        <p className="hero-kicker">Salute cantina</p>
        <h3>{report.healthScore}/100</h3>
        <p className="muted">{report.alerts.length} alert · {report.counts.alta} alta · {report.counts.media} media · {report.counts.bassa} bassa priorità.</p>
        <p className="muted">Riepilogo settimanale in app: {weekly.lastCheck ? `ultimo controllo ${weekly.lastCheck.slice(0, 10)}, ${weekly.newAlerts} nuovi alert${weekly.due ? ' — controllo settimanale dovuto' : ''}.` : 'primo controllo, registra per confrontare la prossima settimana.'} Nessuna notifica push.</p>
        <div className="row wrap">
          <button className="primary" onClick={markChecked}>Registra controllo</button>
          <button disabled={aiBusy} onClick={askAi}>{aiBusy ? 'AI sta analizzando…' : 'Suggerimenti AI manutenzione'}</button>
        </div>
        {msg && <p className="banner">{msg}</p>}
        {aiText && <p className="ais-note">{aiText}</p>}
      </div>
      <div className="chips">
        {(['tutte', 'alta', 'media', 'bassa'] as const).map((f) => (
          <button key={f} type="button" className={filter === f ? 'chip on' : 'chip'} onClick={() => setFilter(f)}>{f === 'tutte' ? `Tutte (${report.alerts.length})` : `${f} (${report.counts[f]})`}</button>
        ))}
      </div>
      {shown.length === 0 ? <p className="muted">Nessun alert in questa priorità: cantina in forma.</p> : shown.map((a) => (
        <div className={`card static alert-${a.priority}`} key={a.id}>
          <span className="card-main">
            <strong><span className={`priority-dot ${a.priority}`} aria-hidden />{a.title}</strong>
            <small>{a.category} · priorità {a.priority}</small>
            <small>{a.detail}</small>
          </span>
          <button onClick={() => void act(a)} disabled={!canEdit && a.action !== 'open'}>
            {a.action === 'photo' ? 'Trova foto' : a.action === 'edit-window' ? 'Correggi finestra' : a.action === 'verify' ? 'Segna verificata' : a.action === 'edit' ? 'Correggi' : 'Apri scheda'}
          </button>
        </div>
      ))}
    </>
  )
}

function CollaboratorsSection() {
  const [collaborators, setCollaborators] = useState<Collaborator[]>([])
  const [invites, setInvites] = useState<PendingInvite[]>([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<GuestRole>('viewer')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [loaded, setLoaded] = useState(false)
  const refresh = useCallback(async () => {
    try {
      const r = await store.collaborators()
      setCollaborators(r.collaborators); setInvites(r.invites); setErr('')
    } catch (e) { setErr(e instanceof Error ? e.message : 'Errore collaboratori') }
    finally { setLoaded(true) }
  }, [])
  useEffect(() => { if (!isDemoMode) void refresh() }, [refresh])
  if (isDemoMode) return (
    <><h2>Condividi la mia cantina</h2>
    <p className="muted">In modalità demo non si possono invitare collaboratori: collega Supabase per condividere la cantina.</p></>
  )
  const act = async (fn: () => Promise<void>, ok: string) => {
    setMsg(''); setErr('')
    try { await fn(); await refresh(); setMsg(ok) }
    catch (e) { setErr(e instanceof Error ? e.message : 'Operazione non riuscita') }
  }
  const copyInvite = async (forEmail: string, r: GuestRole) => {
    const text = inviteText(window.location.origin, r, store.userEmail)
    try { await navigator.clipboard.writeText(text); setMsg(`Testo invito per ${forEmail} copiato: incollalo dove vuoi (WhatsApp, email…).`) }
    catch { setMsg(text) }
  }
  const roleSelect = (value: GuestRole, onChange: (r: GuestRole) => void, label: string) => (
    <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value as GuestRole)}>
      <option value="viewer">Viewer — sola lettura</option>
      <option value="editor">Editor — può modificare</option>
    </select>
  )
  return (
    <>
      <h2>Condividi la mia cantina</h2>
      <p className="muted"><strong>Collaboratori nella tua cantina:</strong> invita per email anche chi non ha ancora un account: al primo accesso con quella email (Google o password) la tua cantina comparirà nel suo selettore. Nessuna email parte in automatico: copia il testo invito e mandalo tu.</p>
      <form className="row wrap" onSubmit={(e) => {
        e.preventDefault()
        const problem = inviteError(email, store.userEmail, collaborators, invites)
        if (problem) { setErr(problem); setMsg(''); return }
        void act(async () => { await store.inviteCollaborator(email, role); await copyInvite(email, role); setEmail('') }, 'Invito creato.')
      }}>
        <input type="email" placeholder="email@esempio.it" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email collaboratore" />
        {roleSelect(role, setRole, 'Ruolo invitato')}
        <button className="primary" type="submit">Invita</button>
      </form>
      {err && <p className="banner error">{err}</p>}
      {msg && <p className="banner">{msg}</p>}
      {loaded && collaborators.length === 0 && invites.length === 0 && !err && <p className="muted">Nessun collaboratore ancora.</p>}
      {collaborators.map((c) => (
        <div className="card static" key={c.guestId}>
          <span className="card-main"><strong>{c.name || c.email || 'Collaboratore'}</strong><small>{c.email} · attivo</small></span>
          {roleSelect(c.role, (r) => void act(() => store.setCollaboratorRole(c.guestId, r), 'Ruolo aggiornato.'), `Ruolo di ${c.email}`)}
          <ConfirmButton label="Rimuovi" confirmLabel="Conferma rimozione" onConfirm={() => void act(() => store.removeCollaborator(c.guestId), 'Collaboratore rimosso.')} />
        </div>
      ))}
      {invites.map((i) => (
        <div className="card static" key={i.id}>
          <span className="card-main"><strong>{i.email}</strong><small>invito pendente · in attesa del primo accesso</small></span>
          {roleSelect(i.role, (r) => void act(() => store.setInviteRole(i.id, r), 'Ruolo invito aggiornato.'), `Ruolo invito ${i.email}`)}
          <button onClick={() => void copyInvite(i.email, i.role)}>Copia invito</button>
          <ConfirmButton label="Revoca" confirmLabel="Conferma revoca" onConfirm={() => void act(() => store.revokeInvite(i.id), 'Invito revocato.')} />
        </div>
      ))}
      <p className="muted small">Viewer: sola lettura. Editor: aggiunge e modifica bottiglie, degustazioni e foto, ma non elimina bottiglie né gestisce collaboratori.</p>
    </>
  )
}

function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, '') || window.location.search)
    return params.get('error_description') ?? params.get('error') ?? ''
  })
  const [busy, setBusy] = useState<'google' | 'password' | null>(null)
  const run = async (fn: () => Promise<void>) => {
    setBusy('password'); setError('')
    try { await fn(); await onDone() } catch (e) { setError(e instanceof Error ? e.message : 'Errore') } finally { setBusy(null) }
  }
  const google = async () => {
    setBusy('google'); setError('')
    try { await store.signInWithGoogle() }
    catch (e) {
      setError(e instanceof Error ? e.message : 'Accesso con Google non riuscito')
      setBusy(null)
    }
    // In caso di successo il browser viene reindirizzato a Google:
    // lo stato busy resta attivo finché la pagina non lascia Cantinero.
  }
  return (
    <div className="splash login">
      <h1>Cantinero</h1>
      {isInviteLocation(window.location.pathname, window.location.search) ? (
        <>
          <p><strong>Sei stato invitato su Cantinero.</strong></p>
          <p className="muted">Registrati con Google: avrai una <strong>cantina personale vuota, separata</strong> da quella di chi ti ha invitato, con catalogo vini condiviso e sommelier IA inclusi (scansione etichette, abbinamenti, degustazioni). Non vedrai le bottiglie di nessun altro.</p>
        </>
      ) : <p>Accedi alla tua cantina.</p>}
      <button className="google big" disabled={busy !== null} onClick={google}>
        <span className="google-g" aria-hidden>G</span>
        {busy === 'google' ? 'Reindirizzamento a Google…' : 'Continua con Google'}
      </button>
      <p className="login-divider"><span>oppure con email</span></p>
      <label>Email<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {error && <p className="banner error">{error}</p>}
      <button className="primary big" disabled={busy !== null} onClick={() => run(() => store.signIn(email, password))}>Accedi</button>
      <button disabled={busy !== null} onClick={() => run(() => store.signUp(email, password))}>Crea account</button>
      <p className="muted small login-legal"><a href="/privacy">Privacy</a> · <a href="/termini">Termini</a></p>
    </div>
  )
}
