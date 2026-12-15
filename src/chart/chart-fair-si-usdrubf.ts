import { MOEX_SPREAD_MULTIPLE } from '@/chart/alor-spread'

/** Спот для fair SI/USDRUBF. */
export const CHART_FAIR_SI_SPOT = 'USDRUBF'

/**
 * Slash-free алиас Overlay: `SI-12.26_fair_USDRUBF`.
 * Символ со `/` в createStudy часто мигает и пропадает.
 */
const FAIR_ALIAS_RE = /^(SI-\d{1,2}\.\d{2})_FAIR_USDRUBF$/i

/** Спред графика `SI-12.26/USDRUBF`. */
const CHART_SPREAD_RE = /^(SI-\d{1,2}\.\d{2})\/USDRUBF$/i

/** Оверлей справедливой для квартального SI/USDRUBF. */
export interface ChartFairSiUsdrubfOverlay {
  /** Тикер Overlay без `/` */
  compareTicker: string
  /** Подпись в легенде */
  compareLabel: string
  /** Код SI (экспирация) */
  siCode: string
  /** Спот USDRUBF */
  spotCode: typeof CHART_FAIR_SI_SPOT
}

/**
 * Резолв оверлея по тикеру графика `SI-12.26/USDRUBF`.
 */
export function resolveChartFairSiUsdrubfOverlay(ticker: string): ChartFairSiUsdrubfOverlay | null {
  const bare = ticker.trim().replace(/^MOEX:/i, '')
  const match = CHART_SPREAD_RE.exec(bare)
  if (!match?.[1]) {
    return null
  }
  const siCode = match[1].toUpperCase()
  return {
    compareTicker: `${siCode}_fair_USDRUBF`,
    compareLabel: `Fair ${siCode}/USDRUBF`,
    siCode,
    spotCode: CHART_FAIR_SI_SPOT,
  }
}

/**
 * Парсит slash-free fair-алиас → код SI.
 */
export function parseChartFairSiUsdrubfAlias(symbol: string): { siCode: string; spotCode: string } | null {
  const bare = symbol.trim().replace(/^MOEX:/i, '')
  const match = FAIR_ALIAS_RE.exec(bare)
  if (!match?.[1]) {
    return null
  }
  return { siCode: match[1].toUpperCase(), spotCode: CHART_FAIR_SI_SPOT }
}

/**
 * Fed Funds (доля) — ставка USD в знаменателе carry SI/USDRUBF.
 * Как в smartmoney `FED_FUNDS_FALLBACK_ANNUAL`.
 */
export const FED_FUNDS_FALLBACK_ANNUAL = 0.043

/**
 * FX forward: F/S = (1 + r_RUB·τ) / (1 + r_USD·τ), τ = days/365.
 * Fair-спред SI/USDRUBF: multiple × (F/S).
 */
export function computeFairSiUsdrubfSpreadValue(
  barTimeSec: number,
  expirySec: number,
  keyRateAnnual: number,
  foreignKeyRateAnnual: number = FED_FUNDS_FALLBACK_ANNUAL,
  multiple = MOEX_SPREAD_MULTIPLE,
): number {
  const timeSec = barTimeSec > 1e12 ? barTimeSec / 1000 : barTimeSec
  const days = Math.max(0, (expirySec - timeSec) / 86400)
  const tau = days > 0 ? days / 365 : 0
  const rubFactor = 1 + (keyRateAnnual > 0 ? keyRateAnnual * tau : 0)
  const usdFactor = 1 + (foreignKeyRateAnnual > 0 ? foreignKeyRateAnnual * tau : 0)
  return (multiple * rubFactor) / usdFactor
}

/**
 * Плоский бар fair-спреда (OHLC одинаковые) на время спот-бара.
 */
export function buildFairSiUsdrubfBar(
  spotBarTimeMs: number,
  expirySec: number,
  keyRateAnnual: number,
  foreignKeyRateAnnual: number = FED_FUNDS_FALLBACK_ANNUAL,
  volume = 0,
): { time: number; open: number; high: number; low: number; close: number; volume: number } {
  const value = computeFairSiUsdrubfSpreadValue(
    spotBarTimeMs / 1000,
    expirySec,
    keyRateAnnual,
    foreignKeyRateAnnual,
  )
  return {
    time: spotBarTimeMs,
    open: value,
    high: value,
    low: value,
    close: value,
    volume,
  }
}
