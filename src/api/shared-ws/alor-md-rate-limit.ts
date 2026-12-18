/**
 * Прямой Alor MD REST (`api.alor.ru`): жёсткий лимит на tab fallback.
 * Nginx Alor отдаёт 429 при параллельном шторме Securities/quotes.
 */

/** Макс. параллельных fetch к api.alor.ru. */
export const ALOR_MD_MAX_CONCURRENT = 1

/** Мин. интервал между стартами запросов, мс. */
export const ALOR_MD_MIN_TIME_MS = 180

/** Повторов при HTTP 429. */
export const ALOR_MD_429_RETRIES = 2

/** Базовая пауза после 429, мс. */
export const ALOR_MD_429_BACKOFF_MS = 700

/**
 * Очередь: один запрос за раз + minTime между стартами.
 */
export function createAlorMdRestLimiter(): {
  schedule: <T>(fn: () => Promise<T>) => Promise<T>
} {
  let chain: Promise<void> = Promise.resolve()
  let lastStart = 0

  const schedule = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(async () => {
      const wait = Math.max(0, ALOR_MD_MIN_TIME_MS - (Date.now() - lastStart))
      if (wait > 0) {
        await sleep(wait)
      }
      lastStart = Date.now()
      return fn()
    })
    chain = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  return { schedule }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}
