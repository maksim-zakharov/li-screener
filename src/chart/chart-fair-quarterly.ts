import { fetchCbrKeyRateSeries } from '@/api/cbr-key-rate'
import { fetchChinaLprAnnual, CHINA_LPR_FALLBACK_ANNUAL } from '@/api/china-lpr-rate'
import {
  FED_FUNDS_FALLBACK_ANNUAL,
  fetchFedFundsAnnual,
  fetchFedFundsSeries,
} from '@/api/fed-funds-rate'
import { MOEX_SPREAD_MULTIPLE } from '@/chart/alor-spread'
import {
  constantFairRateSeries,
  resolveFairRateAnnualAt,
  type FairRateSeries,
} from '@/chart/fair-rate-series'

export { FED_FUNDS_FALLBACK_ANNUAL, CHINA_LPR_FALLBACK_ANNUAL }
export type { FairRateSeries }

/** Fallback ECB deposit facility (~2%). */
export const ECB_DEPOSIT_FALLBACK_ANNUAL = 0.02

/** Валюта иностранной ставки в знаменателе. */
export type ChartFairForeignRate = 'USD' | 'EUR' | 'CNY'

/** Спека квартального fair-спреда FORTS / *RUBF. */
export interface ChartFairQuarterlySpec {
  /** Корень фьючерса: SI / EU / CNY */
  futuresRoot: 'SI' | 'EU' | 'CNY'
  /** Спот-нога */
  spotCode: string
  /** Ставка знаменателя */
  foreignRate: ChartFairForeignRate
}

/** Известные квартальные пары. */
export const CHART_FAIR_QUARTERLY_SPECS: readonly ChartFairQuarterlySpec[] = [
  { futuresRoot: 'SI', spotCode: 'USDRUBF', foreignRate: 'USD' },
  { futuresRoot: 'EU', spotCode: 'EURRUBF', foreignRate: 'EUR' },
  { futuresRoot: 'CNY', spotCode: 'CNYRUBF', foreignRate: 'CNY' },
]

/** Оверлей справедливой для квартального спреда. */
export interface ChartFairQuarterlyOverlay {
  /** Тикер Overlay без `/` */
  compareTicker: string
  /** Подпись в легенде */
  compareLabel: string
  /** Код датированного фьючерса (экспирация) */
  futuresCode: string
  /** Спот *RUBF */
  spotCode: string
  /** Ставка знаменателя */
  foreignRate: ChartFairForeignRate
}

const FAIR_ALIAS_RE = /^(SI|EU|CNY)-(\d{1,2}\.\d{2})_FAIR_(USDRUBF|EURRUBF|CNYRUBF)$/i
const CHART_SPREAD_RE = /^(SI|EU|CNY)-(\d{1,2}\.\d{2})\/(USDRUBF|EURRUBF|CNYRUBF)$/i

function findSpec(futuresRoot: string, spotCode: string): ChartFairQuarterlySpec | null {
  const root = futuresRoot.toUpperCase()
  const spot = spotCode.toUpperCase()
  return (
    CHART_FAIR_QUARTERLY_SPECS.find(
      (spec) => spec.futuresRoot === root && spec.spotCode === spot,
    ) ?? null
  )
}

/**
 * Резолв оверлея по тикеру графика `SI-12.26/USDRUBF`, `EU-3.27/EURRUBF`, `CNY-12.26/CNYRUBF`.
 */
export function resolveChartFairQuarterlyOverlay(ticker: string): ChartFairQuarterlyOverlay | null {
  const bare = ticker.trim().replace(/^MOEX:/i, '')
  const match = CHART_SPREAD_RE.exec(bare)
  if (!match?.[1] || !match[2] || !match[3]) {
    return null
  }
  const futuresRoot = match[1].toUpperCase()
  const expiry = match[2]
  const spotCode = match[3].toUpperCase()
  const spec = findSpec(futuresRoot, spotCode)
  if (!spec) {
    return null
  }
  const futuresCode = `${futuresRoot}-${expiry}`
  return {
    compareTicker: `${futuresCode}_fair_${spotCode}`,
    compareLabel: `Fair ${futuresCode}/${spotCode}`,
    futuresCode,
    spotCode,
    foreignRate: spec.foreignRate,
  }
}

/**
 * Парсит slash-free fair-алиас → ноги + ставка.
 */
export function parseChartFairQuarterlyAlias(symbol: string): ChartFairQuarterlyOverlay | null {
  const bare = symbol.trim().replace(/^MOEX:/i, '')
  const match = FAIR_ALIAS_RE.exec(bare)
  if (!match?.[1] || !match[2] || !match[3]) {
    return null
  }
  const futuresRoot = match[1].toUpperCase()
  const expiry = match[2]
  const spotCode = match[3].toUpperCase()
  const spec = findSpec(futuresRoot, spotCode)
  if (!spec) {
    return null
  }
  const futuresCode = `${futuresRoot}-${expiry}`
  return {
    compareTicker: `${futuresCode}_fair_${spotCode}`,
    compareLabel: `Fair ${futuresCode}/${spotCode}`,
    futuresCode,
    spotCode,
    foreignRate: spec.foreignRate,
  }
}

