import { describe, expect, it } from 'vitest'
import { cellarLabel, inviteError, inviteText, isValidEmail, normalizeEmail, permissions } from './collaborators'

describe('ruoli collaboratori', () => {
  it('owner può tutto, editor modifica senza eliminare, viewer sola lettura', () => {
    expect(permissions('owner')).toEqual({ canEdit: true, canDelete: true, canManageCollaborators: true })
    expect(permissions('editor')).toEqual({ canEdit: true, canDelete: false, canManageCollaborators: false })
    expect(permissions('viewer')).toEqual({ canEdit: false, canDelete: false, canManageCollaborators: false })
  })
  it('etichette cantina', () => {
    expect(cellarLabel('owner', '', 'a@b.it')).toBe('Mia cantina')
    expect(cellarLabel('viewer', 'Nicolò', 'a@b.it')).toContain('sola lettura')
    expect(cellarLabel('editor', '', 'a@b.it')).toContain('a@b.it')
  })
})

describe('inviti per email', () => {
  const collab = [{ guestId: '1', email: 'Albana@Example.com', name: '', role: 'editor' as const }]
  const pending = [{ id: '2', email: 'mario@example.com', role: 'viewer' as const, createdAt: '' }]
  it('normalizza e valida email', () => {
    expect(normalizeEmail('  Mario@Example.COM ')).toBe('mario@example.com')
    expect(isValidEmail('mario@example.com')).toBe(true)
    expect(isValidEmail('mario@')).toBe(false)
    expect(isValidEmail('non una email')).toBe(false)
  })
  it('blocca email invalida, propria, già collaboratore o già invitata', () => {
    expect(inviteError('x', 'io@example.com', collab, pending)).toMatch(/valido/)
    expect(inviteError('IO@example.com', 'io@example.com', collab, pending)).toMatch(/tua email/)
    expect(inviteError('albana@example.com', 'io@example.com', collab, pending)).toMatch(/già collaboratrice/)
    expect(inviteError('Mario@example.com', 'io@example.com', collab, pending)).toMatch(/già pendente/)
    expect(inviteError('nuova@example.com', 'io@example.com', collab, pending)).toBeNull()
  })
  it('testo invito contiene link, ruolo e stessa email', () => {
    const t = inviteText('https://cantinero.example', 'viewer', 'io@example.com')
    expect(t).toContain('https://cantinero.example')
    expect(t).toContain('sola lettura')
    expect(t).toContain('stesso indirizzo email')
  })
})
