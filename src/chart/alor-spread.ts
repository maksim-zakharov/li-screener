import type { Bar } from '@/assets/charting_library'

/** Множитель календарного / композитного спреда MOEX (как CHART_SPREAD_MULTIPLE). */
export const MOEX_SPREAD_MULTIPLE = 100

/** Грамм в тройской унции (GLDRUBF → $/oz). */
export const GLDRUBF_TROY_OUNCE_MULTIPLIER = 31.1

/** Нога композита `CODE` или `CODE*factor`. */
export interface CompositeLeg {
  /** Код Alor (без биржи и без `*factor`) */
  code: string
  /** Множитель OHLC (`GLDRUBF*31.1` → 31.1) */
  factor: number
  /** Делитель OHLC (SI/EU → 1000) */
  divisor: number
}

/** Ноги тикера `A/B` (legacy). */
export interface SpreadLegs {
  /** Левая нога */
  left: string
  /** Правая нога */
  right: string
}

/**
 * Bare без префикса MOEX/SPBX: `MOEX:SBER` → `SBER`.
 * `HYPERLIQUID:xyz:GOLD` и прочие CEX-префиксы не снимаем.
 */
export function bareLegCode(raw: string): string {
  const trimmed = raw.trim().replace(/^\[/, '').replace(/\]$/, '')
  const colon = trimmed.indexOf(':')
  if (colon > 0) {
    const ex = trimmed.slice(0, colon).toUpperCase()
    if (ex === 'MOEX' || ex === 'SPBX' || ex === 'SPB') {
      return trimmed.slice(colon + 1).trim()
    }
  }
  return trimmed
}

/**
 * Парсит `GOLD-12.26/GOLD-3.27` (с опциональным `MOEX:` на ногах).
 */
export function splitSpreadLegs(symbol: string, bare: (s: string) => string = bareLegCode): SpreadLegs | null {
  const legs = parseCompositeTicker(symbol, bare)
  if (!legs || legs.length !== 2) {
    return null
  }
  return { left: legs[0]!.code, right: legs[1]!.code }
}

/** Кросс USD|EUR / CNY вечные: шаг ×1000 (лот CNH), как smartmoney. */
export const MOEX_CNY_RUBF_SPREAD_MULTIPLE = 1000

/**
 * Делитель FORTS по базе (LOTVOLUME контракта): только на фьючерсной ноге.
 * Спред акция/фьюч: stock / (fut / d) × 100 ≈ 100.
 * На TQBR-акцию не ставить — иначе d сократится (HYDR/HYDR-12.26).
 * Как MOEX_FORTS_BASE_PRICE_DIVISOR на smartmoney.
 */
const MOEX_FORTS_BASE_PRICE_DIVISOR: Readonly<Record<string, number>> = {
  AFKS: 1000,
  AFLT: 100,
  ALRS: 100,
  BSPB: 10,
  CBOM: 1000,
  CHMFM: 10,
  FEES: 100000,
  FIXR: 10000,
  FLOT: 100,
  GAZR: 100,
  GMKN: 10,
  HYDR: 10000,
  IRAO: 10000,
  LKOH: 10,
  MAGN: 1000,
  MDMG: 10,
  MIX: 100,
  MOEX: 100,
  MTLR: 100,
  MTSI: 100,
  NLMK: 100,
  NOTKM: 10,
  PLZLM: 10,
  RENI: 100,
  ROSN: 100,
  RTKM: 100,
  RUAL: 100,
  SBRF: 100,
  SIBN: 10,
  SNGR: 1000,
  TATN: 100,
  UPRO: 10000,
  VKCO: 10,
  VTBR: 100,
}

/** Фьючерс SI (`SI`, `SI-12.26`, `SI1!`). */
function isSiFuturesCode(code: string): boolean {
  return /^SI(-\d{1,2}\.\d{2}|1!)?$/i.test(code.trim())
}

/** Фьючерс EU. */
function isEuFuturesCode(code: string): boolean {
  return /^EU(-\d{1,2}\.\d{2}|1!)?$/i.test(code.trim())
}

