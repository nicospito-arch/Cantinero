import { describe, expect, it } from 'vitest'
import { AuthRequiredError, phaseAfterLoad } from './auth-state'

describe('phaseAfterLoad', () => {
  it('senza sessione va al login', () => {
    expect(phaseAfterLoad(false, null)).toBe('login')
    expect(phaseAfterLoad(false, new AuthRequiredError())).toBe('login')
  })
  it('sessione presente ma load fallito mostra errore, non login (niente loop)', () => {
    expect(phaseAfterLoad(true, new Error('relation "public.wines" does not exist'))).toBe('load-error')
  })
  it('sessione scaduta torna al login', () => {
    expect(phaseAfterLoad(true, new AuthRequiredError())).toBe('login')
  })
  it('sessione e load ok entra in cantina', () => {
    expect(phaseAfterLoad(true, null)).toBe('ready')
  })
})
