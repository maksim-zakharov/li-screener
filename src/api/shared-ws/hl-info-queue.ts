/**
 * Очередь POST Hyperliquid /info: serial + min gap + coalesce + TTL cache + retry 429.
 */

/** Параметры очереди. */
export interface HlInfoQueueOptions {
  /** URL POST /info */
  infoUrl: string
  /** Мин. пауза между стартами HTTP, мс */
  minIntervalMs?: number
  /** Параллельных HTTP (обычно 1) */
  maxConcurrent?: number
  /** TTL кэша для allMids / meta, мс */
  cacheTtlMs?: number
  /** TTL кэша candleSnapshot, мс */
  candleCacheTtlMs?: number
  /** Макс. повторов при 429/5xx */
  maxRetries?: number
}

interface CacheEntry {
  /** Срок годности (Date.now) */
  expiresAt: number
  /** Ответ */
  data: unknown
}

interface Waiter {
  resolve: (data: unknown) => void
  reject: (err: Error) => void
}

/**
 * Стабильный ключ тела (сортировка ключей верхнего уровня).
 */
export function hlInfoBodyKey(body: unknown): string {
  try {
    return JSON.stringify(body, (_key, value) => {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const obj = value as Record<string, unknown>
        const sorted: Record<string, unknown> = {}
        for (const key of Object.keys(obj).sort()) {
          sorted[key] = obj[key]
        }
        return sorted
      }
      return value
    })
  } catch {
    return String(body)
  }
}

function isCandleBody(body: unknown): boolean {
  return (
    !!body &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    (body as { type?: unknown }).type === 'candleSnapshot'
  )
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Создаёт очередь запросов к /info.
 */
export function createHlInfoQueue(opts: HlInfoQueueOptions) {
  let infoUrl = opts.infoUrl
  const minIntervalMs = opts.minIntervalMs ?? 250
  const maxConcurrent = Math.max(1, opts.maxConcurrent ?? 1)
  const cacheTtlMs = opts.cacheTtlMs ?? 2_000
  const candleCacheTtlMs = opts.candleCacheTtlMs ?? 800
  const maxRetries = opts.maxRetries ?? 5

  const cache = new Map<string, CacheEntry>()
  const inflight = new Map<string, Waiter[]>()
  const queue: Array<{ key: string; body: unknown }> = []
  let active = 0
  let nextSlotAt = 0
  let gapTimer: ReturnType<typeof setTimeout> | null = null

  function setInfoUrl(url: string): void {
    const trimmed = url.trim()
    if (trimmed) {
      infoUrl = trimmed
    }
  }

  function pruneExpiredCache(now = Date.now()): void {
    for (const [key, entry] of cache) {
      if (entry.expiresAt <= now) {
        cache.delete(key)
      }
    }
  }

  function cacheGet(key: string): unknown | undefined {
    const entry = cache.get(key)
    if (!entry) {
      return undefined
    }
    if (entry.expiresAt <= Date.now()) {
      cache.delete(key)
      return undefined
    }
    return entry.data
  }

  function cacheSet(key: string, body: unknown, data: unknown): void {
    const ttl = isCandleBody(body) ? candleCacheTtlMs : cacheTtlMs
    if (ttl <= 0) {
      return
    }
    // candleSnapshot ключи с уникальным from/to иначе копятся навсегда (TTL без sweep).
    pruneExpiredCache()
    cache.set(key, { data, expiresAt: Date.now() + ttl })
  }

  async function httpPost(body: unknown): Promise<unknown> {
    let attempt = 0
    while (true) {
      attempt += 1
      const response = await fetch(infoUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (response.ok) {
        const text = await response.text()
        const trimmed = text.trim()
        if (!trimmed || trimmed === 'null') {
          return null
        }
        return JSON.parse(trimmed) as unknown
      }

      const retryable = response.status === 429 || response.status >= 500
      if (!retryable || attempt > maxRetries) {
        throw new Error(`Hyperliquid /info HTTP ${response.status}`)
      }

      const retryAfterHeader = response.headers.get('retry-after')
      const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN
      const backoffMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(15_000, retryAfterSec * 1000)
          : Math.min(8_000, 400 * 2 ** (attempt - 1))
      // Не стартуем следующий слот раньше backoff.
      nextSlotAt = Math.max(nextSlotAt, Date.now() + backoffMs)
      await sleep(backoffMs)
    }
  }

  function schedulePump(delayMs: number): void {
    if (gapTimer != null) {
      return
    }
    gapTimer = setTimeout(() => {
      gapTimer = null
      pump()
    }, Math.max(0, delayMs))
  }

  function pump(): void {
    while (active < maxConcurrent && queue.length > 0) {
      const now = Date.now()
      if (now < nextSlotAt) {
        schedulePump(nextSlotAt - now)
        return
      }
      const job = queue.shift()
      if (!job) {
        return
      }
      nextSlotAt = Date.now() + minIntervalMs
      active += 1
      void (async () => {
        const waiters = inflight.get(job.key) ?? []
        try {
          const cached = cacheGet(job.key)
          if (cached !== undefined) {
            for (const w of waiters) {
              w.resolve(cached)
            }
            return
          }
          const data = await httpPost(job.body)
          cacheSet(job.key, job.body, data)
          for (const w of waiters) {
            w.resolve(data)
          }
        } catch (error) {
          const err = error instanceof Error ? error : new Error(String(error))
          for (const w of waiters) {
            w.reject(err)
          }
        } finally {
          inflight.delete(job.key)
          active -= 1
          pump()
        }
      })()
    }
  }

  /**
   * POST /info через очередь (coalesce одинаковых body).
   */
  function postInfo(body: unknown): Promise<unknown> {
    const key = hlInfoBodyKey(body)
    const cached = cacheGet(key)
    if (cached !== undefined) {
      return Promise.resolve(cached)
    }

    return new Promise<unknown>((resolve, reject) => {
      const existing = inflight.get(key)
      if (existing) {
        existing.push({ resolve, reject })
        return
      }
      inflight.set(key, [{ resolve, reject }])
      queue.push({ key, body })
      pump()
    })
  }

  return { postInfo, setInfoUrl }
}

export type HlInfoQueue = ReturnType<typeof createHlInfoQueue>
