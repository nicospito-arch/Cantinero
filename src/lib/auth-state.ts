export type AppPhase = 'loading' | 'login' | 'load-error' | 'ready'

/** Errore di sessione assente/scaduta: solo questo deve rimandare al login. */
export class AuthRequiredError extends Error {
  constructor(message = 'Accedi per usare la tua cantina.') {
    super(message)
    this.name = 'AuthRequiredError'
  }
}

export function isAuthRequired(e: unknown): boolean {
  return e instanceof AuthRequiredError
    || (e instanceof Error && e.name === 'AuthRequiredError')
}

/**
 * Distingue "non autenticato" da "autenticato ma dati non caricati":
 * nel secondo caso (es. schema Supabase non ancora eseguito) si mostra
 * l'errore reale, mai il login, altrimenti l'utente entra in loop.
 */
export function phaseAfterLoad(hasSession: boolean, error: unknown | null): AppPhase {
  if (!hasSession || isAuthRequired(error)) return 'login'
  if (error) return 'load-error'
  return 'ready'
}