/** true, если тикер — fair-алиас квартального спреда. */
export function isChartFairQuarterlyAlias(symbol: string): boolean {
  return parseChartFairQuarterlyAlias(symbol) != null
}

/**
 * Живая иностранная ставка (доля) по валюте знаменателя.
 */
export async function fetchChartFairForeignRateAnnual(
  foreignRate: ChartFairForeignRate,
): Promise<number> {
  if (foreignRate === 'USD') {
    return fetchFedFundsAnnual()
  }
  if (foreignRate === 'CNY') {
    return fetchChinaLprAnnual()
  }
  return ECB_DEPOSIT_FALLBACK_ANNUAL
}

/**
 * История иностранной ставки для as-of по дате бара.
 * USD — EFFR search; CNY/EUR — константа (живой снимок / fallback).
 */
export async function fetchChartFairForeignRateSeries(
  foreignRate: ChartFairForeignRate,
): Promise<FairRateSeries> {
  if (foreignRate === 'USD') {
    return fetchFedFundsSeries()
  }
  if (foreignRate === 'CNY') {
    const annual = await fetchChinaLprAnnual()
    return constantFairRateSeries(annual, CHINA_LPR_FALLBACK_ANNUAL)
  }
  return constantFairRateSeries(ECB_DEPOSIT_FALLBACK_ANNUAL, ECB_DEPOSIT_FALLBACK_ANNUAL)
}

/** История ключевой ставки ЦБ для as-of. */
export async function fetchChartFairRubRateSeries(): Promise<FairRateSeries> {
  return fetchCbrKeyRateSeries()
}

/**
 * FX forward: F/S = (1 + r_RUB·τ) / (1 + r_foreign·τ), τ = days/365.
 * Fair-спред: multiple × (F/S).
 */
export function computeFairQuarterlySpreadValue(
  barTimeSec: number,
  expirySec: number,
  keyRateAnnual: number,
  foreignKeyRateAnnual: number,
  multiple = MOEX_SPREAD_MULTIPLE,
): number {
  const timeSec = barTimeSec > 1e12 ? barTimeSec / 1000 : barTimeSec
  const days = Math.max(0, (expirySec - timeSec) / 86400)
  const tau = days > 0 ? days / 365 : 0
  const rubFactor = 1 + (keyRateAnnual > 0 ? keyRateAnnual * tau : 0)
  const foreignFactor = 1 + (foreignKeyRateAnnual > 0 ? foreignKeyRateAnnual * tau : 0)
  return (multiple * rubFactor) / foreignFactor
}

/**
 * Fair на дате бара с as-of ставками из рядов.
 */
export function computeFairQuarterlySpreadValueAt(
  barTimeSec: number,
  expirySec: number,
  rubSeries: FairRateSeries,
  foreignSeries: FairRateSeries,
  multiple = MOEX_SPREAD_MULTIPLE,
): number {
  return computeFairQuarterlySpreadValue(
    barTimeSec,
    expirySec,
    resolveFairRateAnnualAt(rubSeries, barTimeSec),
    resolveFairRateAnnualAt(foreignSeries, barTimeSec),
    multiple,
  )
}

/**
 * Плоский бар fair-спреда на времени спот-бара (фиксированные ставки).
 */
export function buildFairQuarterlyBar(
  spotBarTimeMs: number,
  expirySec: number,
  keyRateAnnual: number,
  foreignKeyRateAnnual: number,
  volume = 0,
): { time: number; open: number; high: number; low: number; close: number; volume: number } {
  const value = computeFairQuarterlySpreadValue(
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

/**
 * Бар fair-спреда со ставками as-of даты бара.
 */
export function buildFairQuarterlyBarFromSeries(
  spotBarTimeMs: number,
  expirySec: number,
  rubSeries: FairRateSeries,
  foreignSeries: FairRateSeries,
  volume = 0,
): { time: number; open: number; high: number; low: number; close: number; volume: number } {
  const value = computeFairQuarterlySpreadValueAt(
    spotBarTimeMs / 1000,
    expirySec,
    rubSeries,
    foreignSeries,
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

/** @deprecated используйте {@link resolveChartFairQuarterlyOverlay} */
export const resolveChartFairSiUsdrubfOverlay = resolveChartFairQuarterlyOverlay
/** @deprecated используйте {@link parseChartFairQuarterlyAlias} */
export function parseChartFairSiUsdrubfAlias(symbol: string) {
  const parsed = parseChartFairQuarterlyAlias(symbol)
  if (!parsed) {
    return null
  }
  return { siCode: parsed.futuresCode, spotCode: parsed.spotCode }
}
/** @deprecated */
export const computeFairSiUsdrubfSpreadValue = computeFairQuarterlySpreadValue
/** @deprecated */
export const buildFairSiUsdrubfBar = buildFairQuarterlyBar
