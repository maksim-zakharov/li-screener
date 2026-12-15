import type { OiHistoryPoint } from '@/api/oi-service'
import type {
  OiScreenerParticipant,
  OiScreenerPeriodDays,
  OiScreenerSide,
} from '@/pages/OiScreenerPage/oi-screener-config'

/** Точка линии скринера. */
export interface OiScreenerLinePoint {
  /** Unix sec */
  time: number
  /** Значение OI */
  value: number
}

/**
 * Значение серии из точки FUTOI по участнику и стороне.
 */
export function resolveOiScreenerValue(
  point: OiHistoryPoint,
  participant: OiScreenerParticipant,
  side: OiScreenerSide,
): number {
  if (participant === 'fiz') {
    return side === 'buy' ? point.fizLong : Math.abs(point.fizShort)
  }
  return side === 'buy' ? point.yurLong : Math.abs(point.yurShort)
}

/**
 * Строит линию за `periodDays` календарных суток МСК.
 */
export function buildOiScreenerLine(
  history: readonly OiHistoryPoint[],
  participant: OiScreenerParticipant,
  side: OiScreenerSide,
  periodDays: OiScreenerPeriodDays,
  nowSec = Math.floor(Date.now() / 1000),
): OiScreenerLinePoint[] {
  const fromSec = nowSec - periodDays * 86_400
  const out: OiScreenerLinePoint[] = []
  for (const point of history) {
    if (point.time < fromSec || point.time > nowSec) {
      continue
    }
    const value = resolveOiScreenerValue(point, participant, side)
    if (!Number.isFinite(value)) {
      continue
    }
    out.push({ time: point.time, value })
  }
  return out
}

/**
 * Дельта к точке ~5 минут назад (нативный шаг FUTOI).
 */
export function calcOiScreenerDelta5m(line: readonly OiScreenerLinePoint[]): number | null {
  if (line.length < 2) {
    return null
  }
  const last = line[line.length - 1]!
  const target = last.time - 300
  let prev = line[0]!
  for (let i = line.length - 2; i >= 0; i -= 1) {
    const point = line[i]!
    if (point.time <= target) {
      prev = point
      break
    }
    prev = point
  }
  if (prev.time === last.time) {
    return null
  }
  return last.value - prev.value
}

/** Мин/макс за окно дней до now. */
export function calcOiScreenerMinMax(
  line: readonly OiScreenerLinePoint[],
  days: number,
  nowSec = Math.floor(Date.now() / 1000),
): { min: number | null; max: number | null } {
  const fromSec = nowSec - days * 86_400
  let min: number | null = null
  let max: number | null = null
  for (const point of line) {
    if (point.time < fromSec) {
      continue
    }
    if (min == null || point.value < min) {
      min = point.value
    }
    if (max == null || point.value > max) {
      max = point.value
    }
  }
  return { min, max }
}
