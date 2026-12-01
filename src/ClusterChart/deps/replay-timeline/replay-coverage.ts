/** Непрерывный участок с данными на таймлайне. */
export interface ReplayCoverageSegment {
  /** Начало, ms */
  fromMs: number
  /** Конец, ms */
  toMs: number
}

/**
 * Границы календарного дня YYYY-MM-DD в локальной TZ: [00:00, следующий 00:00).
 */
export function dayBoundsLocal(day: string): { fromMs: number; toMs: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const dayNum = Number(match[3])
  const fromMs = new Date(year, month - 1, dayNum, 0, 0, 0, 0).getTime()
  const toMs = new Date(year, month - 1, dayNum + 1, 0, 0, 0, 0).getTime()
  if (!(toMs > fromMs)) return null
  return { fromMs, toMs }
}
