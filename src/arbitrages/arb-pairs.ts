import { parseCompositeTicker } from '@/chart/alor-spread'

/** Арбитражная пара для списка / графика. */
export interface ArbPair {
  /** Уникальный id (= ticker) */
  id: string
  /** Тикер графика: ноги через `/` */
  ticker: string
  /** Подпись в списке */
  label: string
  /** Краткое описание */
  description: string
  /**
   * Лотности ног при базовом объёме `defaultBaseLots` (первая нога).
   * Календарные — 1:1; GLD-тройки — 311 / SI≈36 / GOLD 10.
   */
  lotRatios: number[]
  /** Базовый объём (лоты первой ноги) по умолчанию */
  defaultBaseLots: number
}

/** Календарный спред 1:1. */
function calendarPair(ticker: string, description = ''): ArbPair {
  return ratioPair(ticker, [1, 1], 1, description)
}

/** Пара с заданным соотношением лотов. */
function ratioPair(
  ticker: string,
  lotRatios: number[],
  defaultBaseLots: number,
  description = '',
): ArbPair {
  return {
    id: ticker,
    ticker,
    label: ticker.replace(/\*/g, '×').replace(/\//g, ' / '),
    description,
    lotRatios,
    defaultBaseLots,
  }
}

/** Тройская унция, г (как в arbitrage-calculator). */
export const METAL_TROY_OUNCE_GRAMS = 31.1

/** База тройника золота: граммы / лоты GOLD. */
export const GOLD_TRIPLE_GRAMS = 311
export const GOLD_TRIPLE_METAL_LOTS = 10

/** База тройника серебра: граммы / лоты SILV (10 лотов/oz × 20 oz). */
export const SILVER_TRIPLE_GRAMS = 622
export const SILVER_TRIPLE_METAL_LOTS = 200

/** Металл тройника по кодам ног. */
export type MetalTripleKind = 'gold' | 'silver'

/**
 * Нога ₽/г золота: вечник `GLDRUBF` или датированный `GL-*`.
 */
function isGoldRubGramLeg(code: string): boolean {
  const bare = code.replace(/^MOEX:/i, '').trim().toUpperCase()
  return bare === 'GLDRUBF' || /^GL-\d/i.test(bare)
}

/**
 * Нога ₽/г серебра: вечник `SLVRUBF` или датированный `SL-*`.
 */
function isSilverRubGramLeg(code: string): boolean {
  const bare = code.replace(/^MOEX:/i, '').trim().toUpperCase()
  return bare === 'SLVRUBF' || /^SL-\d/i.test(bare)
}

/**
 * Золото / серебро тройник: ₽/г (вечник или датированный) + FX + фьючерс металла, ≥3 ног.
 * Не путать с hedge GOLD/CEX (там 1:10).
 */
export function resolveMetalTripleKind(codes: readonly string[]): MetalTripleKind | null {
  if (codes.length < 3) {
    return null
  }
  const bare = (c: string) => c.replace(/^MOEX:/i, '').trim().toUpperCase()
  const hasSilverRub = codes.some((c) => isSilverRubGramLeg(c))
  const hasGoldRub = codes.some((c) => isGoldRubGramLeg(c))
  const hasSilvFut = codes.some((c) => /^SILV-/i.test(bare(c)))
  const hasGoldFut = codes.some((c) => /^(?:GOLD|GD)-/i.test(bare(c)))
  if (hasSilverRub && hasSilvFut) {
    return 'silver'
  }
  if (hasGoldRub && hasGoldFut) {
    return 'gold'
  }
  return null
}

/**
 * Первая нога ₽/г без `*31.1` → дописывает множитель унции, чтобы спред был ~100.
 * `GL-3.27/SI-3.27/GOLD-3.27` → `GL-3.27*31.1/SI-3.27/GOLD-3.27`.
 */
export function normalizeMetalTripleTicker(ticker: string): string {
  const parts = ticker.split('/')
  if (parts.length < 3) {
    return ticker
  }
  const first = parts[0]!.trim()
  if (!first || first.includes('*')) {
    return ticker
  }
  const prefixMatch = /^(MOEX:)/i.exec(first)
  const prefix = prefixMatch?.[1] ?? ''
  const code = prefix ? first.slice(prefix.length).trim() : first
  if (!isGoldRubGramLeg(code) && !isSilverRubGramLeg(code)) {
    return ticker
  }
  parts[0] = `${prefix}${code}*${METAL_TROY_OUNCE_GRAMS}`
  return parts.join('/')
}

/** Тикер фьючерса металла из ног (GOLD-3.27 / GD-3.27 / SILV-3.27). */
export function resolveMetalFuturesCode(codes: readonly string[]): string | null {
  const raw = codes.find((c) => /^(?:GOLD|GD|SILV)-/i.test(c.replace(/^MOEX:/i, '')))
  if (!raw) {
    return null
  }
  return raw.replace(/^MOEX:/i, '').replace(/^GD-/i, 'GOLD-')
}

/**
 * Лотности тройника от цены металла $/oz (LAST GOLD/SILV).
 * Формулы как в arbitrage-calculator XpbeeCalculator:
 * - gold SI = GOLD / 1000 / 31.1 × grams
 * - silver SI = (SILV / 1000 / 31.1) × 100 × grams
 * USDRUBF ≈ SI ($1000).
 */
export function resolveMetalTripleLotRatios(
  kind: MetalTripleKind,
  metalUsdPrice: number | null | undefined,
): { lotRatios: number[]; defaultBaseLots: number } {
  if (kind === 'silver') {
    const grams = SILVER_TRIPLE_GRAMS
    const metalLots = SILVER_TRIPLE_METAL_LOTS
    const fxLots =
      metalUsdPrice != null && metalUsdPrice > 0
        ? grams * (metalUsdPrice / 1000 / METAL_TROY_OUNCE_GRAMS) * 100
        : 0
    return { lotRatios: [grams, fxLots, metalLots], defaultBaseLots: grams }
  }
  const grams = GOLD_TRIPLE_GRAMS
  const metalLots = GOLD_TRIPLE_METAL_LOTS
  const fxLots =
    metalUsdPrice != null && metalUsdPrice > 0
      ? grams * (metalUsdPrice / 1000 / METAL_TROY_OUNCE_GRAMS)
      : 0
  return { lotRatios: [grams, fxLots, metalLots], defaultBaseLots: grams }
}

/**
 * Тройник металл ×31.1 / FX / GOLD|SILV.
 * Статичные лотности — fallback; в UI пересчёт от LAST металла.
 */
function metalTriplePair(ticker: string, description = ''): ArbPair {
  const normalized = normalizeMetalTripleTicker(ticker)
  const legs = parseCompositeTicker(normalized)
  const codes = legs?.map((l) => l.code) ?? []
  const kind = resolveMetalTripleKind(codes) ?? 'gold'
  const { lotRatios, defaultBaseLots } = resolveMetalTripleLotRatios(kind, null)
  return {
    id: normalized,
    ticker: normalized,
    label: normalized.replace(/\*/g, '×').replace(/\//g, ' / '),
    description,
    lotRatios,
    defaultBaseLots,
  }
}

/** EUR-нога тройника ED (€1000): EURRUBF / EU-*. */
function isEurFxLeg(code: string): boolean {
  return code === 'EURRUBF' || /^EU-\d/i.test(code)
}

/** USD-нога тройника ED ($1000): USDRUBF / SI-*. */
function isUsdFxLeg(code: string): boolean {
  return code === 'USDRUBF' || /^SI-\d/i.test(code)
}

/** CNY-нога тройника UCNY (¥1000): CNYRUBF / CNY-*. */
function isCnyFxLeg(code: string): boolean {
  return code === 'CNYRUBF' || /^CNY-\d/i.test(code)
}

/** Тикер ED из ног (ED-3.27 / ED-6.27). */
export function resolveEdFuturesCode(codes: readonly string[]): string | null {
  return codes.find((c) => /^ED-\d/i.test(c)) ?? null
}

/** Тикер UCNY из ног (UCNY-3.27). */
export function resolveUcnyFuturesCode(codes: readonly string[]): string | null {
  return codes.find((c) => /^UCNY-\d/i.test(c)) ?? null
}

/**
 * Тройник EUR / USD / ED (порядок ног важен).
 * Как EU/SI/EURUSD в калькуляторе: средняя USD-нога = LAST(ED).
 * Примеры: EURRUBF/USDRUBF/ED, EURRUBF/SI/ED, EU/USDRUBF/ED.
 */
export function isEdFxTriple(codes: readonly string[]): boolean {
  if (codes.length !== 3) {
    return false
  }
  return (
    isEurFxLeg(codes[0]!) &&
    isUsdFxLeg(codes[1]!) &&
    resolveEdFuturesCode([codes[2]!]) != null
  )
}

/**
 * Тройник USD / CNY / UCNY (порядок ног важен).
 * Как SI/CNY/USDCNH: средняя CNY-нога = LAST(UCNY).
 * Примеры: SI/CNYRUBF/UCNY, USDRUBF/CNY/UCNY.
 */
export function isUcnyFxTriple(codes: readonly string[]): boolean {
  if (codes.length !== 3) {
    return false
  }
  return (
    isUsdFxLeg(codes[0]!) &&
    isCnyFxLeg(codes[1]!) &&
    resolveUcnyFuturesCode([codes[2]!]) != null
  )
}

/**
 * Лотности EUR/USD/ED от LAST ED (EURUSD).
 * 1 EUR (€1000) ↔ edPrice USD ($1000) ↔ 1 ED.
 * Масштаб SI /1000 — только в композите списка/графика, не в калькуляторе.
 */
export function resolveEdFxTripleLotRatios(
  edPrice: number | null | undefined,
): { lotRatios: number[]; defaultBaseLots: number } {
  const usdLots = edPrice != null && edPrice > 0 ? edPrice : 0
  return { lotRatios: [1, usdLots, 1], defaultBaseLots: 1 }
}

/**
 * Лотности USD/CNY/UCNY от LAST UCNY (USDCNY).
 * 1 SI|USDRUBF ($1000) ↔ ucnyPrice CNY (¥1000) ↔ 1 UCNY.
 */
export function resolveUcnyFxTripleLotRatios(
  ucnyPrice: number | null | undefined,
): { lotRatios: number[]; defaultBaseLots: number } {
  const cnyLots = ucnyPrice != null && ucnyPrice > 0 ? ucnyPrice : 0
  return { lotRatios: [1, cnyLots, 1], defaultBaseLots: 1 }
}

/**
 * Пара SI|EU-…/CNY-… (оба FORTS; SI $1000, EU €1000, CNY ¥1000).
 * 1 left ↔ LAST(left) / LAST(CNY) / 1000 лотов CNY.
 */
export function isSiCnyFxPair(codes: readonly string[]): boolean {
  if (codes.length !== 2) {
    return false
  }
  return /^(SI|EU)-\d/i.test(codes[0]!) && /^CNY-\d/i.test(codes[1]!)
}

/**
 * Синтетика EURUSD: EURRUBF|EU-* / SI-* (€1000 / $1000).
 * 1 EUR ↔ LAST(EUR) / LAST(SI) лотов SI.
 */
export function isEurSiFxPair(codes: readonly string[]): boolean {
  if (codes.length !== 2) {
    return false
  }
  const left = codes[0]!
  const right = codes[1]!
  const leftOk = left.toUpperCase() === 'EURRUBF' || /^EU-\d/i.test(left)
  return leftOk && /^SI-\d/i.test(right)
}

/**
 * Котировка EUR/SI: вечник ~88, фьючерс ~88000 → рубли за 1 единицу валюты.
 */
function normalizeThousandFxLast(last: number): number {
  return last >= 1000 ? last / 1000 : last
}

/** Префикс forex-брокера в тикере арбитража. */
export type ArbForexBrokerPrefix =
  | 'FXPRO'
  | 'ALFAFX'
  | 'BCSFX'
  | 'VANTAGE'
  | 'GERCHIK'
  | 'BYBITFX'

/**
 * Канонические символы брокера в UI-тикере (`ALFAFX:XAUUSD`).
 * У MT5 на wire часто `XAUUSDrfd` / `#WTI` — коннектор уже нормализует;
 * здесь маска **после** канона, и она разная по брокерам (FXPRO CNH vs Alfa RUB).
 */
export interface ForexBrokerSymbolMask {
  /** Золото (обычно `XAUUSD`) */
  xau?: string
  /** Серебро */
  xag?: string
  /** Платина */
  xpt?: string
  /** Палладий */
  xpd?: string
  /**
   * Brent spot/CFD после канона коннектора:
   * FXPRO `BRENT`, Vantage `UKOUSD`, MT5 (Alfa/BCS/Gerchik) `LCO`.
   */
  brent?: string
  /**
   * NatGas spot/CFD после канона:
   * FXPRO `NAT.GAS`, Vantage `NG-C`, MT5 (Alfa/BCS/Gerchik) `NGAS`.
   */
  natgas?: string
  /** USD/CNH|CNY для тройника SI/CNY/fx */
  usdCnh?: string
  /** EUR/CNH|CNY для тройника EU/CNY/fx */
  eurCnh?: string
  /** USD/RUB спот (Alfa/BCS) */
  usdRub?: string
  /** EUR/RUB спот */
  eurRub?: string
  /** CNY/RUB спот */
  cnyRub?: string
  /** EUR/USD спот для хеджа ED (FXPRO `EURUSD`) */
  eurUsd?: string
}

/**
 * Маски символов по брокеру.
 * Alfa — live-каталог trade.alfaforex.ru (XAUUSDrfd→XAUUSD, USDRUBrfd→USDRUB, …).
 * BCS — пока как Alfa (тот же rfd-канон в Go); при расхождении править только эту запись.
 */
export const FOREX_BROKER_SYMBOL_MASKS: Record<
  ArbForexBrokerPrefix,
  ForexBrokerSymbolMask
> = {
  FXPRO: {
    xau: 'XAUUSD',
    xag: 'XAGUSD',
    xpt: 'XPTUSD',
    xpd: 'XPDUSD',
    brent: 'BRENT',
    natgas: 'NAT.GAS',
    usdCnh: 'USDCNH',
    eurCnh: 'EURCNH',
    eurUsd: 'EURUSD',
  },
  ALFAFX: {
    xau: 'XAUUSD',
    xag: 'XAGUSD',
    xpt: 'XPTUSD',
    xpd: 'XPDUSD',
    brent: 'LCO',
    natgas: 'NGAS',
    usdCnh: 'USDCNY',
    eurCnh: 'EURCNY',
    usdRub: 'USDRUB',
    eurRub: 'EURRUB',
    cnyRub: 'CNYRUB',
  },
  BCSFX: {
    xau: 'XAUUSD',
    xag: 'XAGUSD',
    xpt: 'XPTUSD',
    xpd: 'XPDUSD',
    brent: 'LCO',
    natgas: 'NGAS',
    usdCnh: 'USDCNY',
    eurCnh: 'EURCNY',
    usdRub: 'USDRUB',
    eurRub: 'EURRUB',
    cnyRub: 'CNYRUB',
  },
  VANTAGE: {
    xau: 'XAUUSD',
    xag: 'XAGUSD',
    xpt: 'XPTUSD',
    xpd: 'XPDUSD',
    brent: 'UKOUSD',
    natgas: 'NG-C',
    usdCnh: 'USDCNH',
    eurCnh: 'EURCNH',
  },
  /** Gerchik MT5 Web — металлы/CNH как FXPRO; нефть/газ как MT5 `LCO`/`NGAS`. */
  GERCHIK: {
    xau: 'XAUUSD',
    xag: 'XAGUSD',
    xpt: 'XPTUSD',
    xpd: 'XPDUSD',
    brent: 'LCO',
    natgas: 'NGAS',
    usdCnh: 'USDCNH',
    eurCnh: 'EURCNH',
  },
  /** Bybit TradFi CFD: форекс/золото с `+`, нефть `UKOUSD`, газ `NG-C`. */
  BYBITFX: {
    xau: 'XAUUSD+',
    xag: 'XAGUSD',
    xpt: 'XPTUSD',
    xpd: 'XPDUSD',
    brent: 'UKOUSD',
    natgas: 'NG-C',
    usdCnh: 'USDCNH+',
    eurUsd: 'EURUSD+',
  },
}

/** Forex CNH-нога тройника (`FXPRO:USDCNH` / `ALFAFX:…` / bare). */
function isForexCnhLeg(code: string): boolean {
  const u = code.trim().toUpperCase()
  if (u === 'USDCNH' || u === 'EURCNH' || u === 'USDCNY' || u === 'EURCNY') {
    return true
  }
  return /^(FXPRO|ALFAFX|BCSFX|VANTAGE|GERCHIK|BYBITFX):(USDCNH|EURCNH|USDCNY|EURCNY|USDCNH\+)$/.test(
    u,
  )
}

/**
 * Тройник SI|EU|EURRUBF / CNY|CNYRUBF / forex CNH (FXPRO / Alfa / BCS).
 * Средняя CNY-нога = LAST forex CNH (как SI/CNY/USDCNH_xp в калькуляторе).
 */
export function isFxproCnhTriple(codes: readonly string[]): boolean {
  if (codes.length !== 3) {
    return false
  }
  const left = codes[0]!
  const mid = codes[1]!
  const right = codes[2]!
  const leftOk =
    /^SI-\d/i.test(left) || /^EU-\d/i.test(left) || left.toUpperCase() === 'EURRUBF'
  const midOk = /^CNY-\d/i.test(mid) || mid.toUpperCase() === 'CNYRUBF'
  return leftOk && midOk && isForexCnhLeg(right)
}

/**
 * Лотности SI|EU / CNY / FXPRO CNH — как XpbeeCalculator
 * (`SI/CNY/USDCNH_xp`, `EU/CNY/EURCNH_xp`): 1 left ↔ cnhPrice CNY ↔ 0.01 forex.
 */
export function resolveFxproCnhTripleLotRatios(
  cnhPrice: number | null | undefined,
): { lotRatios: number[]; defaultBaseLots: number } {
  const cnyLots = cnhPrice != null && cnhPrice > 0 ? cnhPrice : 0
  return { lotRatios: [1, cnyLots, 0.01], defaultBaseLots: 1 }
}

function fxproCnhTriplePair(ticker: string, description = ''): ArbPair {
  const { lotRatios, defaultBaseLots } = resolveFxproCnhTripleLotRatios(null)
  return {
    id: ticker,
    ticker,
    label: ticker.replace(/\*/g, '×').replace(/\//g, ' / '),
    description,
    lotRatios,
    defaultBaseLots,
  }
}

/**
 * Лотности MOEX ↔ FXPRO из arbitrage-calculator `XpbeeCalculator`
 * (GOLD/XAUUSD_xp, SILV/XAGUSD_xp, PLT/XPTUSD_xp, PLD/XPDUSD_xp, ED/EURUSD).
 */
const FXPRO_XP_LOTS_BY_MOEX_ROOT: Readonly<
  Record<string, { lotRatios: number[]; defaultBaseLots: number }>
> = {
  /** 1 ED ↔ 0.01 EURUSD (FxproCalculator ED/EURUSD) */
  ED: { lotRatios: [1, 0.01], defaultBaseLots: 1 },
  /** 1 GOLD ↔ 0.01 XAUUSD */
  GOLD: { lotRatios: [1, 0.01], defaultBaseLots: 1 },
  /** 5 SILV ↔ 0.01 XAGUSD (ratio 1 : 0.002) */
  SILV: { lotRatios: [1, 0.002], defaultBaseLots: 5 },
  /** 1 PLT ↔ 0.01 XPTUSD */
  PLT: { lotRatios: [1, 0.01], defaultBaseLots: 1 },
  /** 1 PLD ↔ 0.01 XPDUSD */
  PLD: { lotRatios: [1, 0.01], defaultBaseLots: 1 },
  /** 1 BR ↔ 0.01 BRENT / UKOUSD / LCO (FxproCalculator) */
  BR: { lotRatios: [1, 0.01], defaultBaseLots: 1 },
  /** 1 NG ↔ 0.01 NAT.GAS / NG-C / NGAS (FxproCalculator) */
  NG: { lotRatios: [1, 0.01], defaultBaseLots: 1 },
}

/** Лотности FXPRO для MOEX-корня (fallback 1 : 0.01). */
function fxproXpbeeLots(moex: string): { lotRatios: number[]; defaultBaseLots: number } {
  return (
    FXPRO_XP_LOTS_BY_MOEX_ROOT[moexRootFromContract(moex)] ?? {
      lotRatios: [1, 0.01],
      defaultBaseLots: 1,
    }
  )
}

/** MOEX FORTS / forex-брокер металл (лотности Xpbee / `*_xp`). */
function forexBrokerMoexPair(
  broker: ArbForexBrokerPrefix,
  moex: string,
  fxSymbol: string,
  description: string,
): ArbPair {
  const lots = fxproXpbeeLots(moex)
  return ratioPair(
    `${moex}/${broker}:${fxSymbol}`,
    lots.lotRatios,
    lots.defaultBaseLots,
    description,
  )
}

/**
 * (GOLD/XAU)/(SILV/XAG)×100 — отношение базисов forex-брокера.
 * Лотности: 1 GOLD : 0.01 XAU + 5 SILV : 0.01 XAG.
 */
function forexBrokerGoldSilverBasisPair(
  broker: ArbForexBrokerPrefix,
  expiry: string,
  xau: string,
  xag: string,
): ArbPair {
  return ratioPair(
    `GOLD-${expiry}/${broker}:${xau}/SILV-${expiry}/${broker}:${xag}`,
    [1, 0.01, 5, 0.01],
    1,
    `GOLD/XAU ÷ SILV/XAG · ${broker}`,
  )
}

/**
 * Набор MOEX ↔ forex по маске брокера.
 * FXPRO: металлы + ED/EURUSD + CNH-тройники; Alfa/BCS: металлы + RUB-пары (+ CNY-cross если есть в маске).
 */
function buildForexBrokerPairs(broker: ArbForexBrokerPrefix, label: string): ArbPair[] {
  const mask = FOREX_BROKER_SYMBOL_MASKS[broker]
  const out: ArbPair[] = []

  if (mask.eurUsd) {
    out.push(
      forexBrokerMoexPair(broker, 'ED-3.27', mask.eurUsd, `ED · FORTS / ${label}`),
      forexBrokerMoexPair(broker, 'ED-6.27', mask.eurUsd, `ED · FORTS / ${label}`),
    )
  }
  if (mask.xau) {
    out.push(
      forexBrokerMoexPair(broker, 'GOLD-3.27', mask.xau, `GOLD · FORTS / ${label}`),
      forexBrokerMoexPair(broker, 'GOLD-6.27', mask.xau, `GOLD · FORTS / ${label}`),
    )
  }
  if (mask.xag) {
    out.push(
      forexBrokerMoexPair(broker, 'SILV-3.27', mask.xag, `SILV · FORTS / ${label}`),
      forexBrokerMoexPair(broker, 'SILV-6.27', mask.xag, `SILV · FORTS / ${label}`),
    )
  }
  if (mask.xau && mask.xag) {
    out.push(
      forexBrokerGoldSilverBasisPair(broker, '3.27', mask.xau, mask.xag),
      forexBrokerGoldSilverBasisPair(broker, '6.27', mask.xau, mask.xag),
    )
  }
  if (mask.xpt) {
    out.push(
      forexBrokerMoexPair(broker, 'PLT-3.27', mask.xpt, `PLT · FORTS / ${label}`),
      forexBrokerMoexPair(broker, 'PLT-6.27', mask.xpt, `PLT · FORTS / ${label}`),
    )
  }
  if (mask.xpd) {
    out.push(
      forexBrokerMoexPair(broker, 'PLD-3.27', mask.xpd, `PLD · FORTS / ${label}`),
      forexBrokerMoexPair(broker, 'PLD-6.27', mask.xpd, `PLD · FORTS / ${label}`),
    )
  }
  // BR: текущий + следующий FORTS (ISS LASTTRADEDATE: BR-1.27 / BR-2.27)
  if (mask.brent) {
    out.push(
      forexBrokerMoexPair(broker, 'BR-1.27', mask.brent, `BR · FORTS / ${label}`),
      forexBrokerMoexPair(broker, 'BR-2.27', mask.brent, `BR · FORTS / ${label}`),
    )
  }
  // NG: текущий + следующий FORTS (ISS: NG-12.26 / NG-1.27)
  if (mask.natgas) {
    out.push(
      forexBrokerMoexPair(broker, 'NG-12.26', mask.natgas, `NG · FORTS / ${label}`),
      forexBrokerMoexPair(broker, 'NG-1.27', mask.natgas, `NG · FORTS / ${label}`),
    )
  }

  if (mask.usdRub) {
    out.push(
      calendarPair(`SI-3.27/${broker}:${mask.usdRub}`, `SI · ${label} ${mask.usdRub}`),
      calendarPair(`SI-6.27/${broker}:${mask.usdRub}`, `SI · ${label} ${mask.usdRub}`),
      calendarPair(`USDRUBF/${broker}:${mask.usdRub}`, `USDRUBF · ${label} ${mask.usdRub}`),
    )
  }
  if (mask.eurRub) {
    out.push(
      calendarPair(`EU-3.27/${broker}:${mask.eurRub}`, `EU · ${label} ${mask.eurRub}`),
      calendarPair(`EU-6.27/${broker}:${mask.eurRub}`, `EU · ${label} ${mask.eurRub}`),
      calendarPair(`EURRUBF/${broker}:${mask.eurRub}`, `EURRUBF · ${label} ${mask.eurRub}`),
    )
  }
  if (mask.cnyRub) {
    out.push(
      calendarPair(`CNY-3.27/${broker}:${mask.cnyRub}`, `CNY · ${label} ${mask.cnyRub}`),
      calendarPair(`CNY-6.27/${broker}:${mask.cnyRub}`, `CNY · ${label} ${mask.cnyRub}`),
      calendarPair(`CNYRUBF/${broker}:${mask.cnyRub}`, `CNYRUBF · ${label} ${mask.cnyRub}`),
      calendarPair(`CNYRUB_TOM/${broker}:${mask.cnyRub}`, `CNYRUB_TOM · ${label} ${mask.cnyRub}`),
    )
  }

  if (mask.usdCnh) {
    out.push(
      fxproCnhTriplePair(
        `SI-3.27/CNY-3.27/${broker}:${mask.usdCnh}`,
        `SI/CNY · ${label} ${mask.usdCnh}`,
      ),
      fxproCnhTriplePair(
        `SI-6.27/CNY-6.27/${broker}:${mask.usdCnh}`,
        `SI/CNY · ${label} ${mask.usdCnh}`,
      ),
    )
  }
  if (mask.eurCnh) {
    out.push(
      fxproCnhTriplePair(
        `EU-3.27/CNY-3.27/${broker}:${mask.eurCnh}`,
        `EU/CNY · ${label} ${mask.eurCnh}`,
      ),
      fxproCnhTriplePair(
        `EU-6.27/CNY-6.27/${broker}:${mask.eurCnh}`,
        `EU/CNY · ${label} ${mask.eurCnh}`,
      ),
      fxproCnhTriplePair(
        `EURRUBF/CNYRUBF/${broker}:${mask.eurCnh}`,
        `EURRUBF/CNYRUBF · ${label} ${mask.eurCnh}`,
      ),
    )
  }

  return out
}

/**
 * (GOLD/CEX)/(SILV/CEX)×100 — отношение базисов TradeFi CEX/HL.
 * Лотности GOLD+SILV из HyperliquidCalculator: 1:10 + 1:10.
 */
function cexGoldSilverBasisPair(
  expiry: string,
  goldCex: string,
  silverCex: string,
  venueLabel: string,
): ArbPair {
  const gold = tradefiCexLots(`GOLD-${expiry}`)
  const silv = tradefiCexLots(`SILV-${expiry}`)
  return ratioPair(
    `GOLD-${expiry}/${goldCex}/SILV-${expiry}/${silverCex}`,
    [...gold.lotRatios, ...silv.lotRatios],
    gold.defaultBaseLots,
    `GOLD/XAU ÷ SILV/XAG · ${venueLabel}`,
  )
}

/**
 * Лотности SI|EU/CNY: на 1 left лотов CNY = LAST(left) / LAST(CNY) / 1000.
 * SI/EU в Alor/ISS часто ~83000 — тогда /1000; если уже ~83 — не делим повторно.
 */
export function resolveSiCnyPairLotRatios(
  leftLast: number | null | undefined,
  cnyLast: number | null | undefined,
): { lotRatios: number[]; defaultBaseLots: number } {
  if (
    leftLast == null ||
    cnyLast == null ||
    !Number.isFinite(leftLast) ||
    !Number.isFinite(cnyLast) ||
    !(leftLast > 0) ||
    !(cnyLast > 0)
  ) {
    return { lotRatios: [1, 0], defaultBaseLots: 1 }
  }
  const leftNorm = leftLast >= 1000 ? leftLast / 1000 : leftLast
  return { lotRatios: [1, leftNorm / cnyLast], defaultBaseLots: 1 }
}

/** Пара SI|EU/CNY: вторая нога пересчитывается от LAST left и LAST CNY. */
function siCnyFxPair(ticker: string, description = ''): ArbPair {
  const { lotRatios, defaultBaseLots } = resolveSiCnyPairLotRatios(null, null)
  return {
    id: ticker,
    ticker,
    label: ticker.replace(/\*/g, '×').replace(/\//g, ' / '),
    description,
    lotRatios,
    defaultBaseLots,
  }
}

/**
 * Лотности EURRUBF|EU / SI: на 1 EUR лотов SI = LAST(EUR) / LAST(SI)
 * после нормализации тысячного масштаба фьючерсов.
 */
export function resolveEurSiPairLotRatios(
  leftLast: number | null | undefined,
  siLast: number | null | undefined,
): { lotRatios: number[]; defaultBaseLots: number } {
  if (
    leftLast == null ||
    siLast == null ||
    !Number.isFinite(leftLast) ||
    !Number.isFinite(siLast) ||
    !(leftLast > 0) ||
    !(siLast > 0)
  ) {
    return { lotRatios: [1, 1], defaultBaseLots: 1 }
  }
  const leftNorm = normalizeThousandFxLast(leftLast)
  const siNorm = normalizeThousandFxLast(siLast)
  if (!(siNorm > 0)) {
    return { lotRatios: [1, 1], defaultBaseLots: 1 }
  }
  return { lotRatios: [1, leftNorm / siNorm], defaultBaseLots: 1 }
}

/** Пара EUR/SI: вторая нога пересчитывается от LAST обеих ног. */
function eurSiFxPair(ticker: string, description = ''): ArbPair {
  const { lotRatios, defaultBaseLots } = resolveEurSiPairLotRatios(null, null)
  return {
    id: ticker,
    ticker,
    label: ticker.replace(/\*/g, '×').replace(/\//g, ' / '),
    description,
    lotRatios,
    defaultBaseLots,
  }
}

/**
 * Пара USDRUBF|EURRUBF / CNYRUBF.
 * 1 FX ↔ LAST(FX) / LAST(CNYRUBF) лотов CNYRUBF.
 */
export function isFxCnyrubfPair(codes: readonly string[]): boolean {
  if (codes.length !== 2) {
    return false
  }
  const left = codes[0]!.toUpperCase()
  const right = codes[1]!.toUpperCase()
  return (left === 'USDRUBF' || left === 'EURRUBF') && right === 'CNYRUBF'
}

/**
 * Лотности USDRUBF|EURRUBF / CNYRUBF: CNYRUBF на 1 FX = LAST(FX) / LAST(CNYRUBF).
 */
export function resolveFxCnyrubfPairLotRatios(
  fxLast: number | null | undefined,
  cnyrubfLast: number | null | undefined,
): { lotRatios: number[]; defaultBaseLots: number } {
  if (
    fxLast == null ||
    cnyrubfLast == null ||
    !Number.isFinite(fxLast) ||
    !Number.isFinite(cnyrubfLast) ||
    !(fxLast > 0) ||
    !(cnyrubfLast > 0)
  ) {
    return { lotRatios: [1, 0], defaultBaseLots: 1 }
  }
  return { lotRatios: [1, fxLast / cnyrubfLast], defaultBaseLots: 1 }
}

/** Пара FX/CNYRUBF: вторая нога от LAST обеих ног. */
function fxCnyrubfPair(ticker: string, description = ''): ArbPair {
  const { lotRatios, defaultBaseLots } = resolveFxCnyrubfPairLotRatios(null, null)
  return {
    id: ticker,
    ticker,
    label: ticker.replace(/\*/g, '×').replace(/\//g, ' / '),
    description,
    lotRatios,
    defaultBaseLots,
  }
}

/** Тройник EUR/USD: средняя нога пересчитывается от LAST ED. */
function edFxTriplePair(ticker: string, description = ''): ArbPair {
  const { lotRatios, defaultBaseLots } = resolveEdFxTripleLotRatios(null)
  return {
    id: ticker,
    ticker,
    label: ticker.replace(/\*/g, '×').replace(/\//g, ' / '),
    description,
    lotRatios,
    defaultBaseLots,
  }
}

/** Тройник SI/CNY: средняя нога пересчитывается от LAST UCNY. */
function ucnyFxTriplePair(ticker: string, description = ''): ArbPair {
  const { lotRatios, defaultBaseLots } = resolveUcnyFxTripleLotRatios(null)
  return {
    id: ticker,
    ticker,
    label: ticker.replace(/\*/g, '×').replace(/\//g, ' / '),
    description,
    lotRatios,
    defaultBaseLots,
  }
}

/** Id списка арбитражей в UI. */
export type ArbListId = 'forex' | 'stocks' | 'hl' | 'bn' | 'aster' | 'bybit' | 'gate'

/**
 * Лотности MOEX ↔ CEX TradeFi из arbitrage-calculator `HyperliquidCalculator`
 * (Bybit-калькулятор этих пар не содержит — для BN те же соотношения).
 * ratio: [MOEX, CEX], defaultBaseLots — лоты первой ноги.
 */
const TRADEFI_CEX_LOTS_BY_MOEX_ROOT: Readonly<
  Record<string, { lotRatios: number[]; defaultBaseLots: number }>
> = {
  BR: { lotRatios: [1, 10], defaultBaseLots: 1 },
  NG: { lotRatios: [1, 100], defaultBaseLots: 1 },
  ED: { lotRatios: [1, 1000], defaultBaseLots: 1 },
  GOLD: { lotRatios: [1, 10], defaultBaseLots: 1 },
  SILV: { lotRatios: [1, 10], defaultBaseLots: 1 },
  PLD: { lotRatios: [1, 1], defaultBaseLots: 1 },
  PLT: { lotRatios: [1, 1], defaultBaseLots: 1 },
  NASD: { lotRatios: [100, 1], defaultBaseLots: 100 },
}

/** Корень FORTS из контракта: `GOLD-3.27` → `GOLD`. */
function moexRootFromContract(moex: string): string {
  const m = /^([A-Za-z]+)/.exec(moex.trim())
  return (m?.[1] ?? moex).toUpperCase()
}

/** Лотности TradeFi CEX для MOEX-корня (fallback 1:1). */
function tradefiCexLots(moex: string): { lotRatios: number[]; defaultBaseLots: number } {
  return (
    TRADEFI_CEX_LOTS_BY_MOEX_ROOT[moexRootFromContract(moex)] ?? {
      lotRatios: [1, 1],
      defaultBaseLots: 1,
    }
  )
}

/**
 * TradeFi выходные: MOEX FORTS / Hyperliquid (как SpreadCalculatorSpreads, только HL).
 */
function hlMoexPair(moex: string, hlCoin: string, description: string): ArbPair {
  const lots = tradefiCexLots(moex)
  return ratioPair(
    `${moex}/HYPERLIQUID:${hlCoin}`,
    lots.lotRatios,
    lots.defaultBaseLots,
    description,
  )
}

/**
 * TradeFi: MOEX FORTS / Binance USDT-M (`BINANCE:XAUUSDT`).
 */
function bnMoexPair(moex: string, bnSymbol: string, description: string): ArbPair {
  const lots = tradefiCexLots(moex)
  return ratioPair(
    `${moex}/BINANCE:${bnSymbol}`,
    lots.lotRatios,
    lots.defaultBaseLots,
    description,
  )
}

/**
 * TradeFi: MOEX / Aster (`ASTER:XAUUSDT`).
 */
function asterMoexPair(moex: string, cexSymbol: string, description: string): ArbPair {
  const lots = tradefiCexLots(moex)
  return ratioPair(
    `${moex}/ASTER:${cexSymbol}`,
    lots.lotRatios,
    lots.defaultBaseLots,
    description,
  )
}

/**
 * TradeFi: MOEX / Bybit (`BYBIT:XAUUSDT`).
 */
function bybitMoexPair(moex: string, cexSymbol: string, description: string): ArbPair {
  const lots = tradefiCexLots(moex)
  return ratioPair(
    `${moex}/BYBIT:${cexSymbol}`,
    lots.lotRatios,
    lots.defaultBaseLots,
    description,
  )
}

/**
 * TradeFi: MOEX / Gate (`GATEIO:XAU_USDT`).
 */
function gateMoexPair(moex: string, cexSymbol: string, description: string): ArbPair {
  const lots = tradefiCexLots(moex)
  return ratioPair(
    `${moex}/GATEIO:${cexSymbol}`,
    lots.lotRatios,
    lots.defaultBaseLots,
    description,
  )
}

/**
 * MOEX crypto-вечники (*USDF) ↔ CEX: размер 1 контракта MOEX
 * (BTC 0.001 / ETH 0.01 / SOL 1 / XRP·TRX 100) в qty биржи (монеты).
 * BN / Aster / Bybit / HL — qty в монете; Gate — контракты × quanto.
 */
const CRYPTO_MOEX_PERPS = ['BTCUSDF', 'ETHUSDF', 'SOLUSDF', 'XRPUSDF', 'TRXUSDF'] as const

/** Лотности *USDF ↔ CEX с qty в монете (BN / Aster / Bybit / HL). */
const CRYPTO_CEX_COIN_LOTS: Readonly<
  Record<(typeof CRYPTO_MOEX_PERPS)[number], { lotRatios: number[]; defaultBaseLots: number }>
> = {
  BTCUSDF: { lotRatios: [1, 0.001], defaultBaseLots: 1 },
  ETHUSDF: { lotRatios: [1, 0.01], defaultBaseLots: 1 },
  SOLUSDF: { lotRatios: [1, 1], defaultBaseLots: 1 },
  XRPUSDF: { lotRatios: [1, 100], defaultBaseLots: 1 },
  TRXUSDF: { lotRatios: [1, 100], defaultBaseLots: 1 },
}

/**
 * Gate USDT-M quanto: BTC 0.0001 → 10 контрактов на 1 BTCUSDF;
 * ETH 0.01 → 1; SOL 1 → 1; XRP 10 → 10; TRX 100 → 1.
 */
const CRYPTO_GATE_LOTS: Readonly<
  Record<(typeof CRYPTO_MOEX_PERPS)[number], { lotRatios: number[]; defaultBaseLots: number }>
> = {
  BTCUSDF: { lotRatios: [1, 10], defaultBaseLots: 1 },
  ETHUSDF: { lotRatios: [1, 1], defaultBaseLots: 1 },
  SOLUSDF: { lotRatios: [1, 1], defaultBaseLots: 1 },
  XRPUSDF: { lotRatios: [1, 10], defaultBaseLots: 1 },
  TRXUSDF: { lotRatios: [1, 1], defaultBaseLots: 1 },
}

/** Символы CEX для crypto-вечников MOEX. */
const CRYPTO_CEX_SYMBOLS: Readonly<
  Record<
    (typeof CRYPTO_MOEX_PERPS)[number],
    { hl: string; bn: string; gate: string }
  >
> = {
  BTCUSDF: { hl: 'BTC', bn: 'BTCUSDT', gate: 'BTC_USDT' },
  ETHUSDF: { hl: 'ETH', bn: 'ETHUSDT', gate: 'ETH_USDT' },
  SOLUSDF: { hl: 'SOL', bn: 'SOLUSDT', gate: 'SOL_USDT' },
  XRPUSDF: { hl: 'XRP', bn: 'XRPUSDT', gate: 'XRP_USDT' },
  TRXUSDF: { hl: 'TRX', bn: 'TRXUSDT', gate: 'TRX_USDT' },
}

/** Пары MOEX *USDF ↔ CEX по всем крипто-биржам арбитражей. */
function buildCryptoMoexCexPairs(): {
  hl: ArbPair[]
  bn: ArbPair[]
  aster: ArbPair[]
  bybit: ArbPair[]
  gate: ArbPair[]
} {
  const hl: ArbPair[] = []
  const bn: ArbPair[] = []
  const aster: ArbPair[] = []
  const bybit: ArbPair[] = []
  const gate: ArbPair[] = []
  for (const moex of CRYPTO_MOEX_PERPS) {
    const sym = CRYPTO_CEX_SYMBOLS[moex]
    const coinLots = CRYPTO_CEX_COIN_LOTS[moex]
    const gateLots = CRYPTO_GATE_LOTS[moex]
    hl.push(
      ratioPair(
        `${moex}/HYPERLIQUID:${sym.hl}`,
        coinLots.lotRatios,
        coinLots.defaultBaseLots,
        `${moex} · HL`,
      ),
    )
    bn.push(
      ratioPair(
        `${moex}/BINANCE:${sym.bn}`,
        coinLots.lotRatios,
        coinLots.defaultBaseLots,
        `${moex} · BN`,
      ),
    )
    aster.push(
      ratioPair(
        `${moex}/ASTER:${sym.bn}`,
        coinLots.lotRatios,
        coinLots.defaultBaseLots,
        `${moex} · Aster`,
      ),
    )
    bybit.push(
      ratioPair(
        `${moex}/BYBIT:${sym.bn}`,
        coinLots.lotRatios,
        coinLots.defaultBaseLots,
        `${moex} · Bybit`,
      ),
    )
    gate.push(
      ratioPair(
        `${moex}/GATEIO:${sym.gate}`,
        gateLots.lotRatios,
        gateLots.defaultBaseLots,
        `${moex} · Gate`,
      ),
    )
  }
  return { hl, bn, aster, bybit, gate }
}

const CRYPTO_MOEX_CEX_PAIRS = buildCryptoMoexCexPairs()

/**
 * MOEX вечники на US-акции (*F, LASTTRADEDATE 2100) ↔ CEX.
 * 1 контракт MOEX ≈ 1 акция (STEPPRICE); BN/Bybit/Aster/HL — qty в акциях;
 * Gate — контракты × quanto (обычно 0.01 → 100 контрактов на 1 акцию).
 * Без ноги: CMGF, UF (нет ликвидного CEX).
 */
interface UsStockMoexCexRow {
  /** Тикер MOEX (`TSLAF`) */
  moex: string
  /** Underlying (`TSLA`) */
  base: string
  /** Есть `xyz:{base}` на HL */
  hl?: boolean
  /** Есть `{base}USDT` на Binance USDT-M */
  bn?: boolean
  /** Есть на Aster */
  aster?: boolean
  /** Есть на Bybit linear */
  bybit?: boolean
  /** Gate quanto (акций на 1 контракт); нет = без Gate */
  gateQuanto?: number
}

const US_STOCK_MOEX_CEX: readonly UsStockMoexCexRow[] = [
  { moex: 'AAOIF', base: 'AAOI', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'ABNBF', base: 'ABNB', gateQuanto: 0.01 },
  { moex: 'ADBEF', base: 'ADBE', bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'ALABF', base: 'ALAB', bn: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'AMDF', base: 'AMD', hl: true, bn: true, aster: true, gateQuanto: 0.01 },
  { moex: 'AMZNF', base: 'AMZN', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'ANTF', base: 'ANT', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'APPF', base: 'APP', hl: true, bn: true, gateQuanto: 0.01 },
  { moex: 'ARMF', base: 'ARM', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'BEF', base: 'BE', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'BIIBF', base: 'BIIB', bybit: true, gateQuanto: 0.01 },
  { moex: 'BSXF', base: 'BSX', gateQuanto: 0.1 },
  { moex: 'CIENF', base: 'CIEN', bn: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'COHRF', base: 'COHR', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'COINF', base: 'COIN', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'CRCLF', base: 'CRCL', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.1 },
  { moex: 'CRDOF', base: 'CRDO', bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'CRWDF', base: 'CRWD', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'CRWVF', base: 'CRWV', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'CVNAF', base: 'CVNA', bn: true, bybit: true, gateQuanto: 0.1 },
  { moex: 'DASHF', base: 'DASH', bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'DDOGF', base: 'DDOG', bn: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'DUOLF', base: 'DUOL', bybit: true, gateQuanto: 0.01 },
  { moex: 'GTLBF', base: 'GTLB', bn: true, bybit: true, gateQuanto: 0.1 },
  { moex: 'HOODF', base: 'HOOD', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'INTCF', base: 'INTC', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.1 },
  { moex: 'IRENF', base: 'IREN', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.1 },
  { moex: 'LITEF', base: 'LITE', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'LULUF', base: 'LULU', bybit: true, gateQuanto: 0.1 },
  { moex: 'MRNAF', base: 'MRNA', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'MSTRF', base: 'MSTR', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'NBISF', base: 'NBIS', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'NFLXF', base: 'NFLX', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'NOWF', base: 'NOW', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'ONF', base: 'ON', bn: true, aster: true, bybit: true, gateQuanto: 10 },
  { moex: 'PANWF', base: 'PANW', hl: true, bn: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'RDDTF', base: 'RDDT', hl: true, bn: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'SHOPF', base: 'SHOP', bn: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'SMCIF', base: 'SMCI', hl: true, bn: true, bybit: true, gateQuanto: 0.1 },
  { moex: 'SNDKF', base: 'SNDK', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'SNOWF', base: 'SNOW', hl: true, bn: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'SPOTF', base: 'SPOT', bybit: true, gateQuanto: 0.01 },
  { moex: 'TEAMF', base: 'TEAM', bn: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'TSLAF', base: 'TSLA', hl: true, bn: true, aster: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'TTWOF', base: 'TTWO', hl: true, bn: true, bybit: true, gateQuanto: 0.01 },
  { moex: 'UBERF', base: 'UBER', bn: true, aster: true, bybit: true, gateQuanto: 0.1 },
]

/** Пары MOEX US-stock *F ↔ CEX. */
function buildUsStockMoexCexPairs(): {
  hl: ArbPair[]
  bn: ArbPair[]
  aster: ArbPair[]
  bybit: ArbPair[]
  gate: ArbPair[]
} {
  const hl: ArbPair[] = []
  const bn: ArbPair[] = []
  const aster: ArbPair[] = []
  const bybit: ArbPair[] = []
  const gate: ArbPair[] = []
  const shareLots = { lotRatios: [1, 1] as number[], defaultBaseLots: 1 }
  for (const row of US_STOCK_MOEX_CEX) {
    if (row.hl) {
      hl.push(
        ratioPair(
          `${row.moex}/HYPERLIQUID:xyz:${row.base}`,
          shareLots.lotRatios,
          shareLots.defaultBaseLots,
          `${row.moex} · HL`,
        ),
      )
    }
    if (row.bn) {
      bn.push(
        ratioPair(
          `${row.moex}/BINANCE:${row.base}USDT`,
          shareLots.lotRatios,
          shareLots.defaultBaseLots,
          `${row.moex} · BN`,
        ),
      )
    }
    if (row.aster) {
      aster.push(
        ratioPair(
          `${row.moex}/ASTER:${row.base}USDT`,
          shareLots.lotRatios,
          shareLots.defaultBaseLots,
          `${row.moex} · Aster`,
        ),
      )
    }
    if (row.bybit) {
      bybit.push(
        ratioPair(
          `${row.moex}/BYBIT:${row.base}USDT`,
          shareLots.lotRatios,
          shareLots.defaultBaseLots,
          `${row.moex} · Bybit`,
        ),
      )
    }
    if (row.gateQuanto != null && row.gateQuanto > 0) {
      const gateContracts = 1 / row.gateQuanto
      gate.push(
        ratioPair(
          `${row.moex}/GATEIO:${row.base}_USDT`,
          [1, gateContracts],
          1,
          `${row.moex} · Gate`,
        ),
      )
    }
  }
  return { hl, bn, aster, bybit, gate }
}

const US_STOCK_MOEX_CEX_PAIRS = buildUsStockMoexCexPairs()

/**
 * Пара акция TQBR / фьючерс (1:1).
 * По умолчанию фьюч = `{stock}-3.27`; исключения: SBER→SBRF, GAZP→GAZR, MTSS→MTSI, SNGS→SNGR, NVTK→NOTKM, PLZL→PLZLM, TRNFP→TRNF, CHMF→CHMFM.
 */
function stockFuturePair(stock: string, futureRoot = stock): ArbPair {
  return calendarPair(`${stock}/${futureRoot}-3.27`, `${stock} · акция / фьючерс`)
}

/**
 * Форекс / металлы / валютные календарные спреды FORTS.
 */
export const ARB_FOREX_PAIRS: ArbPair[] = [
  calendarPair('GOLD-3.27/GOLD-6.27'),
  calendarPair('SILV-3.27/SILV-6.27'),
  // BR: текущий + следующий (BR-1.27 last 2027-01-04, BR-2.27 last 2027-02-01)
  calendarPair('BR-1.27/BR-2.27'),
  // NG: текущий + следующий (NG-12.26 last 2026-12-29, NG-1.27 last 2027-01-27)
  calendarPair('NG-12.26/NG-1.27'),
  calendarPair('ED-3.27/ED-6.27'),
  calendarPair('SI-3.27/SI-6.27'),
  calendarPair('EU-3.27/EU-6.27'),
  calendarPair('CNY-3.27/CNY-6.27'),
  calendarPair('CNY-3.27/CNYRUBF'),
  calendarPair('CNY-6.27/CNYRUBF'),
  calendarPair('SI-3.27/USDRUBF'),
  calendarPair('SI-6.27/USDRUBF'),
  calendarPair('EU-3.27/EURRUBF'),
  calendarPair('EU-6.27/EURRUBF'),
  /** Вечный EUR vs квартальный SI: синтетика EURUSD, SI = LAST(EUR)/LAST(SI). */
  eurSiFxPair('EURRUBF/SI-3.27', 'EURRUBF/SI · синтетика EURUSD'),
  eurSiFxPair('EURRUBF/SI-6.27', 'EURRUBF/SI · синтетика EURUSD'),
  calendarPair('MIX-3.27/IMOEXF'),
  // Crypto-вечники vs текущий + следующий датированный (ISS: *-3.27 / *-1.27)
  calendarPair('BTCUSDF/BTC-12.26'),
  calendarPair('BTCUSDF/BTC-1.27'),
  calendarPair('ETHUSDF/ETH-12.26'),
  calendarPair('ETHUSDF/ETH-1.27'),
  calendarPair('SOLUSDF/SOL-12.26'),
  calendarPair('SOLUSDF/SOL-1.27'),
  calendarPair('XRPUSDF/XRP-12.26'),
  calendarPair('XRPUSDF/XRP-1.27'),
  calendarPair('TRXUSDF/TRX-12.26'),
  calendarPair('TRXUSDF/TRX-1.27'),
  siCnyFxPair('SI-3.27/CNY-3.27'),
  siCnyFxPair('SI-6.27/CNY-6.27'),
  siCnyFxPair('SI-3.27/CNY-6.27'),
  siCnyFxPair('SI-6.27/CNY-3.27'),
  siCnyFxPair('EU-3.27/CNY-3.27'),
  siCnyFxPair('EU-6.27/CNY-6.27'),
  siCnyFxPair('EU-3.27/CNY-6.27'),
  siCnyFxPair('EU-6.27/CNY-3.27'),
  /** Синтетика EURUSD: EU €1000 / SI $1000, SI = LAST(EU)/LAST(SI). */
  eurSiFxPair('EU-3.27/SI-3.27', 'EU/SI · синтетика EURUSD'),
  eurSiFxPair('EU-6.27/SI-6.27', 'EU/SI · синтетика EURUSD'),
  fxCnyrubfPair('USDRUBF/CNYRUBF'),
  fxCnyrubfPair('EURRUBF/CNYRUBF'),
  edFxTriplePair('EURRUBF/USDRUBF/ED-3.27'),
  edFxTriplePair('EURRUBF/USDRUBF/ED-6.27'),
  edFxTriplePair('EURRUBF/SI-3.27/ED-3.27'),
  edFxTriplePair('EURRUBF/SI-6.27/ED-6.27'),
  edFxTriplePair('EU-3.27/USDRUBF/ED-3.27'),
  edFxTriplePair('EU-6.27/USDRUBF/ED-6.27'),
  edFxTriplePair('EU-3.27/SI-3.27/ED-3.27'),
  edFxTriplePair('EU-6.27/SI-6.27/ED-6.27'),
  ucnyFxTriplePair('SI-3.27/CNYRUBF/UCNY-3.27'),
  ucnyFxTriplePair('SI-6.27/CNYRUBF/UCNY-6.27'),
  ucnyFxTriplePair('SI-3.27/CNY-3.27/UCNY-3.27'),
  ucnyFxTriplePair('SI-6.27/CNY-6.27/UCNY-6.27'),
  ucnyFxTriplePair('USDRUBF/CNY-3.27/UCNY-3.27'),
  ucnyFxTriplePair('USDRUBF/CNY-6.27/UCNY-6.27'),
  calendarPair('GLDRUBF/GL-3.27'),
  calendarPair('GLDRUBF/GL-6.27'),
  calendarPair('SLVRUBF/SL-3.27'),
  calendarPair('SLVRUBF/SL-6.27'),
  /** GLDRUBF×oz / GOLD: лотности как ноги GLD-тройника (311 г / 10 GOLD). */
  ratioPair('GLDRUBF*31.1/GOLD-3.27', [GOLD_TRIPLE_GRAMS, GOLD_TRIPLE_METAL_LOTS], GOLD_TRIPLE_GRAMS),
  ratioPair('GLDRUBF*31.1/GOLD-6.27', [GOLD_TRIPLE_GRAMS, GOLD_TRIPLE_METAL_LOTS], GOLD_TRIPLE_GRAMS),
  metalTriplePair('GLDRUBF*31.1/USDRUBF/GOLD-3.27'),
  metalTriplePair('GLDRUBF*31.1/SI-3.27/GOLD-3.27'),
  metalTriplePair('GLDRUBF*31.1/USDRUBF/GOLD-6.27'),
  metalTriplePair('GLDRUBF*31.1/SI-6.27/GOLD-6.27'),
  /** Датированный GL / SI / GOLD: все три ноги FORTS, спред ≈ 100. */
  metalTriplePair('GL-3.27*31.1/SI-3.27/GOLD-3.27', 'GL/SI/GOLD · квартальный тройник'),
  metalTriplePair('GL-6.27*31.1/SI-6.27/GOLD-6.27', 'GL/SI/GOLD · квартальный тройник'),
  metalTriplePair('SLVRUBF*31.1/USDRUBF/SILV-3.27'),
  metalTriplePair('SLVRUBF*31.1/USDRUBF/SILV-6.27'),
  metalTriplePair('SLVRUBF*31.1/SI-3.27/SILV-3.27'),
  metalTriplePair('SLVRUBF*31.1/SI-6.27/SILV-6.27'),
  /** Датированный SL / SI / SILV: все три ноги FORTS, спред ≈ 100. */
  metalTriplePair('SL-3.27*31.1/SI-3.27/SILV-3.27', 'SL/SI/SILV · квартальный тройник'),
  metalTriplePair('SL-6.27*31.1/SI-6.27/SILV-6.27', 'SL/SI/SILV · квартальный тройник'),
]

/**
 * Акции TQBR vs квартальные фьючерсы `{ticker}-3.27`.
 */
export const ARB_STOCK_PAIRS: ArbPair[] = [
  stockFuturePair('SBER', 'SBRF'),
  stockFuturePair('GAZP', 'GAZR'),
  stockFuturePair('LKOH'),
  stockFuturePair('ROSN'),
  stockFuturePair('GMKN'),
  stockFuturePair('VTBR'),
  stockFuturePair('MGNT'),
  stockFuturePair('MOEX'),
  stockFuturePair('NVTK', 'NOTKM'),
  stockFuturePair('PLZL', 'PLZLM'),
  stockFuturePair('TATN'),
  stockFuturePair('SNGS', 'SNGR'),
  stockFuturePair('CHMF', 'CHMFM'),
  stockFuturePair('NLMK'),
  stockFuturePair('MAGN'),
  stockFuturePair('ALRS'),
  stockFuturePair('MTSS', 'MTSI'),
  stockFuturePair('AFLT'),
  stockFuturePair('AFKS'),
  stockFuturePair('RTKM'),
  stockFuturePair('HYDR'),
  stockFuturePair('FEES'),
  stockFuturePair('IRAO'),
  stockFuturePair('SIBN'),
  stockFuturePair('TRNFP', 'TRNF'),
  stockFuturePair('MTLR'),
  stockFuturePair('RUAL'),
  stockFuturePair('YDEX'),
  stockFuturePair('OZON'),
  stockFuturePair('VKCO'),
  stockFuturePair('POSI'),
  stockFuturePair('HEAD'),
  stockFuturePair('X5'),
  stockFuturePair('PHOR'),
  stockFuturePair('SMLT'),
  stockFuturePair('FLOT'),
  stockFuturePair('BSPB'),
  stockFuturePair('CBOM'),
  stockFuturePair('MDMG'),
  stockFuturePair('RENI'),
  stockFuturePair('LENT'),
  stockFuturePair('FIXR'),
  stockFuturePair('UPRO'),
]

/**
 * MOEX ↔ Hyperliquid (выходной TradeFi-калькулятор, только HL-ноги).
 */
export const ARB_HL_PAIRS: ArbPair[] = [
  // По тикеру: текущий + следующий (MOEX is_traded на 2026-12-05).
  hlMoexPair('GOLD-3.27', 'xyz:GOLD', 'GOLD · FORTS / HL'),
  hlMoexPair('GOLD-6.27', 'xyz:GOLD', 'GOLD · FORTS / HL'),
  hlMoexPair('SILV-3.27', 'xyz:SILVER', 'SILV · FORTS / HL'),
  hlMoexPair('SILV-6.27', 'xyz:SILVER', 'SILV · FORTS / HL'),
  cexGoldSilverBasisPair('3.27', 'HYPERLIQUID:xyz:GOLD', 'HYPERLIQUID:xyz:SILVER', 'HL'),
  cexGoldSilverBasisPair('6.27', 'HYPERLIQUID:xyz:GOLD', 'HYPERLIQUID:xyz:SILVER', 'HL'),
  hlMoexPair('PLT-3.27', 'xyz:PLATINUM', 'PLT · FORTS / HL'),
  hlMoexPair('PLT-6.27', 'xyz:PLATINUM', 'PLT · FORTS / HL'),
  hlMoexPair('PLD-3.27', 'xyz:PALLADIUM', 'PLD · FORTS / HL'),
  hlMoexPair('PLD-6.27', 'xyz:PALLADIUM', 'PLD · FORTS / HL'),
  hlMoexPair('NASD-3.27', 'xyz:XYZ100', 'NASD · FORTS / HL'),
  hlMoexPair('NASD-6.27', 'xyz:XYZ100', 'NASD · FORTS / HL'),
  hlMoexPair('ED-3.27', 'xyz:EUR', 'ED · FORTS / HL'),
  hlMoexPair('ED-6.27', 'xyz:EUR', 'ED · FORTS / HL'),
  // BR-11.26 / BR-3.27 сняты с торгов → 1.27 + 2.27
  hlMoexPair('BR-1.27', 'xyz:BRENTOIL', 'BR · FORTS / HL'),
  hlMoexPair('BR-2.27', 'xyz:BRENTOIL', 'BR · FORTS / HL'),
  // NG-10.26 / NG-11.26 эксп. → 12.26 + 1.27
  hlMoexPair('NG-12.26', 'xyz:NATGAS', 'NG · FORTS / HL'),
  hlMoexPair('NG-1.27', 'xyz:NATGAS', 'NG · FORTS / HL'),
  ...CRYPTO_MOEX_CEX_PAIRS.hl,
  ...US_STOCK_MOEX_CEX_PAIRS.hl,
]

/**
 * MOEX ↔ Binance USDT-M (те же контракты, что HL; без NASD/ED — нет BN-ноги в TradeFi).
 */
export const ARB_BN_PAIRS: ArbPair[] = [
  bnMoexPair('GOLD-3.27', 'XAUUSDT', 'GOLD · FORTS / BN'),
  bnMoexPair('GOLD-6.27', 'XAUUSDT', 'GOLD · FORTS / BN'),
  bnMoexPair('SILV-3.27', 'XAGUSDT', 'SILV · FORTS / BN'),
  bnMoexPair('SILV-6.27', 'XAGUSDT', 'SILV · FORTS / BN'),
  cexGoldSilverBasisPair('3.27', 'BINANCE:XAUUSDT', 'BINANCE:XAGUSDT', 'BN'),
  cexGoldSilverBasisPair('6.27', 'BINANCE:XAUUSDT', 'BINANCE:XAGUSDT', 'BN'),
  bnMoexPair('PLT-3.27', 'XPTUSDT', 'PLT · FORTS / BN'),
  bnMoexPair('PLT-6.27', 'XPTUSDT', 'PLT · FORTS / BN'),
  bnMoexPair('PLD-3.27', 'XPDUSDT', 'PLD · FORTS / BN'),
  bnMoexPair('PLD-6.27', 'XPDUSDT', 'PLD · FORTS / BN'),
  bnMoexPair('BR-1.27', 'BZUSDT', 'BR · FORTS / BN'),
  bnMoexPair('BR-2.27', 'BZUSDT', 'BR · FORTS / BN'),
  bnMoexPair('NG-12.26', 'NATGASUSDT', 'NG · FORTS / BN'),
  bnMoexPair('NG-1.27', 'NATGASUSDT', 'NG · FORTS / BN'),
  ...CRYPTO_MOEX_CEX_PAIRS.bn,
  ...US_STOCK_MOEX_CEX_PAIRS.bn,
]

/**
 * MOEX ↔ Aster USDT-M (тот же набор, что BN).
 */
export const ARB_ASTER_PAIRS: ArbPair[] = [
  asterMoexPair('GOLD-3.27', 'XAUUSDT', 'GOLD · FORTS / Aster'),
  asterMoexPair('GOLD-6.27', 'XAUUSDT', 'GOLD · FORTS / Aster'),
  asterMoexPair('SILV-3.27', 'XAGUSDT', 'SILV · FORTS / Aster'),
  asterMoexPair('SILV-6.27', 'XAGUSDT', 'SILV · FORTS / Aster'),
  cexGoldSilverBasisPair('3.27', 'ASTER:XAUUSDT', 'ASTER:XAGUSDT', 'Aster'),
  cexGoldSilverBasisPair('6.27', 'ASTER:XAUUSDT', 'ASTER:XAGUSDT', 'Aster'),
  asterMoexPair('PLT-3.27', 'XPTUSDT', 'PLT · FORTS / Aster'),
  asterMoexPair('PLT-6.27', 'XPTUSDT', 'PLT · FORTS / Aster'),
  asterMoexPair('PLD-3.27', 'XPDUSDT', 'PLD · FORTS / Aster'),
  asterMoexPair('PLD-6.27', 'XPDUSDT', 'PLD · FORTS / Aster'),
  asterMoexPair('BR-1.27', 'BZUSDT', 'BR · FORTS / Aster'),
  asterMoexPair('BR-2.27', 'BZUSDT', 'BR · FORTS / Aster'),
  asterMoexPair('NG-12.26', 'NATGASUSDT', 'NG · FORTS / Aster'),
  asterMoexPair('NG-1.27', 'NATGASUSDT', 'NG · FORTS / Aster'),
  ...CRYPTO_MOEX_CEX_PAIRS.aster,
  ...US_STOCK_MOEX_CEX_PAIRS.aster,
]

/**
 * MOEX ↔ Bybit linear (BN + ED/EURUSDUSDT).
 */
export const ARB_BYBIT_PAIRS: ArbPair[] = [
  bybitMoexPair('GOLD-3.27', 'XAUUSDT', 'GOLD · FORTS / Bybit'),
  bybitMoexPair('GOLD-6.27', 'XAUUSDT', 'GOLD · FORTS / Bybit'),
  bybitMoexPair('SILV-3.27', 'XAGUSDT', 'SILV · FORTS / Bybit'),
  bybitMoexPair('SILV-6.27', 'XAGUSDT', 'SILV · FORTS / Bybit'),
  cexGoldSilverBasisPair('3.27', 'BYBIT:XAUUSDT', 'BYBIT:XAGUSDT', 'Bybit'),
  cexGoldSilverBasisPair('6.27', 'BYBIT:XAUUSDT', 'BYBIT:XAGUSDT', 'Bybit'),
  bybitMoexPair('PLT-3.27', 'XPTUSDT', 'PLT · FORTS / Bybit'),
  bybitMoexPair('PLT-6.27', 'XPTUSDT', 'PLT · FORTS / Bybit'),
  bybitMoexPair('PLD-3.27', 'XPDUSDT', 'PLD · FORTS / Bybit'),
  bybitMoexPair('PLD-6.27', 'XPDUSDT', 'PLD · FORTS / Bybit'),
  bybitMoexPair('ED-3.27', 'EURUSDUSDT', 'ED · FORTS / Bybit'),
  bybitMoexPair('ED-6.27', 'EURUSDUSDT', 'ED · FORTS / Bybit'),
  bybitMoexPair('BR-1.27', 'BZUSDT', 'BR · FORTS / Bybit'),
  bybitMoexPair('BR-2.27', 'BZUSDT', 'BR · FORTS / Bybit'),
  bybitMoexPair('NG-12.26', 'NATGASUSDT', 'NG · FORTS / Bybit'),
  bybitMoexPair('NG-1.27', 'NATGASUSDT', 'NG · FORTS / Bybit'),
  ...CRYPTO_MOEX_CEX_PAIRS.bybit,
  ...US_STOCK_MOEX_CEX_PAIRS.bybit,
]

/**
 * MOEX ↔ Gate USDT-M (underscore-символы).
 */
export const ARB_GATE_PAIRS: ArbPair[] = [
  gateMoexPair('GOLD-3.27', 'XAU_USDT', 'GOLD · FORTS / Gate'),
  gateMoexPair('GOLD-6.27', 'XAU_USDT', 'GOLD · FORTS / Gate'),
  gateMoexPair('SILV-3.27', 'XAG_USDT', 'SILV · FORTS / Gate'),
  gateMoexPair('SILV-6.27', 'XAG_USDT', 'SILV · FORTS / Gate'),
  cexGoldSilverBasisPair('3.27', 'GATEIO:XAU_USDT', 'GATEIO:XAG_USDT', 'Gate'),
  cexGoldSilverBasisPair('6.27', 'GATEIO:XAU_USDT', 'GATEIO:XAG_USDT', 'Gate'),
  gateMoexPair('PLT-3.27', 'XPT_USDT', 'PLT · FORTS / Gate'),
  gateMoexPair('PLT-6.27', 'XPT_USDT', 'PLT · FORTS / Gate'),
  gateMoexPair('PLD-3.27', 'XPD_USDT', 'PLD · FORTS / Gate'),
  gateMoexPair('PLD-6.27', 'XPD_USDT', 'PLD · FORTS / Gate'),
  gateMoexPair('BR-1.27', 'BZ_USDT', 'BR · FORTS / Gate'),
  gateMoexPair('BR-2.27', 'BZ_USDT', 'BR · FORTS / Gate'),
  gateMoexPair('NG-12.26', 'NATGAS_USDT', 'NG · FORTS / Gate'),
  gateMoexPair('NG-1.27', 'NATGAS_USDT', 'NG · FORTS / Gate'),
  ...CRYPTO_MOEX_CEX_PAIRS.gate,
  ...US_STOCK_MOEX_CEX_PAIRS.gate,
]

/**
 * MOEX ↔ FXPRO (только Tauri / локальный cTrader hub).
 * Металлы / ED/EURUSD / CNH-тройки: лотности из arbitrage-calculator FxproCalculator.
 */
export const ARB_FXPRO_PAIRS: ArbPair[] = buildForexBrokerPairs('FXPRO', 'FXPRO')

/** MOEX ↔ AlfaForex (MetaTrader, если аккаунт в настройках). */
export const ARB_ALFAFX_PAIRS: ArbPair[] = buildForexBrokerPairs('ALFAFX', 'AlfaForex')

/** MOEX ↔ BCS Forex (MetaTrader, если аккаунт в настройках). */
export const ARB_BCSFX_PAIRS: ArbPair[] = buildForexBrokerPairs('BCSFX', 'BCS')

/** MOEX ↔ Vantage Web (Tauri hub, после login). */
export const ARB_VANTAGE_PAIRS: ArbPair[] = buildForexBrokerPairs('VANTAGE', 'Vantage')

/** MOEX ↔ Gerchik MT5 (Tauri hub, после login). */
export const ARB_GERCHIK_PAIRS: ArbPair[] = buildForexBrokerPairs('GERCHIK', 'Gerchik')

/** MOEX ↔ BybitFX CFD (Tauri hub, без логина). */
export const ARB_BYBITFX_PAIRS: ArbPair[] = buildForexBrokerPairs('BYBITFX', 'BybitFX')

/**
 * Forex-список: базовые FORTS + FXPRO (если передан includeFxpro).
 * @deprecated для UI — {@link getArbPairsBySelection}
 */
export function resolveForexPairs(includeFxpro: boolean): ArbPair[] {
  if (!includeFxpro) {
    return ARB_FOREX_PAIRS
  }
  return [...ARB_FOREX_PAIRS, ...ARB_FXPRO_PAIRS]
}

/** Источник котировок / второй ноги (биржа или брокер). */
export type ArbSourceId =
  | 'moex'
  | 'bn'
  | 'hl'
  | 'aster'
  | 'bybit'
  | 'gate'
  | 'fxpro'
  | 'alfafx'
  | 'bcsfx'
  | 'vantage'
  | 'gerchik'
  | 'bybitfx'

/**
 * Категория спреда.
 * Бывший `forex` разделён на валюту / металлы / сырьё.
 */
export type ArbCategoryId =
  | 'currency'
  | 'metals'
  | 'commodities'
  | 'moexStocks'
  | 'usStocks'
  | 'crypto'

/**
 * @deprecated плашки заменены на {@link ArbSourceId} + {@link ArbCategoryId}.
 * Оставлен для совместимости deep-link / старых импортов.
 */
export type ArbFilterId = ArbSourceId | 'stocks'

/** Какие forex-брокеры доступны (аккаунт подключён). */
export interface ArbForexAvailability {
  /** cTrader / FXPRO (Tauri). */
  fxpro: boolean
  /** AlfaForex MT5. */
  alfafx: boolean
  /** BCS Forex MT5. */
  bcsfx: boolean
  /** Vantage Web (Tauri, после login). */
  vantage: boolean
  /** Gerchik MT5 Web (Tauri, после login). */
  gerchik: boolean
  /** BybitFX CFD (только Tauri, публичные market-data). */
  bybitfx: boolean
}

/** Источники по умолчанию. */
export const DEFAULT_ARB_SOURCES: readonly ArbSourceId[] = ['moex']

/** Категории по умолчанию — валюта, металлы и сырьё. */
export const DEFAULT_ARB_CATEGORIES: readonly ArbCategoryId[] = [
  'currency',
  'metals',
  'commodities',
]

/**
 * Тип спреда (подкатегория).
 * Календарный: ROOT-3.27/ROOT-6.27; квартальный: ROOT-3.27/RUBF;
 * направленный: SI/CNY и прочие кроссы; тройник: ≥3 ног MOEX;
 * хедж: MOEX ↔ forex-брокер (FXPRO / Alfa / BCS / Vantage / Gerchik), только Tauri.
 */
export type ArbSpreadTypeId =
  | 'calendar'
  | 'quarterly'
  | 'directional'
  | 'triple'
  | 'hedge'

/** Источники forex-брокеров. */
const ARB_FOREX_BROKER_SOURCES = new Set<ArbSourceId>([
  'fxpro',
  'alfafx',
  'bcsfx',
  'vantage',
  'gerchik',
  'bybitfx',
])

/** Источники CEX / крипты (хедж вместе с forex). */
const ARB_CEX_HEDGE_SOURCES = new Set<ArbSourceId>([
  'hl',
  'bn',
  'aster',
  'bybit',
  'gate',
])

/**
 * Префиксы ног вне MOEX: forex-брокер или CEX/крипта → тип спреда `hedge`.
 */
const ARB_HEDGE_LEG_PREFIXES = [
  'FXPRO:',
  'ALFAFX:',
  'BCSFX:',
  'VANTAGE:',
  'GERCHIK:',
  'BYBITFX:',
  'HYPERLIQUID:',
  'BINANCE:',
  'BYBIT:',
  'ASTER:',
  'GATEIO:',
] as const

/** Типы спреда по умолчанию — все открыты. */
export const DEFAULT_ARB_SPREAD_TYPES: readonly ArbSpreadTypeId[] = [
  'calendar',
  'quarterly',
  'directional',
  'triple',
  'hedge',
]

/** @deprecated используйте {@link DEFAULT_ARB_SOURCES}. */
export const DEFAULT_ARB_FILTERS: readonly ArbFilterId[] = ['moex']

/** @deprecated MOEX больше не always-on — см. настройки списка. */
export const ARB_ALWAYS_ON_FILTERS: readonly ArbFilterId[] = []

/** Пары по id списка. */
export const ARB_PAIRS_BY_LIST: Record<ArbListId, ArbPair[]> = {
  forex: ARB_FOREX_PAIRS,
  stocks: ARB_STOCK_PAIRS,
  hl: ARB_HL_PAIRS,
  bn: ARB_BN_PAIRS,
  aster: ARB_ASTER_PAIRS,
  bybit: ARB_BYBIT_PAIRS,
  gate: ARB_GATE_PAIRS,
}

/** Все пары (котировки / резолв ticker из query). FXPRO — через getArbPairs. */
export const ARB_PAIRS: ArbPair[] = [
  ...ARB_FOREX_PAIRS,
  ...ARB_STOCK_PAIRS,
  ...ARB_HL_PAIRS,
  ...ARB_BN_PAIRS,
  ...ARB_ASTER_PAIRS,
  ...ARB_BYBIT_PAIRS,
  ...ARB_GATE_PAIRS,
]

/** Все пары с опциональными forex-брокерами. */
export function getArbPairs(availability: boolean | ArbForexAvailability): ArbPair[] {
  const avail =
    typeof availability === 'boolean'
      ? {
          fxpro: availability,
          alfafx: false,
          bcsfx: false,
          vantage: false,
          gerchik: false,
          bybitfx: false,
        }
      : availability
  const out = [...ARB_PAIRS]
  if (avail.fxpro) {
    out.push(...ARB_FXPRO_PAIRS)
  }
  if (avail.alfafx) {
    out.push(...ARB_ALFAFX_PAIRS)
  }
  if (avail.bcsfx) {
    out.push(...ARB_BCSFX_PAIRS)
  }
  if (avail.vantage) {
    out.push(...ARB_VANTAGE_PAIRS)
  }
  if (avail.gerchik) {
    out.push(...ARB_GERCHIK_PAIRS)
  }
  if (avail.bybitfx) {
    out.push(...ARB_BYBITFX_PAIRS)
  }
  return out
}

/** Пары списка с опциональным FXPRO. */
export function getArbPairsByList(listId: ArbListId, includeFxpro: boolean): ArbPair[] {
  if (listId === 'forex') {
    return resolveForexPairs(includeFxpro)
  }
  return ARB_PAIRS_BY_LIST[listId]
}

/** Id пар crypto *USDF ↔ CEX. */
const CRYPTO_CEX_PAIR_IDS = new Set(
  [
    ...CRYPTO_MOEX_CEX_PAIRS.hl,
    ...CRYPTO_MOEX_CEX_PAIRS.bn,
    ...CRYPTO_MOEX_CEX_PAIRS.aster,
    ...CRYPTO_MOEX_CEX_PAIRS.bybit,
    ...CRYPTO_MOEX_CEX_PAIRS.gate,
  ].map((pair) => pair.id),
)

/** Id пар US-stock *F ↔ CEX. */
const US_STOCK_CEX_PAIR_IDS = new Set(
  [
    ...US_STOCK_MOEX_CEX_PAIRS.hl,
    ...US_STOCK_MOEX_CEX_PAIRS.bn,
    ...US_STOCK_MOEX_CEX_PAIRS.aster,
    ...US_STOCK_MOEX_CEX_PAIRS.bybit,
    ...US_STOCK_MOEX_CEX_PAIRS.gate,
  ].map((pair) => pair.id),
)

/** Календарь MOEX crypto-вечник / датированный (`BTCUSDF/BTC-12.26`). */
function isMoexCryptoCalendarPair(pair: ArbPair): boolean {
  return /^(BTCUSDF|ETHUSDF|SOLUSDF|XRPUSDF|TRXUSDF)\//i.test(pair.ticker)
}

/** Корни металлов (FORTS / forex / CEX). */
const ARB_METAL_ROOTS = new Set([
  'GOLD',
  'SILV',
  'SILVER',
  'PLT',
  'PLD',
  'GL',
  'SL',
  'GLDRUBF',
  'GLDRUB_TOM',
  'SLVRUBF',
  'SLVRUB_TOM',
  'XAU',
  'XAG',
  'XPT',
  'XPD',
  'PAXG',
  'XAUUSD',
  'XAGUSD',
  'XPTUSD',
  'XPDUSD',
])

/** Корни сырья (нефть / газ). */
const ARB_COMMODITY_ROOTS = new Set([
  'BR',
  'NG',
  'BRENT',
  'BRENTOIL',
  'NATGAS',
  'NGAS',
  'CRUDE',
  'WTI',
])

/**
 * Bare-код ноги без биржи/USDT: `HYPERLIQUID:xyz:GOLD` → `GOLD`.
 */
function arbBareInstrumentCode(code: string): string {
  let raw = code.trim().toUpperCase()
  while (raw.includes(':')) {
    raw = raw.slice(raw.lastIndexOf(':') + 1)
  }
  return raw.replace(/_USDT$/i, '').replace(/USDT$/i, '')
}

/**
 * Корень инструмента из кода ноги: `GOLD-3.27` → `GOLD`, `xyz:GOLD` → `GOLD`.
 */
function arbInstrumentRoot(code: string): string {
  const raw = arbBareInstrumentCode(code)
  const dated = raw.match(/^([A-Z0-9]+?)-\d{1,2}(?:\.\d{2})?$/)
  if (dated?.[1]) {
    return dated[1]
  }
  return raw
}

/**
 * Датированный фьючерс: `GOLD-3.27` / `BR-1.27`.
 */
function parseArbDatedFutures(code: string): { root: string; expiry: string } | null {
  const bare = arbBareInstrumentCode(code)
  const match = bare.match(/^([A-Z0-9]+)-(\d{1,2}(?:\.\d{2})?)$/)
  if (!match?.[1] || !match[2]) {
    return null
  }
  return { root: match[1], expiry: match[2] }
}

/**
 * Вечник / спот MOEX для квартального спреда (*RUBF, *USDF, TOM, IMOEXF, GLDRUBF…).
 */
function isArbPerpetualOrSpotCode(code: string): boolean {
  const bare = arbBareInstrumentCode(code)
  if (parseArbDatedFutures(bare)) {
    return false
  }
  if (/(?:RUBF|USDF|_TOM)$/i.test(bare)) {
    return true
  }
  return bare === 'IMOEXF' || bare === 'GLDRUBF' || bare === 'SLVRUBF' || bare === 'CNYRUB_TOM'
}

/** Категория пары. */
export function resolveArbCategoryId(pair: ArbPair): ArbCategoryId {
  if (ARB_STOCK_PAIRS.some((item) => item.id === pair.id)) {
    return 'moexStocks'
  }
  if (CRYPTO_CEX_PAIR_IDS.has(pair.id) || isMoexCryptoCalendarPair(pair)) {
    return 'crypto'
  }
  if (US_STOCK_CEX_PAIR_IDS.has(pair.id)) {
    return 'usStocks'
  }
  const roots = arbPairLegCodes(pair).map(arbInstrumentRoot)
  if (roots.some((root) => ARB_METAL_ROOTS.has(root))) {
    return 'metals'
  }
  if (roots.some((root) => ARB_COMMODITY_ROOTS.has(root))) {
    return 'commodities'
  }
  return 'currency'
}

/**
 * Совпадающие корни металла для квартального спреда (вечник / датированный).
 * `GLDRUBF/GL-6.27`, `SLVRUBF/SL-3.27` — квартальный; `GLDRUBF*31.1/GOLD-*` — направленный.
 */
function isArbMetalQuarterlyRoots(leftRoot: string, rightRoot: string): boolean {
  const roots = new Set([leftRoot, rightRoot])
  return (
    (roots.has('GL') && roots.has('GLDRUBF')) ||
    (roots.has('SL') && roots.has('SLVRUBF'))
  )
}

/**
 * Есть ли нога на forex-брокере или CEX/крипте.
 */
function hasArbHedgeVenueLeg(pair: ArbPair): boolean {
  return arbPairLegCodes(pair).some((code) => {
    const upper = code.trim().toUpperCase()
    return ARB_HEDGE_LEG_PREFIXES.some((prefix) => upper.startsWith(prefix))
  })
}

/**
 * Тип спреда пары.
 * Приоритет: хедж (forex / CEX / крипта) → тройник → календарь → квартальный → направленный.
 * Хедж: любая нога FXPRO/HL/BN/… — MOEX↔внешний venue.
 * Квартальный: SI/USDRUBF, GLDRUBF/GL; направленный: SI/CNY, GLDRUBF×31.1/GOLD.
 */
export function resolveArbSpreadTypeId(pair: ArbPair): ArbSpreadTypeId {
  const source = resolveArbSourceId(pair)
  if (
    ARB_FOREX_BROKER_SOURCES.has(source) ||
    ARB_CEX_HEDGE_SOURCES.has(source) ||
    hasArbHedgeVenueLeg(pair)
  ) {
    return 'hedge'
  }
  const codes = arbPairLegCodes(pair)
  if (codes.length >= 3) {
    return 'triple'
  }
  if (codes.length !== 2) {
    return 'directional'
  }
  const left = parseArbDatedFutures(codes[0]!)
  const right = parseArbDatedFutures(codes[1]!)
  if (left && right && left.root === right.root && left.expiry !== right.expiry) {
    return 'calendar'
  }
  const leftPerp = isArbPerpetualOrSpotCode(codes[0]!)
  const rightPerp = isArbPerpetualOrSpotCode(codes[1]!)
  if ((left && rightPerp) || (right && leftPerp)) {
    const leftRoot = arbInstrumentRoot(codes[0]!)
    const rightRoot = arbInstrumentRoot(codes[1]!)
    const isMetal =
      ARB_METAL_ROOTS.has(leftRoot) || ARB_METAL_ROOTS.has(rightRoot)
    if (isMetal) {
      return isArbMetalQuarterlyRoots(leftRoot, rightRoot) ? 'quarterly' : 'directional'
    }
    return 'quarterly'
  }
  return 'directional'
}

/** Источник пары (биржа / брокер / чистый MOEX). */
export function resolveArbSourceId(pair: ArbPair): ArbSourceId {
  if (ARB_BN_PAIRS.some((item) => item.id === pair.id)) {
    return 'bn'
  }
  if (ARB_ASTER_PAIRS.some((item) => item.id === pair.id)) {
    return 'aster'
  }
  if (ARB_BYBIT_PAIRS.some((item) => item.id === pair.id)) {
    return 'bybit'
  }
  if (ARB_GATE_PAIRS.some((item) => item.id === pair.id)) {
    return 'gate'
  }
  if (ARB_HL_PAIRS.some((item) => item.id === pair.id)) {
    return 'hl'
  }
  if (ARB_FXPRO_PAIRS.some((item) => item.id === pair.id)) {
    return 'fxpro'
  }
  if (ARB_ALFAFX_PAIRS.some((item) => item.id === pair.id)) {
    return 'alfafx'
  }
  if (ARB_BCSFX_PAIRS.some((item) => item.id === pair.id)) {
    return 'bcsfx'
  }
  if (ARB_VANTAGE_PAIRS.some((item) => item.id === pair.id)) {
    return 'vantage'
  }
  if (ARB_GERCHIK_PAIRS.some((item) => item.id === pair.id)) {
    return 'gerchik'
  }
  if (ARB_BYBITFX_PAIRS.some((item) => item.id === pair.id)) {
    return 'bybitfx'
  }
  return 'moex'
}

/**
 * Пары по включённым источникам, категориям и типам спреда.
 * Default: MOEX + валюта/металлы/сырьё + все типы спреда (без crypto и без акций).
 */
export function getArbPairsBySelection(
  sources: ReadonlySet<ArbSourceId> | readonly ArbSourceId[],
  categories: ReadonlySet<ArbCategoryId> | readonly ArbCategoryId[],
  availability: boolean | ArbForexAvailability,
  spreadTypes: ReadonlySet<ArbSpreadTypeId> | readonly ArbSpreadTypeId[] = DEFAULT_ARB_SPREAD_TYPES,
): ArbPair[] {
  const avail =
    typeof availability === 'boolean'
      ? {
          fxpro: availability,
          alfafx: false,
          bcsfx: false,
          vantage: false,
          gerchik: false,
          bybitfx: false,
        }
      : availability
  const enabledSources = sources instanceof Set ? sources : new Set(sources)
  const enabledCategories = categories instanceof Set ? categories : new Set(categories)
  const enabledSpreadTypes = spreadTypes instanceof Set ? spreadTypes : new Set(spreadTypes)
  if (
    enabledSources.size === 0 ||
    enabledCategories.size === 0 ||
    enabledSpreadTypes.size === 0
  ) {
    return []
  }

  const out: ArbPair[] = []
  const seen = new Set<string>()
  const add = (pairs: readonly ArbPair[]) => {
    for (const pair of pairs) {
      if (seen.has(pair.id)) {
        continue
      }
      if (!enabledCategories.has(resolveArbCategoryId(pair))) {
        continue
      }
      if (!enabledSpreadTypes.has(resolveArbSpreadTypeId(pair))) {
        continue
      }
      seen.add(pair.id)
      out.push(pair)
    }
  }

  if (enabledSources.has('moex')) {
    add(ARB_FOREX_PAIRS)
    add(ARB_STOCK_PAIRS)
  }
  if (enabledSources.has('bn')) {
    add(ARB_BN_PAIRS)
  }
  if (enabledSources.has('aster')) {
    add(ARB_ASTER_PAIRS)
  }
  if (enabledSources.has('bybit')) {
    add(ARB_BYBIT_PAIRS)
  }
  if (enabledSources.has('gate')) {
    add(ARB_GATE_PAIRS)
  }
  if (enabledSources.has('hl')) {
    add(ARB_HL_PAIRS)
  }
  if (enabledSources.has('fxpro') && avail.fxpro) {
    add(ARB_FXPRO_PAIRS)
  }
  if (enabledSources.has('alfafx') && avail.alfafx) {
    add(ARB_ALFAFX_PAIRS)
  }
  if (enabledSources.has('bcsfx') && avail.bcsfx) {
    add(ARB_BCSFX_PAIRS)
  }
  if (enabledSources.has('vantage') && avail.vantage) {
    add(ARB_VANTAGE_PAIRS)
  }
  if (enabledSources.has('gerchik') && avail.gerchik) {
    add(ARB_GERCHIK_PAIRS)
  }
  if (enabledSources.has('bybitfx') && avail.bybitfx) {
    add(ARB_BYBITFX_PAIRS)
  }
  return out
}

/**
 * @deprecated используйте {@link getArbPairsBySelection}.
 * Плашка `moex` → источник moex + все категории; `stocks` → moex + moexStocks;
 * CEX/брокер → соответствующий источник + все категории.
 */
export function getArbPairsByFilters(
  filters: ReadonlySet<ArbFilterId> | readonly ArbFilterId[],
  availability: boolean | ArbForexAvailability,
): ArbPair[] {
  const enabled = filters instanceof Set ? filters : new Set(filters)
  const sources = new Set<ArbSourceId>()
  const categories = new Set<ArbCategoryId>()
  for (const id of enabled) {
    if (id === 'stocks') {
      sources.add('moex')
      categories.add('moexStocks')
      continue
    }
    sources.add(id)
  }
  if (categories.size === 0) {
    categories.add('currency')
    categories.add('metals')
    categories.add('commodities')
    categories.add('moexStocks')
    categories.add('usStocks')
    categories.add('crypto')
  }
  return getArbPairsBySelection(sources, categories, availability)
}

/** Список по умолчанию. */
export const DEFAULT_ARB_LIST: ArbListId = 'forex'

/** Пара по умолчанию. */
export const DEFAULT_ARB_PAIR = ARB_FOREX_PAIRS[0]!

/** Список, в котором лежит пара. */
export function resolveArbListId(pair: ArbPair): ArbListId {
  if (ARB_BN_PAIRS.some((item) => item.id === pair.id)) {
    return 'bn'
  }
  if (ARB_ASTER_PAIRS.some((item) => item.id === pair.id)) {
    return 'aster'
  }
  if (ARB_BYBIT_PAIRS.some((item) => item.id === pair.id)) {
    return 'bybit'
  }
  if (ARB_GATE_PAIRS.some((item) => item.id === pair.id)) {
    return 'gate'
  }
  if (ARB_HL_PAIRS.some((item) => item.id === pair.id)) {
    return 'hl'
  }
  if (ARB_STOCK_PAIRS.some((item) => item.id === pair.id)) {
    return 'stocks'
  }
  return 'forex'
}

/**
 * @deprecated для deep-link используйте {@link resolveArbSourceId} + {@link resolveArbCategoryId}.
 * `moexStocks` → `'stocks'`, иначе источник.
 */
export function resolveArbFilterId(pair: ArbPair): ArbFilterId {
  if (resolveArbCategoryId(pair) === 'moexStocks') {
    return 'stocks'
  }
  return resolveArbSourceId(pair)
}

/**
 * Округление лота: целые фьючи → int; дробные forex (0.01) → до 4 знаков.
 */
export function roundLotQty(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) {
    return 0
  }
  if (Math.abs(value - Math.round(value)) < 1e-9) {
    return Math.round(value)
  }
  return Math.round(value * 10_000) / 10_000
}

/**
 * Лоты ног от базового объёма (лоты 1-й ноги).
 * Первая нога = baseLots; остальные пропорционально lotRatios.
 */
export function resolveLegLots(pair: ArbPair, baseLots: number): number[] {
  const ratios = pair.lotRatios
  if (ratios.length === 0) {
    return []
  }
  const baseRatio = ratios[0]!
  if (!(baseRatio > 0) || !(baseLots > 0)) {
    return ratios.map(() => 0)
  }
  return ratios.map((ratio, idx) => {
    if (idx === 0) {
      return roundLotQty(baseLots)
    }
    return roundLotQty((baseLots * ratio) / baseRatio)
  })
}

/** Коды ног тикера. */
export function arbPairLegCodes(pair: ArbPair): string[] {
  return parseCompositeTicker(pair.ticker)?.map((leg) => leg.code) ?? []
}

/**
 * Нормализует тикер кастомного спреда: trim частей вокруг `/`.
 */
export function normalizeCustomArbTicker(raw: string): string {
  return raw
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/')
}

/**
 * Собирает ArbPair из произвольного композитного тикера.
 * Лотности: известные тройники (металл / ED / UCNY / FXPRO CNH) и EUR/SI — как builtin;
 * иначе 1:1 по числу ног.
 */
export function tickerToCustomArbPair(raw: string): ArbPair | null {
  const ticker = normalizeCustomArbTicker(raw)
  if (!ticker) {
    return null
  }
  const legs = parseCompositeTicker(ticker)
  if (!legs || legs.length < 2) {
    return null
  }
  const codes = legs.map((leg) => leg.code)
  const description = 'Кастомный'

  if (isEdFxTriple(codes)) {
    return edFxTriplePair(ticker, description)
  }
  if (isUcnyFxTriple(codes)) {
    return ucnyFxTriplePair(ticker, description)
  }
  if (isFxproCnhTriple(codes)) {
    return fxproCnhTriplePair(ticker, description)
  }
  if (isEurSiFxPair(codes)) {
    return eurSiFxPair(ticker, description)
  }
  if (
    codes.length >= 3 &&
    resolveMetalTripleKind(codes) != null &&
    resolveMetalFuturesCode(codes) != null
  ) {
    return metalTriplePair(normalizeMetalTripleTicker(ticker), description)
  }

  return ratioPair(ticker, Array(legs.length).fill(1), 1, description)
}
