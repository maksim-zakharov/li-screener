/**
 * Shared in-flight promise + опциональный TTL-кеш для Alor MD GET.
 */

/** TTL по умолчанию для каталогов Securities, мс. */
export const ALOR_MD_CATALOG_CACHE_TTL_MS = 3_600_000

/** TTL для котировок / коротких GET, мс. */
export const ALOR_MD_QUOTES_CACHE_TTL_MS = 5_000

/** TTL для autocomplete search, мс. */
export const ALOR_MD_SEARCH_CACHE_TTL_MS = 30_000

/** Успешный результат fetch для кеша. */
export interface AlorMdCachedPayload {
  /** Тело. */
  data: unknown
  /** HTTP status. */
  status: number
  /** Content-Type. */
  contentType?: string
}

/** Запись кеша. */
interface AlorMdReadCacheEntry {
  /** Тело ответа. */
  data: unknown
  /** HTTP status. */
  status: number
  /** Content-Type. */
  contentType?: string
  /** Unix ms истечения. */
  expiresAt: number
}

/**
 * Кеш + in-flight: cache hit → payload; иначе общий promise; ошибки в кеш не пишем.
 */
export class AlorMdReadCache {
  private readonly cache = new Map<string, AlorMdReadCacheEntry>()
  private readonly inFlight = new Map<string, Promise<AlorMdCachedPayload>>()
  private readonly now: () => number

  constructor(params?: { now?: () => number }) {
    this.now = params?.now ?? Date.now
  }

  /**
   * Свежий кеш или null.
   */
  getCached(key: string): AlorMdCachedPayload | null {
    this.purgeExpired(key)
    const entry = this.cache.get(key)
    if (!entry) {
      return null
    }
    return {
      data: entry.data,
      status: entry.status,
      contentType: entry.contentType,
    }
  }

  /**
   * Один fetch: waiters делят promise; при ttlMs > 0 кладём в кеш после успеха.
   */
  run(
    key: string,
    ttlMs: number,
    fetchFn: () => Promise<AlorMdCachedPayload>,
  ): Promise<AlorMdCachedPayload> {
    if (ttlMs > 0) {
      const cached = this.getCached(key)
      if (cached) {
        return Promise.resolve(cached)
      }
    }

    const existing = this.inFlight.get(key)
    if (existing) {
      return existing
    }

    const promise = fetchFn()
      .then((payload) => {
        if (ttlMs > 0 && payload.status >= 200 && payload.status < 300) {
          this.cache.set(key, {
            data: payload.data,
            status: payload.status,
            contentType: payload.contentType,
            expiresAt: this.now() + ttlMs,
          })
        }
        return payload
      })
      .finally(() => {
        this.inFlight.delete(key)
      })

    this.inFlight.set(key, promise)
    return promise
  }

  /** Полная очистка. */
  clear(): void {
    this.cache.clear()
    this.inFlight.clear()
  }

  private purgeExpired(key: string): void {
    const entry = this.cache.get(key)
    if (!entry) {
      return
    }
    if (entry.expiresAt <= this.now()) {
      this.cache.delete(key)
    }
  }
}

/**
 * Подбирает TTL по path Alor MD (каталог / quotes / search).
 */
export function resolveAlorMdCacheTtlMs(url: string, explicitTtlMs?: number): number {
  if (explicitTtlMs != null && explicitTtlMs >= 0) {
    return explicitTtlMs
  }
  try {
    const u = new URL(url)
    const path = u.pathname
    if (path.includes('/quotes')) {
      return ALOR_MD_QUOTES_CACHE_TTL_MS
    }
    if (path.endsWith('/Securities') || path.endsWith('/Securities/')) {
      if (u.searchParams.has('query')) {
        return ALOR_MD_SEARCH_CACHE_TTL_MS
      }
      const limit = Number(u.searchParams.get('limit') ?? '0')
      if (limit >= 500) {
        return ALOR_MD_CATALOG_CACHE_TTL_MS
      }
      return ALOR_MD_SEARCH_CACHE_TTL_MS
    }
  } catch {
    /* ignore */
  }
  return 0
}