/** База FORTS: `SBRF-12.26` → `SBRF`, `SBRF1!` → `SBRF`, иначе uppercase code. */
function resolveFortsBaseCode(code: string): string {
  const trimmed = code.trim()
  const dated = /^([A-Za-z][A-Za-z0-9]*)-(\d{1,2})\.(\d{2})$/.exec(trimmed)
  if (dated) {
    return dated[1]!.toUpperCase()
  }
  const bang = /^([A-Za-z][A-Za-z0-9]*)1!$/i.exec(trimmed)
  if (bang) {
    return bang[1]!.toUpperCase()
  }
  return trimmed.toUpperCase()
}

/**
 * Нога — срочный контракт (`BASE-12.26` / `BASE1!`), не спот TQBR.
 */
function isMoexFortsContractCode(code: string): boolean {
  const trimmed = code.trim()
  return (
    /^[A-Za-z][A-Za-z0-9]*-(\d{1,2})\.(\d{2})$/.test(trimmed) ||
    /^[A-Za-z][A-Za-z0-9]*1!$/i.test(trimmed)
  )
}

/**
 * Делитель FORTS для кода ноги (1 если нет в таблице или это акция TQBR).
 * LOTVOLUME: HYDR 10000, SIBN 10, MTLR 100, GMKN 10, RUAL/MOEX/TATN 100, AFKS 1000, …
 */
export function getMoexFortsPriceDivisor(code: string): number {
  if (!isMoexFortsContractCode(code)) {
    return 1
  }
  const base = resolveFortsBaseCode(code)
  const div = MOEX_FORTS_BASE_PRICE_DIVISOR[base]
  return div != null && div > 0 ? div : 1
}

/**
 * Bare-коды ног тикера без factor (`GLDRUBF*31.1` → `GLDRUBF`).
 */
function compositeBareCodes(symbol: string, bare: (s: string) => string = bareLegCode): string[] {
  return symbol
    .split('/')
    .map((part) => {
      const stripped = bare(part.trim())
      const star = stripped.indexOf('*')
      return star > 0 ? stripped.slice(0, star).trim() : stripped
    })
    .filter(Boolean)
}

/**
 * USDRUBF|EURRUBF / CNYRUBF — шаг слияния ×1000.
 */
function isCnyRubfCrossTicker(symbol: string, bare: (s: string) => string = bareLegCode): boolean {
  const codes = compositeBareCodes(symbol, bare).map((c) => c.toUpperCase())
  if (codes.length < 2) {
    return false
  }
  const left = codes[0]!
  const right = codes[1]!
  if (right !== 'CNYRUBF' && right !== 'CNYRUB_TOM') {
    return false
  }
  return left === 'USDRUBF' || left === 'EURRUBF'
}

/** Display-масштаб forex-ноги: divisor ↑ → спред ↑ (делим котировку FX). */
type ForexLegPriceScale = Readonly<
  Record<string, { readonly factor?: number; readonly divisor?: number }>
>

/**
 * Масштаб FXPRO-ноги, чтобы спред MOEX/FXPRO ≈ 100…1000 (как fair на TradeFi).
 * Калибровка: PLT/PLD ~100; GOLD/SILV ~1000; CNH-тройники ~1000.
 */
const FXPRO_LEG_PRICE_SCALE: ForexLegPriceScale = {
  /** было factor 10 → ~0.1; divisor 100 = ×1000 к тому экрану */
  XAUUSD: { divisor: 100 },
  /** было factor 100 → ~0.1; divisor 10 = ×1000 */
  XAGUSD: { divisor: 10 },
  /** ~100 — без изменений */
  XPTUSD: { divisor: 1000 },
  /** ~100 — без изменений */
  XPDUSD: { divisor: 1000 },
  /** было factor 100 → ~0.1; divisor 10 = ×1000 */
  USDCNH: { divisor: 10 },
  EURCNH: { divisor: 10 },
}

/**
 * Alfa / BCS (MT5 rfd): целевой экран ~100 (как fair), не ~1000 как у части FXPRO.
 * Без FXPRO-делителей на металлах/CNY: иначе GOLD/SILV/тройники ~1000.
 * PLT/PLD / USDRUB / EURRUB — и так ~100 без scale.
 */
const ALFAFX_LEG_PRICE_SCALE: ForexLegPriceScale = {
  // пусто: не наследовать FXPRO XAU/XAG/XPT/XPD/CNH divisors
}

