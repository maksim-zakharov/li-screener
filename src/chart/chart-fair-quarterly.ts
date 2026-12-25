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

/**
 * Валюта иностранной ставки в знаменателе CIP.
 * `NONE` — драгметалл/₽ (lease ≈ 0): знаменатель = 1.
 */
export type ChartFairForeignRate = 'USD' | 'EUR' | 'CNY' | 'NONE'

/** Спека квартального fair-спреда. */
export interface ChartFairQuarterlySpec {
  /** Корень датированного фьючерса: SI / EU / CNY / GL / SL */
  futuresRoot: 'SI' | 'EU' | 'CNY' | 'GL' | 'SL'
  /**
   * Нога графика «спот/вечник» (для резолва тикера).
   * У металлов на графике `GLDRUBF`/`SLVRUBF`, таймстемпы fair — с `fairSpotCode`.
   */
  chartSpotCode: string
  /** Спот для истории баров fair (SI→USDRUBF, CNY→CNYRUB_TOM, GL→GLDRUB_TOM) */
  fairSpotCode: string
  /** Ставка знаменателя */
  foreignRate: ChartFairForeignRate
  /**
   * График = вечник/датированный (`GLDRUBF/GL-3.27`), fair = 100×(1+r_f·τ)/(1+r_RUB·τ).
   * Иначе futures/spot (`SI-3.27/USDRUBF`), fair = 100×(1+r_RUB·τ)/(1+r_f·τ).
   */
  invertChartOrder: boolean
}

/** Известные квартальные пары. */
export const CHART_FAIR_QUARTERLY_SPECS: readonly ChartFairQuarterlySpec[] = [
  {
    futuresRoot: 'SI',
    chartSpotCode: 'USDRUBF',
    fairSpotCode: 'USDRUBF',
    foreignRate: 'USD',
    invertChartOrder: false,
  },
  {
    futuresRoot: 'EU',
    chartSpotCode: 'EURRUBF',
    fairSpotCode: 'EURRUBF',
    foreignRate: 'EUR',
    invertChartOrder: false,
  },
  {
    futuresRoot: 'CNY',
    chartSpotCode: 'CNYRUBF',
    fairSpotCode: 'CNYRUB_TOM',
    foreignRate: 'CNY',
    invertChartOrder: false,
  },
  {
    futuresRoot: 'GL',
    chartSpotCode: 'GLDRUBF',
    fairSpotCode: 'GLDRUB_TOM',
    foreignRate: 'NONE',
    invertChartOrder: true,
  },
  {
    futuresRoot: 'SL',
    chartSpotCode: 'SLVRUBF',
    fairSpotCode: 'SLVRUB_TOM',
    foreignRate: 'NONE',
    invertChartOrder: true,
  },
]

/** Оверлей справедливой для квартального спреда. */
export interface ChartFairQuarterlyOverlay {
  /** Тикер Overlay без `/` */
  compareTicker: string
  /** Подпись в легенде */
  compareLabel: string
  /** Код датированного фьючерса (экспирация) */
  futuresCode: string
  /** Спот для истории fair-баров */
  spotCode: string
  /** Нога вечника/спота на графике (для подписи) */
  chartSpotCode: string
  /** Ставка знаменателя CIP (до инверсии) */
  foreignRate: ChartFairForeignRate
  /** Инвертировать CIP под порядок вечник/фьюч */
  invertChartOrder: boolean
  /** Сдвиг линии в пунктах спреда (0 — сама справедливая) */
  offset: number
}

const FAIR_ALIAS_RE =
  /^(SI|EU|CNY|GL|SL)-(\d{1,2}\.\d{2})_FAIR_(USDRUBF|EURRUBF|CNYRUB_TOM|GLDRUB_TOM|SLVRUB_TOM)(?:_OFF_(-?\d+(?:\.\d+)?))?$/i

/**
 * Кастомные отклонения линии fair, пункты спреда.
 * `CNY-3.27/CNYRUBF`: линии на 0.74 и 0.58 ниже справедливой.
 * `GLDRUBF/GL-3.27`: линия на 0.45 выше справедливой.
 */
const CHART_FAIR_CUSTOM_OFFSETS: Readonly<Record<string, readonly number[]>> = {
  'CNY-3.27/CNYRUBF': [-0.74, -0.58],
  'GLDRUBF/GL-3.27': [0.45],
}

/** Тикеры, где на графике скрыта основная справедливая, остаются только отклонения. */
const CHART_FAIR_HIDE_MAIN_OVERLAY = new Set<string>(['CNY-3.27/CNYRUBF'])
/**
 * Устаревший CNY-алиас с вечником — только снос Overlay из layout.
 * `CNY-3.27_fair_CNYRUBF`
 */
const LEGACY_FAIR_CNY_RUBF_ALIAS_RE =
  /^CNY-(\d{1,2}\.\d{2})_FAIR_CNYRUBF$/i
