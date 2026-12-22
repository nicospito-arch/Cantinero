export type GuestRole = 'viewer' | 'editor'
export type CellarRole = 'owner' | GuestRole

export interface CellarAccess {
  ownerId: string
  role: CellarRole
  /** Etichetta mostrata nel selettore: «Mia cantina» o nome/email proprietario. */
  label: string
}
export interface Collaborator {
  guestId: string
  email: string
  name: string
  role: GuestRole
}
export interface PendingInvite {
  id: string
  email: string
  role: GuestRole
  createdAt: string
}

export const ROLE_LABEL: Record<CellarRole, string> = {
  owner: 'Proprietario',
  editor: 'Editor — può modificare',
  viewer: 'Viewer — sola lettura',
}

/** Viewer sola lettura; editor modifica ma non elimina né gestisce collaboratori. */
export const permissions = (role: CellarRole) => ({
  canEdit: role !== 'viewer',
  canDelete: role === 'owner',
  canManageCollaborators: role === 'owner',
})

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase()
}
export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(raw))
}

/** Valida un invito prima di inviarlo a Supabase; ritorna l'errore o null. */
export function inviteError(
  rawEmail: string,
  ownEmail: string | null,
  collaborators: Collaborator[],
  invites: PendingInvite[],
): string | null {
  const email = normalizeEmail(rawEmail)
  if (!isValidEmail(email)) return 'Inserisci un indirizzo email valido.'
  if (ownEmail && email === normalizeEmail(ownEmail)) return 'È la tua email: sei già proprietario della cantina.'
  if (collaborators.some((c) => normalizeEmail(c.email) === email)) return 'Questa persona è già collaboratrice: cambia il suo ruolo dalla lista.'
  if (invites.some((i) => normalizeEmail(i.email) === email)) return 'Invito già pendente per questa email: cambia ruolo o revocalo dalla lista.'
  return null
}

export function cellarLabel(role: CellarRole, ownerName: string, ownerEmail: string): string {
  if (role === 'owner') return 'Mia cantina'
  const who = ownerName.trim() || ownerEmail.trim() || 'proprietario'
  return `Cantina di ${who} (${role === 'editor' ? 'editor' : 'sola lettura'})`
}

/** Testo invito da copiare/condividere: nessuna email automatica. */
export function inviteText(appUrl: string, role: GuestRole, ownerEmail: string | null): string {
  const what = role === 'editor' ? 'collaborare alla mia cantina (puoi modificare le bottiglie)' : 'vedere la mia cantina (sola lettura)'
  return `Ti ho invitato su Cantinero per ${what}${ownerEmail ? ` — invito di ${ownerEmail}` : ''}. Apri ${appUrl} e accedi con Google o email usando questo stesso indirizzo email: la cantina condivisa comparirà nel selettore in alto.`
}
