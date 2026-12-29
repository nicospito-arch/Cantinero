/** Invito a creare la propria cantina (diverso dal collaboratore nella cantina altrui). */
export function inviteUrl(origin: string): string {
  return `${origin.replace(/\/$/, '')}/invito`
}
export function isInviteLocation(pathname: string, search: string): boolean {
  return pathname.replace(/\/$/, '') === '/invito' || new URLSearchParams(search).has('invito')
}
export function inviteShareText(url: string): string {
  return `Ti invito su Cantinero: registrati con Google e crea la tua cantina personale, con catalogo vini e sommelier IA inclusi. ${url}`
}
