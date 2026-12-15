/** Точка исторической ставки (доля годовых). */
export interface FairRatePoint {
  /** День YYYY-MM-DD (UTC-календарный ключ) */
  day: string
  /** Ставка как доля (0.16 = 16%) */
  annual: number
}

/** Ряд ставок + fallback. */
export interface FairRateSeries {
  /** Точки по возрастанию day */
  points: readonly FairRatePoint[]
  /** Если нет точек / до первой даты */
  fallbackAnnual: number
}

/**
 * День YYYY-MM-DD из unix-sec бара (UTC date — достаточно для дневных ставок).
 */
export function fairRateDayFromBarTimeSec(barTimeSec: number): string {
  const timeSec = barTimeSec > 1e12 ? barTimeSec / 1000 : barTimeSec
  return new Date(timeSec * 1000).toISOString().slice(0, 10)
}

/**
 * Ставка на дату бара: последняя точка с day ≤ barDay.
 */
export function resolveFairRateAnnualAt(series: FairRateSeries, barTimeSec: number): number {
  const points = series.points
  if (!points.length) {
    return series.fallbackAnnual > 0 ? series.fallbackAnnual : 0
  }
  const day = fairRateDayFromBarTimeSec(barTimeSec)
  let lo = 0
  let hi = points.length - 1
  let best = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const midDay = points[mid]!.day
    if (midDay <= day) {
      best = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  if (best < 0) {
    return series.fallbackAnnual > 0 ? series.fallbackAnnual : points[0]!.annual
  }
  return points[best]!.annual
}

/**
 * Собирает ascending-ряд из пар day→annual (дубликаты day — последний побеждает).
 */
export function buildFairRateSeries(
  entries: Iterable<{ day: string; annual: number }>,
  fallbackAnnual: number,
): FairRateSeries {
  const byDay = new Map<string, number>()
  for (const entry of entries) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.day)) {
      continue
    }
    if (!(entry.annual > 0) || !Number.isFinite(entry.annual)) {
      continue
    }
    byDay.set(entry.day, entry.annual)
  }
  const points = [...byDay.entries()]
    .map(([day, annual]) => ({ day, annual }))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  const latest = points.length > 0 ? points[points.length - 1]!.annual : fallbackAnnual
  return {
    points,
    fallbackAnnual: fallbackAnnual > 0 ? fallbackAnnual : latest,
  }
}

/** Константный ряд из одного актуального значения. */
export function constantFairRateSeries(annual: number, fallbackAnnual: number): FairRateSeries {
  const rate = annual > 0 ? annual : fallbackAnnual
  return {
    points: rate > 0 ? [{ day: '1970-01-01', annual: rate }] : [],
    fallbackAnnual: rate > 0 ? rate : fallbackAnnual,
  }
}