/** BCS — тот же rfd-канон, что Alfa. */
const BCSFX_LEG_PRICE_SCALE: ForexLegPriceScale = ALFAFX_LEG_PRICE_SCALE

/**
 * Vantage CFD: экран ~100 (как Alfa/fair), без FXPRO-делителей.
 * Иначе GOLD~10k, PLT/PLD~100k, CNH-тройники~1M.
 */
const VANTAGE_LEG_PRICE_SCALE: ForexLegPriceScale = ALFAFX_LEG_PRICE_SCALE

/** Gerchik MT5 — тот же fair-экран ~100. */
const GERCHIK_LEG_PRICE_SCALE: ForexLegPriceScale = ALFAFX_LEG_PRICE_SCALE

/** BybitFX CFD — тот же fair-экран ~100. */
const BYBITFX_LEG_PRICE_SCALE: ForexLegPriceScale = ALFAFX_LEG_PRICE_SCALE

type ForexBrokerScalePrefix =
  | 'FXPRO'
  | 'ALFAFX'
  | 'BCSFX'
  | 'VANTAGE'
  | 'GERCHIK'
  | 'BYBITFX'

/**
 * Префикс брокера и bare: `ALFAFX:XAUUSD` → `{ broker: ALFAFX, bare: XAUUSD }`.
 * Bare без префикса — как FXPRO (обратная совместимость тикеров).
 */
function forexBrokerBareSymbol(
  code: string,
): { broker: ForexBrokerScalePrefix; bare: string } | null {
  const trimmed = code.trim()
  if (!trimmed) {
    return null
  }
  const u = trimmed.toUpperCase()
  for (const prefix of ['FXPRO', 'ALFAFX', 'BCSFX', 'VANTAGE', 'GERCHIK', 'BYBITFX'] as const) {
    const head = `${prefix}:`
    if (u.startsWith(head)) {
      return { broker: prefix, bare: u.slice(head.length) }
    }
  }
  if (u in FXPRO_LEG_PRICE_SCALE || u in ALFAFX_LEG_PRICE_SCALE) {
    return { broker: 'FXPRO', bare: u }
  }
  return null
}

/** Таблица масштаба по брокеру. */
function forexLegPriceScaleFor(
  broker: ForexBrokerScalePrefix,
): ForexLegPriceScale {
  if (broker === 'ALFAFX') {
    return ALFAFX_LEG_PRICE_SCALE
  }
  if (broker === 'BCSFX') {
    return BCSFX_LEG_PRICE_SCALE
  }
  if (broker === 'VANTAGE') {
    return VANTAGE_LEG_PRICE_SCALE
  }
  if (broker === 'GERCHIK') {
    return GERCHIK_LEG_PRICE_SCALE
  }
  if (broker === 'BYBITFX') {
    return BYBITFX_LEG_PRICE_SCALE
  }
  return FXPRO_LEG_PRICE_SCALE
}

/**
 * Bare forex-символ: `FXPRO:XAUUSD` / `ALFAFX:…` / `BCSFX:…` / bare → `XAUUSD`.
 */
function fxproBareSymbol(code: string): string | null {
  return forexBrokerBareSymbol(code)?.bare ?? null
}

/**
 * Применяет display-масштаб к forex-ноге композита (FXPRO / Alfa / BCS).
 */
function applyFxproLegPriceScale(leg: CompositeLeg): void {
  const parsed = forexBrokerBareSymbol(leg.code)
  if (!parsed) {
    return
  }
  const scale = forexLegPriceScaleFor(parsed.broker)[parsed.bare]
  if (!scale) {
    return
  }
  if (scale.factor != null && scale.factor > 0) {
    leg.factor *= scale.factor
  }
  if (scale.divisor != null && scale.divisor > 0) {
    leg.divisor *= scale.divisor
  }
}

/**
 * Парсит композит: `A/B`, `GLDRUBF*31.1/USDRUBF/GOLD-12.26`.
 * SI/EU /1000; FORTS equity/MIX — divisor только на фьючерсной ноге
 * (HYDR/HYDR-12.26 → stock/1 ÷ fut/10000; SBER/SBRF-12.26 → SBRF/100).
 * FXPRO / Alfa / BCS: display-масштаб forex-ноги (см. FXPRO_LEG_PRICE_SCALE / ALFAFX_…).
 */
