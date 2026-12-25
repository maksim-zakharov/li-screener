import { perpDexArbStorageKey, perpDexFundingMapKey } from './perpdex-slug'
import type { EnrichedArbDisplay, FundingMapEntry, PerpDexArbPair } from './perpdex-types'

function fundingRateToEightHour(rate: number, hours: number): number {
  return hours > 0 ? rate * (8 / hours) : rate
}

/**
 * Суммарный фандинг пары (доля за 8ч). Нет ставки на ноге → `-Infinity`.
 */
export function sumFundingRaw(arb: PerpDexArbPair, fundingMap: Record<string, FundingMapEntry>): number {
  const left = fundingMap[perpDexFundingMapKey(arb.ticker, arb.left.exchange)]
  const right = fundingMap[perpDexFundingMapKey(arb.ticker, arb.right.exchange)]
  if (!left || !right || !Number.isFinite(left.rate) || !Number.isFinite(right.rate)) {
    return Number.NEGATIVE_INFINITY
  }
  const leftHours = left.intervalHours
  const rightHours = right.intervalHours
  const leftCmp =
    leftHours != null && rightHours != null ? fundingRateToEightHour(left.rate, leftHours) : left.rate
  const rightCmp =
    leftHours != null && rightHours != null ? fundingRateToEightHour(right.rate, rightHours) : right.rate
  return arb.ratio > 1 ? leftCmp - rightCmp : rightCmp - leftCmp
}

/**
 * Обогащение одной пары для карточки/виджета.
 */
export function enrichArbForDisplay(
  a: PerpDexArbPair,
  fundingMap: Record<string, FundingMapEntry>,
  selectedKey: string | null,
): EnrichedArbDisplay {
  const spread = (a.ratio - 1) * 100
  const funding = sumFundingRaw(a, fundingMap) * 100
  const sellExchange = a.right.last >= a.left.last ? a.right : a.left
  const buyExchange = a.right.last >= a.left.last ? a.left : a.right
  const sellFundingData = fundingMap[perpDexFundingMapKey(a.ticker, sellExchange.exchange)]
  const buyFundingData = fundingMap[perpDexFundingMapKey(a.ticker, buyExchange.exchange)]
  const pairKey = perpDexArbStorageKey(a)

  return {
    ...a,
    spread,
    funding,
    sellExchange,
    buyExchange,
    sellFunding: sellFundingData ? sellFundingData.rate * 100 : undefined,
    sellFundingTime: sellFundingData?.nextFundingTime,
    sellFundingTimeMs: sellFundingData?.nextFundingTimeMs ?? undefined,
    buyFunding: buyFundingData ? buyFundingData.rate * 100 : undefined,
    buyFundingTime: buyFundingData?.nextFundingTime,
    buyFundingTimeMs: buyFundingData?.nextFundingTimeMs ?? undefined,
    isSelected: selectedKey != null && pairKey === selectedKey,
  }
}

/**
 * Остаток до фандинга: «Nч Mм», при < 1 мин — «сейчас».
 */
export function formatFundingTime(
  _timeString: string | null | undefined,
  nextFundingTimeMs?: number | null,
): string {
  if (typeof nextFundingTimeMs !== 'number' || !(nextFundingTimeMs > 0)) {
    return '—'
  }
  const diffMin = (nextFundingTimeMs - Date.now()) / 60_000
  if (diffMin < 1) return 'сейчас'
  const totalMinutes = Math.floor(diffMin)
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  if (h > 0 && m > 0) return `${h}ч ${m}м`
  if (h > 0) return `${h}ч`
  return `${m}м`
}
