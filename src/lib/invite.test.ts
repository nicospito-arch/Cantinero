import { describe, expect, it } from 'vitest'
import { inviteShareText, inviteUrl, isInviteLocation } from './invite'

describe('invito cantina personale', () => {
  it('costruisce URL invito', () => {
    expect(inviteUrl('https://cantinero.nicospito.workers.dev')).toBe('https://cantinero.nicospito.workers.dev/invito')
    expect(inviteUrl('https://x.it/')).toBe('https://x.it/invito')
  })
  it('riconosce percorso e parametro invito', () => {
    expect(isInviteLocation('/invito', '')).toBe(true)
    expect(isInviteLocation('/invito/', '')).toBe(true)
    expect(isInviteLocation('/', '?invito=1')).toBe(true)
    expect(isInviteLocation('/', '')).toBe(false)
  })
  it('testo condivisione con cantina personale e link', () => {
    const t = inviteShareText('https://x.it/invito')
    expect(t).toContain('tua cantina personale')
    expect(t).toContain('https://x.it/invito')
  })
})