export function parseCompositeTicker(
  symbol: string,
  bare: (s: string) => string = bareLegCode,
): CompositeLeg[] | null {
  if (!symbol.includes('/')) {
    return null
  }
  const rawParts = symbol
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean)
  if (rawParts.length < 2) {
    return null
  }

  const legs: CompositeLeg[] = rawParts.map((part) => {
    const stripped = bare(part)
    const star = stripped.indexOf('*')
    let code = stripped
    let factor = 1
    if (star > 0) {
      code = stripped.slice(0, star).trim()
      const f = Number(stripped.slice(star + 1).trim())
      if (Number.isFinite(f) && f > 0) {
        factor = f
      }
    }
    return { code, factor, divisor: 1 }
  })

  if (legs.some((leg) => !leg.code)) {
    return null
  }

  for (const leg of legs) {
    /**
     * SI/EU всегда /1000 (в т.ч. EU/EU календарь, средняя нога
     * EURRUBF/SI/ED, EU/SI/ED — иначе список/график без масштаба).
     */
    if (isSiFuturesCode(leg.code) || isEuFuturesCode(leg.code)) {
      leg.divisor = 1000
    }
  }

  for (const leg of legs) {
    if (leg.divisor !== 1) {
      continue
    }
    const fortDiv = getMoexFortsPriceDivisor(leg.code)
    if (fortDiv > 1) {
      leg.divisor = fortDiv
    }
  }

  for (const leg of legs) {
    applyFxproLegPriceScale(leg)
  }

  return legs
}

/** Нога золота в $/oz (FXPRO / CEX / HL / BybitFX `XAUUSD+`). */
function isGoldUsdOzLeg(code: string): boolean {
  const u = code.trim().toUpperCase()
  const bare = fxproBareSymbol(u)
  if (bare === 'XAUUSD' || bare === 'XAUUSD+') {
    return true
  }
  if (/^(BINANCE|ASTER|BYBIT):XAUUSDT$/.test(u)) {
    return true
  }
  if (u === 'GATEIO:XAU_USDT') {
    return true
  }
  return u === 'HYPERLIQUID:XYZ:GOLD'
}

/** Нога серебра в $/oz (FXPRO / CEX / HL). */
function isSilverUsdOzLeg(code: string): boolean {
  const u = code.trim().toUpperCase()
  if (fxproBareSymbol(u) === 'XAGUSD') {
    return true
  }
  if (/^(BINANCE|ASTER|BYBIT):XAGUSDT$/.test(u)) {
    return true
  }
  if (u === 'GATEIO:XAG_USDT') {
    return true
  }
  return u === 'HYPERLIQUID:XYZ:SILVER'
}

/**
 * GOLD-…/goldOz/SILV-…/silverOz — отношение базисов
 * (GOLD/XAU)/(SILV/XAG)×100, не left-assoc из 4 делений.
 * FXPRO, Alfa, BCS, Vantage, Gerchik, BybitFX, Binance, Aster, Bybit, Gate, Hyperliquid.
 */
export function isGoldSilverBasisFourLeg(
  legsOrCodes: readonly CompositeLeg[] | readonly string[],
): boolean {
  const codes = legsOrCodes.map((item) =>
    (typeof item === 'string' ? item : item.code).trim().toUpperCase(),
  )
  if (codes.length !== 4) {
    return false
  }
  if (!/^GOLD-/.test(codes[0]!)) {
    return false
  }
  if (!/^SILV-/.test(codes[2]!)) {
    return false
  }
  return isGoldUsdOzLeg(codes[1]!) && isSilverUsdOzLeg(codes[3]!)
}

/** @deprecated используйте {@link isGoldSilverBasisFourLeg} */
export const isGoldSilverFxBasisFourLeg = isGoldSilverBasisFourLeg

/**
 * Шаги слияния (длина = legs-1): промежуточные ×1, последний ×100
 * (USDRUBF|EURRUBF/CNYRUBF → ×1000; GOLD/XAU/SILV/XAG → 1/1/100 для парных базисов).
 */