/** `SI-3.27/USDRUBF` или `GLDRUBF/GL-3.27`. */
const CHART_FUTURES_SPOT_RE =
  /^(SI|EU|CNY|GL|SL)-(\d{1,2}\.\d{2})\/(USDRUBF|EURRUBF|CNYRUBF|CNYRUB_TOM|GLDRUBF|SLVRUBF)$/i
/** `GLDRUBF/GL-3.27` или `SLVRUBF/SL-3.27` (вечник только со своим SL/GL). */
const CHART_PERP_FUTURES_RE =
  /^(?:(GLDRUBF)\/(GL)|(SLVRUBF)\/(SL))-(\d{1,2}\.\d{2})$/i
/**
 * Тройник с датированным SI (не USDRUBF):
 * `GLDRUBF*31.1/SI-3.27/GOLD-3.27`, `GLDRUBF*31.1035/SI-3.27/GD-3.27`.
 */
const CHART_METAL_TRIPLE_RE =
  /^(GLDRUBF|SLVRUBF)\*\d+(?:\.\d+)?\/SI-(\d{1,2}\.\d{2})\/(GOLD|GD|SILV)-(\d{1,2}\.\d{2})$/i
/** Slash-free: `GLDRUBF_fair_SI-3.27_GOLD-3.27`. */
const FAIR_METAL_TRIPLE_ALIAS_RE =
  /^(GLDRUBF|SLVRUBF)_FAIR_SI-(\d{1,2}\.\d{2})_(GOLD|SILV)-(\d{1,2}\.\d{2})$/i
/**
 * Устаревший алиас тройника с USDRUBF — только снос Overlay из layout, без данных.
 * `GLDRUBF_fair_USDRUBF_GOLD-6.27`
 */
const LEGACY_FAIR_METAL_TRIPLE_USDRUBF_ALIAS_RE =
  /^(GLDRUBF|SLVRUBF)_FAIR_USDRUBF_(GOLD|SILV)-(\d{1,2}\.\d{2})$/i

/** GOLD/GD → GOLD; SILV без изменений. */
function normalizeMetalFuturesRoot(root: string): 'GOLD' | 'SILV' | null {
  const upper = root.toUpperCase()
  if (upper === 'GOLD' || upper === 'GD') {
    return 'GOLD'
  }
  if (upper === 'SILV') {
    return 'SILV'
  }
  return null
}

/**
 * Fair тройника GLDRUBF×oz / SI-* / GOLD (и серебро). Без USDRUBF — там BB.
 *
 * Синтетика ₽/г = GOLD × (SI/1000) / oz. В SI — (1+r_RUB)/(1+r_USD), в GOLD — (1+r_USD);
 * вместе ≈ (1+r_RUB). Вечник ≈ спот → R_fair = 1/(1+r_RUB·τ) → на графике 100/(1+r_RUB·τ).
 */
function buildMetalTripleOverlay(
  perpetualCode: string,
  metalRoot: string,
  metalExpiry: string,
  siExpiry: string,
): ChartFairQuarterlyOverlay | null {
  const perp = perpetualCode.toUpperCase()
  const metal = normalizeMetalFuturesRoot(metalRoot)
  if (!metal || !siExpiry) {
    return null
  }
  if (perp === 'GLDRUBF' && metal !== 'GOLD') {
    return null
  }
  if (perp === 'SLVRUBF' && metal !== 'SILV') {
    return null
  }
  if (perp !== 'GLDRUBF' && perp !== 'SLVRUBF') {
    return null
  }
  const metalCode = `${metal}-${metalExpiry}`
  const futuresCode = `SI-${siExpiry}`
  const fairSpot = perp === 'GLDRUBF' ? 'GLDRUB_TOM' : 'SLVRUB_TOM'
  return {
    compareTicker: `${perp}_fair_${futuresCode}_${metalCode}`,
    compareLabel: `Fair ${perp}/${futuresCode}/${metalCode}`,
    futuresCode,
    spotCode: fairSpot,
    chartSpotCode: perp,
    /** USD в GOLD и SI сокращается — в fair только r_RUB. */
    foreignRate: 'NONE',
    invertChartOrder: true,
    offset: 0,
  }
}

function findSpecByFuturesAndChartSpot(
  futuresRoot: string,
  chartSpotCode: string,
): ChartFairQuarterlySpec | null {
  const root = futuresRoot.toUpperCase()
  const chartSpot = chartSpotCode.toUpperCase()
  return (
    CHART_FAIR_QUARTERLY_SPECS.find(
      (spec) =>
        spec.futuresRoot === root &&
        (spec.chartSpotCode === chartSpot || spec.fairSpotCode === chartSpot),
    ) ?? null
  )
}

