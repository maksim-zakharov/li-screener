/**
 * Протокол прямого Alor MD REST (`api.alor.ru`) через общий шлюз.
 */

/** Публичный origin Alor MD. */
export const ALOR_MD_PUBLIC_ORIGIN = 'https://api.alor.ru'

/** HTTP-методы Alor MD. */
export type AlorMdHttpMethod = 'GET' | 'POST'

/**
 * Ключ in-flight/cache для GET.
 */
export function buildAlorMdGetDedupeKey(url: string, authorization?: string | null): string {
  const auth = authorization?.trim()
  if (!auth) {
    return `GET|${url}`
  }
  const prefix = auth.length > 24 ? auth.slice(0, 24) : auth
  return `GET|${prefix}|${url}`
}

/**
 * URL относится к прямому Alor MD.
 */
export function isAlorMdPublicUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.origin === ALOR_MD_PUBLIC_ORIGIN
  } catch {
    return url.startsWith(`${ALOR_MD_PUBLIC_ORIGIN}/`)
  }
}