export function compositeStepMultiples(legCount: number, ticker?: string): number[] {
  if (legCount < 2) {
    return []
  }
  if (ticker && legCount === 4) {
    const legs = parseCompositeTicker(ticker)
    if (legs && isGoldSilverBasisFourLeg(legs)) {
      return [1, 1, MOEX_SPREAD_MULTIPLE]
    }
  }
  const steps = new Array(legCount - 1).fill(1) as number[]
  steps[steps.length - 1] =
    ticker && isCnyRubfCrossTicker(ticker) ? MOEX_CNY_RUBF_SPREAD_MULTIPLE : MOEX_SPREAD_MULTIPLE
  return steps
}

/**
 * Склейка масштабированных цен ног: left-assoc или парные базисы GOLD/SILV.
 */
export function foldCompositeScaledPrices(
  scaled: ReadonlyArray<number | null | undefined>,
  legs: readonly CompositeLeg[],
  ticker?: string,
): number | null {
  if (scaled.length !== legs.length || scaled.length < 2) {
    return null
  }
  if (isGoldSilverBasisFourLeg(legs) && scaled.length === 4) {
    const gold = scaled[0]
    const xau = scaled[1]
    const silv = scaled[2]
    const xag = scaled[3]
    if (gold == null || xau == null || silv == null || xag == null) {
      return null
    }
    if (!(xau > 0) || !(xag > 0)) {
      return null
    }
    const goldBasis = gold / xau
    const silverBasis = silv / xag
    if (silverBasis === 0 || !Number.isFinite(goldBasis) || !Number.isFinite(silverBasis)) {
      return null
    }
    const value = (goldBasis / silverBasis) * MOEX_SPREAD_MULTIPLE
    return Number.isFinite(value) ? value : null
  }
  const steps = compositeStepMultiples(legs.length, ticker)
  let value = scaled[0]
  if (value == null || !Number.isFinite(value)) {
    return null
  }
  for (let i = 1; i < scaled.length; i++) {
    const right = scaled[i]
    const step = steps[i - 1] ?? MOEX_SPREAD_MULTIPLE
    if (right == null || right === 0 || !Number.isFinite(right)) {
      return null
    }
    value = (value / right) * step
    if (!Number.isFinite(value)) {
      return null
    }
  }
  return value
}

/** Масштаб OHLC ноги: ×factor / divisor. */
export function scaleLegBar(bar: Bar, factor: number, divisor: number): Bar {
  const m = factor / (divisor > 0 ? divisor : 1)
  if (m === 1) {
    return bar
  }
  return {
    ...bar,
    open: bar.open * m,
    high: bar.high * m,
    low: bar.low * m,
    close: bar.close * m,
  }
}

/**
 * Как smartmoney `calculateCandle(..., multiple, 'div')`: (L/R)×multiple.
 */
export function ratioSpreadBar(left: Bar, right: Bar, multiple = MOEX_SPREAD_MULTIPLE): Bar | null {
  if (!(right.open > 0) || !(right.high > 0) || !(right.low > 0) || !(right.close > 0)) {
    return null
  }
  const open = (left.open / right.open) * multiple
  const close = (left.close / right.close) * multiple
  const high = (left.high / right.high) * multiple
  const low = (left.low / right.low) * multiple
  if (![open, close, high, low].every(Number.isFinite)) {
    return null
  }
  return {
    time: left.time,
    open,
    close,
    high: Math.max(open, close, high),
    low: Math.min(open, close, low),
    volume: Math.min(left.volume ?? 0, right.volume ?? 0),
  }
}

/**
 * Пересечение по time + ratio-merge (как getCommonCandles + calculateCandle на фронте).
 */
export function mergeSpreadHistory(
  leftBars: Bar[],
  rightBars: Bar[],
  multiple = MOEX_SPREAD_MULTIPLE,
): Bar[] {
  const rightByTime = new Map(rightBars.map((bar) => [bar.time, bar]))
  const out: Bar[] = []
  for (const left of leftBars) {
    const right = rightByTime.get(left.time)
    if (!right) {
      continue
    }
    const spread = ratioSpreadBar(left, right, multiple)
    if (spread) {
      out.push(spread)
    }
  }
  return out
}

/** Плоская свеча по last close (forward-fill отсутствующей ноги). */
function flatBarAtTime(last: Bar, time: number): Bar {
  return {
    time,
    open: last.close,
    high: last.close,
    low: last.close,
    close: last.close,
    volume: 0,
  }
}