function findSpecByFairAlias(
  futuresRoot: string,
  fairSpotCode: string,
): ChartFairQuarterlySpec | null {
  const root = futuresRoot.toUpperCase()
  const fairSpot = fairSpotCode.toUpperCase()
  return (
    CHART_FAIR_QUARTERLY_SPECS.find(
      (spec) => spec.futuresRoot === root && spec.fairSpotCode === fairSpot,
    ) ?? null
  )
}

function buildOverlay(
  spec: ChartFairQuarterlySpec,
  expiry: string,
): ChartFairQuarterlyOverlay {
  const futuresCode = `${spec.futuresRoot}-${expiry}`
  return {
    compareTicker: `${futuresCode}_fair_${spec.fairSpotCode}`,
    compareLabel: `Fair ${spec.chartSpotCode}/${futuresCode}`,
    futuresCode,
    spotCode: spec.fairSpotCode,
    chartSpotCode: spec.chartSpotCode,
    foreignRate: spec.foreignRate,
    invertChartOrder: spec.invertChartOrder,
    offset: 0,
  }
}

/** Тикер без `MOEX:` и в верхнем регистре. */
function normalizeFairChartTicker(ticker: string): string {
  return ticker.trim().replace(/^MOEX:/i, '').toUpperCase()
}

/**
 * Кастомные отклонения fair для тикера графика; нет записи → пустой список.
 */
export function resolveChartFairCustomOffsets(ticker: string): number[] {
  const offsets = CHART_FAIR_CUSTOM_OFFSETS[normalizeFairChartTicker(ticker)]
  if (!offsets) {
    return []
  }
  return offsets.filter((offset) => Number.isFinite(offset) && offset !== 0)
}

/** Алиас Overlay со сдвигом: `CNY-3.27_fair_CNYRUB_TOM_off_-0.74`. */
function withFairOffset(
  overlay: ChartFairQuarterlyOverlay,
  offset: number,
): ChartFairQuarterlyOverlay {
  const sign = offset > 0 ? '+' : ''
  return {
    ...overlay,
    compareTicker: `${overlay.compareTicker}_off_${offset}`,
    compareLabel: `Fair ${sign}${offset} ${overlay.chartSpotCode}/${overlay.futuresCode}`,
    offset,
  }
}

/**
 * true, если основную справедливую на графике не рисуем.
 */
export function shouldHideChartFairMainOverlay(ticker: string): boolean {
  return CHART_FAIR_HIDE_MAIN_OVERLAY.has(normalizeFairChartTicker(ticker))
}

/**
 * Линии Overlay на графике: справедливая и кастомные отклонения, если заданы.
 */
export function resolveChartFairQuarterlyChartOverlays(
  ticker: string,
): ChartFairQuarterlyOverlay[] {
  const overlay = resolveChartFairQuarterlyOverlay(ticker)
  if (!overlay) {
    return []
  }
  const offsets = resolveChartFairCustomOffsets(ticker).map((offset) =>
    withFairOffset(overlay, offset),
  )
  return shouldHideChartFairMainOverlay(ticker) ? offsets : [overlay, ...offsets]
}

/** Сдвигает OHLC fair-бара на `offset` пунктов спреда. */
export function applyFairQuarterlyBarOffset<
  T extends { open: number; high: number; low: number; close: number },
>(bar: T, offset: number): T {
  if (!offset || !Number.isFinite(offset)) {
    return bar
  }
  return {
    ...bar,
    open: bar.open + offset,
    high: bar.high + offset,
    low: bar.low + offset,
    close: bar.close + offset,
  }
}

/**
 * Резолв оверлея: `SI-3.27/USDRUBF`, `GLDRUBF/GL-3.27`, тройник GLDRUBF×oz/SI/GOLD.
 */
export function resolveChartFairQuarterlyOverlay(ticker: string): ChartFairQuarterlyOverlay | null {
  const bare = ticker.trim().replace(/^MOEX:/i, '')
  const metalTriple = CHART_METAL_TRIPLE_RE.exec(bare)
  if (metalTriple?.[1] && metalTriple[2] && metalTriple[3] && metalTriple[4]) {
    return buildMetalTripleOverlay(
      metalTriple[1],
      metalTriple[3],
      metalTriple[4],
      metalTriple[2],
    )
  }
  const perpFutures = CHART_PERP_FUTURES_RE.exec(bare)
  if (perpFutures?.[5]) {
    const chartSpot = (perpFutures[1] ?? perpFutures[3] ?? '').toUpperCase()
    const futuresRoot = (perpFutures[2] ?? perpFutures[4] ?? '').toUpperCase()
    if (chartSpot && futuresRoot) {
      const spec = findSpecByFuturesAndChartSpot(futuresRoot, chartSpot)
      return spec ? buildOverlay(spec, perpFutures[5]) : null
    }
  }
  const futuresSpot = CHART_FUTURES_SPOT_RE.exec(bare)
  if (!futuresSpot?.[1] || !futuresSpot[2] || !futuresSpot[3]) {
    return null
  }
  const spec = findSpecByFuturesAndChartSpot(futuresSpot[1], futuresSpot[3])
  if (!spec || spec.invertChartOrder) {
    // GL-*/GLDRUBF на графике не используем — только GLDRUBF/GL-*.
    return null
  }
  return buildOverlay(spec, futuresSpot[2])
}