/**
 * Нога с внешней площадкой (`BYBIT:…`, `BINANCE:…`, forex) — не MOEX/SPBX.
 */
export function isExternalCompositeLegCode(code: string): boolean {
  const trimmed = code.trim()
  const colon = trimmed.indexOf(':')
  if (colon <= 0) {
    return false
  }
  const ex = trimmed.slice(0, colon).toUpperCase()
  return ex !== 'MOEX' && ex !== 'SPBX' && ex !== 'SPB'
}

/**
 * Union timestamps + forward-fill last close (как smartmoney alignCandlesWithForwardFill).
 * Нужно для MOEX↔CEX: точное пересечение даёт дыры на листании.
 */
export function mergeSpreadHistoryForwardFill(
  leftBars: Bar[],
  rightBars: Bar[],
  multiple = MOEX_SPREAD_MULTIPLE,
): Bar[] {
  if (leftBars.length === 0 || rightBars.length === 0) {
    return []
  }
  const leftByTime = new Map(leftBars.map((bar) => [bar.time, bar]))
  const rightByTime = new Map(rightBars.map((bar) => [bar.time, bar]))
  const allTimes = [...new Set([...leftByTime.keys(), ...rightByTime.keys()])].sort(
    (a, b) => a - b,
  )
  const out: Bar[] = []
  let lastLeft: Bar | null = null
  let lastRight: Bar | null = null
  for (const time of allTimes) {
    const leftAt = leftByTime.get(time)
    const rightAt = rightByTime.get(time)
    if (leftAt) {
      lastLeft = leftAt
    }
    if (rightAt) {
      lastRight = rightAt
    }
    if (!lastLeft || !lastRight) {
      continue
    }
    const spread = ratioSpreadBar(
      leftAt ?? flatBarAtTime(lastLeft, time),
      rightAt ?? flatBarAtTime(lastRight, time),
      multiple,
    )
    if (spread) {
      out.push(spread)
    }
  }
  return out
}

/**
 * Выравнивает time баров на сетку ТФ (ms), чтобы MOEX и Bybit сходились в merge.
 */
export function alignBarsToTf(bars: Bar[], tfSec: number): Bar[] {
  if (!(tfSec > 0) || bars.length === 0) {
    return bars
  }
  const stepMs = tfSec * 1000
  const byTime = new Map<number, Bar>()
  for (const bar of bars) {
    if (!Number.isFinite(bar.time)) {
      continue
    }
    const time = Math.floor(bar.time / stepMs) * stepMs
    byTime.set(time, { ...bar, time })
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time)
}

/**
 * N-ногие истории: scale ног → left-assoc (L/R)×step
 * (GOLD/XAU/SILV/XAG — парные базисы).
 * С внешней ногой — forward-fill; иначе точное пересечение.
 */
export function mergeCompositeHistory(
  histories: Bar[][],
  legs: CompositeLeg[],
  ticker?: string,
  tfSec = 0,
): Bar[] {
  if (legs.length < 2 || histories.length !== legs.length) {
    return []
  }
  const useForwardFill = legs.some((leg) => isExternalCompositeLegCode(leg.code))
  const mergePair = useForwardFill ? mergeSpreadHistoryForwardFill : mergeSpreadHistory
  const scaled = histories.map((bars, idx) => {
    const leg = legs[idx]!
    const aligned = alignBarsToTf(bars, tfSec)
    return aligned.map((bar) => scaleLegBar(bar, leg.factor, leg.divisor))
  })
  if (isGoldSilverBasisFourLeg(legs) && scaled.length === 4) {
    const goldBasis = mergePair(scaled[0]!, scaled[1]!, 1)
    const silverBasis = mergePair(scaled[2]!, scaled[3]!, 1)
    return mergePair(goldBasis, silverBasis, MOEX_SPREAD_MULTIPLE)
  }
  const steps = compositeStepMultiples(legs.length, ticker)
  let merged = scaled[0]!
  for (let i = 1; i < scaled.length; i++) {
    merged = mergePair(merged, scaled[i]!, steps[i - 1] ?? MOEX_SPREAD_MULTIPLE)
  }
  return merged
}

/**
 * Самый ранний time (ms) среди историй.
 * Datafeed API: `nextTime` — Unix ms (как `Bar.time`).
 */
export function earliestBarTimeMs(histories: Bar[][]): number | undefined {
  let minMs: number | undefined
  for (const bars of histories) {
    for (const bar of bars) {
      if (minMs == null || bar.time < minMs) {
        minMs = bar.time
      }
    }
  }
  return minMs
}

/** @deprecated используйте earliestBarTimeMs (nextTime в ms). */
export function earliestBarTimeSec(histories: Bar[][]): number | undefined {
  const ms = earliestBarTimeMs(histories)
  return ms != null ? Math.floor(ms / 1000) : undefined
}

/**
 * nextTime (ms) при пустом merge спреда.
 * Если одна нога пустая (CEX до листинга), а другая нет — не отдаём earliest MOEX,
 * иначе TV уходит влево и спамит пустые kline.
 */
export function nextTimeForEmptyCompositeMerge(histories: Bar[][]): number | undefined {
  const anyEmpty = histories.some((bars) => bars.length === 0)
  const anyData = histories.some((bars) => bars.length > 0)
  if (anyEmpty && anyData) {
    return undefined
  }
  return earliestBarTimeMs(histories)
}

/**
 * Склейка live-баров ног в одну свечу спреда (совпадающий time).
 */
export function mergeCompositeLiveBars(
  legBars: Bar[],
  legs: CompositeLeg[],
  ticker?: string,
): Bar | null {
  if (legBars.length !== legs.length || legBars.length < 2) {
    return null
  }
  const t0 = legBars[0]!.time
  if (legBars.some((b) => b.time !== t0)) {
    return null
  }
  return foldLiveCompositeBars(legBars, legs, ticker)
}

/**
 * Live-спред как на smartmoney-client (`candleAtTimeOrFlat` / forex forward-fill):
 * при совпадении time — полный OHLC merge; если CEX ушёл вперёд — плоская
 * свеча по last close отстающей ноги на `max(time)`.
 */
export function mergeCompositeLiveBarsRelaxed(
  legBars: Bar[],
  legs: CompositeLeg[],
  ticker?: string,
  tfSec = 0,
): Bar | null {
  if (legBars.length !== legs.length || legBars.length < 2) {
    return null
  }
  const stepMs = tfSec > 0 ? tfSec * 1000 : 0
  const aligned = legBars.map((bar) => ({
    ...bar,
    time: stepMs > 0 ? Math.floor(bar.time / stepMs) * stepMs : bar.time,
  }))
  const exact = mergeCompositeLiveBars(aligned, legs, ticker)
  if (exact) {
    return exact
  }
  const time = Math.max(...aligned.map((bar) => bar.time))
  /** Как `candleAtTimeOrFlat` на фронте: актуальная нога целиком, отстающая — flat close. */
  const asOf: Bar[] = aligned.map((bar) =>
    bar.time === time
      ? { ...bar, time }
      : {
          time,
          open: bar.close,
          high: bar.close,
          low: bar.close,
          close: bar.close,
          volume: 0,
        },
  )
  return foldLiveCompositeBars(asOf, legs, ticker)
}

function foldLiveCompositeBars(
  legBars: Bar[],
  legs: CompositeLeg[],
  ticker?: string,
): Bar | null {
  const scaled = legBars.map((bar, idx) => scaleLegBar(bar, legs[idx]!.factor, legs[idx]!.divisor))
  if (isGoldSilverBasisFourLeg(legs) && scaled.length === 4) {
    const goldBasis = ratioSpreadBar(scaled[0]!, scaled[1]!, 1)
    const silverBasis = ratioSpreadBar(scaled[2]!, scaled[3]!, 1)
    if (!goldBasis || !silverBasis) {
      return null
    }
    return ratioSpreadBar(goldBasis, silverBasis, MOEX_SPREAD_MULTIPLE)
  }
  const steps = compositeStepMultiples(legs.length, ticker)
  let merged: Bar | null = scaled[0]!
  for (let i = 1; i < scaled.length; i++) {
    merged = ratioSpreadBar(merged, scaled[i]!, steps[i - 1] ?? MOEX_SPREAD_MULTIPLE)
    if (!merged) {
      return null
    }
  }
  return merged
}