/**
 * Парсит slash-free fair-алиас → ноги + ставка.
 */
export function parseChartFairQuarterlyAlias(symbol: string): ChartFairQuarterlyOverlay | null {
  const bare = symbol.trim().replace(/^MOEX:/i, '')
  const metalTriple = FAIR_METAL_TRIPLE_ALIAS_RE.exec(bare)
  if (metalTriple?.[1] && metalTriple[2] && metalTriple[3] && metalTriple[4]) {
    return buildMetalTripleOverlay(
      metalTriple[1],
      metalTriple[3],
      metalTriple[4],
      metalTriple[2],
    )
  }
  const match = FAIR_ALIAS_RE.exec(bare)
  if (!match?.[1] || !match[2] || !match[3]) {
    return null
  }
  const spec = findSpecByFairAlias(match[1], match[3])
  if (!spec) {
    return null
  }
  const overlay = buildOverlay(spec, match[2])
  if (match[4] == null || match[4] === '') {
    return overlay
  }
  const offset = Number(match[4])
  if (!Number.isFinite(offset) || offset === 0) {
    return overlay
  }
  return withFairOffset(overlay, offset)
}

/** true, если тикер — fair-алиас (в т.ч. устаревший USDRUBF-тройник для сноса Overlay). */
export function isChartFairQuarterlyAlias(symbol: string): boolean {
  const bare = symbol.trim().replace(/^MOEX:/i, '')
  if (LEGACY_FAIR_METAL_TRIPLE_USDRUBF_ALIAS_RE.test(bare)) {
    return true
  }
  if (LEGACY_FAIR_CNY_RUBF_ALIAS_RE.test(bare)) {
    return true
  }
  return parseChartFairQuarterlyAlias(symbol) != null
}

/**
 * Живая иностранная ставка (доля) по валюте знаменателя.
 */
export async function fetchChartFairForeignRateAnnual(
  foreignRate: ChartFairForeignRate,
): Promise<number> {
  if (foreignRate === 'NONE') {
    return 0
  }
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
 * USD — EFFR search; CNY/EUR — константа; NONE — 0.
 */
export async function fetchChartFairForeignRateSeries(
  foreignRate: ChartFairForeignRate,
): Promise<FairRateSeries> {
  if (foreignRate === 'NONE') {
    return constantFairRateSeries(0, 0)
  }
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
 * Fair-спред: multiple × (F/S), либо multiple × (S/F) при invert.
 */
export function computeFairQuarterlySpreadValue(
  barTimeSec: number,
  expirySec: number,
  keyRateAnnual: number,
  foreignKeyRateAnnual: number,
  multiple = MOEX_SPREAD_MULTIPLE,
  invertChartOrder = false,
): number {
  const timeSec = barTimeSec > 1e12 ? barTimeSec / 1000 : barTimeSec
  const days = Math.max(0, (expirySec - timeSec) / 86400)
  const tau = days > 0 ? days / 365 : 0
  const rubFactor = 1 + (keyRateAnnual > 0 ? keyRateAnnual * tau : 0)
  const foreignFactor = 1 + (foreignKeyRateAnnual > 0 ? foreignKeyRateAnnual * tau : 0)
  if (invertChartOrder) {
    return (multiple * foreignFactor) / rubFactor
  }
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
  invertChartOrder = false,
): number {
  return computeFairQuarterlySpreadValue(
    barTimeSec,
    expirySec,
    resolveFairRateAnnualAt(rubSeries, barTimeSec),
    resolveFairRateAnnualAt(foreignSeries, barTimeSec),
    multiple,
    invertChartOrder,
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
  invertChartOrder = false,
): { time: number; open: number; high: number; low: number; close: number; volume: number } {
  const value = computeFairQuarterlySpreadValue(
    spotBarTimeMs / 1000,
    expirySec,
    keyRateAnnual,
    foreignKeyRateAnnual,
    MOEX_SPREAD_MULTIPLE,
    invertChartOrder,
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
  invertChartOrder = false,
): { time: number; open: number; high: number; low: number; close: number; volume: number } {
  const value = computeFairQuarterlySpreadValueAt(
    spotBarTimeMs / 1000,
    expirySec,
    rubSeries,
    foreignSeries,
    MOEX_SPREAD_MULTIPLE,
    invertChartOrder,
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
