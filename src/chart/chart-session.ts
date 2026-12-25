import dayjs from 'dayjs'
import timezone from 'dayjs/plugin/timezone'
import utc from 'dayjs/plugin/utc'

dayjs.extend(utc)
dayjs.extend(timezone)

/** Часовой пояс сессий на графике */
export const CHART_SESSION_TZ = 'Europe/Moscow' as const

/**
 * Сессия MOEX FORTS (Europe/Moscow): пн–пт 07:00–23:50, сб–вс 10:00–19:00.
 * Формат TradingView: будни по умолчанию, затем `|` и сессия для дней 1 и 7 (вс, сб).
 */
export const TRADINGVIEW_MOEX_SESSION_MSK = '0700-2350|1000-1900:17'

/**
 * Сессия MOEX + Hyperliquid: пн–пт как FORTS, сб–вс 09:30–19:00.
 */
export const TRADINGVIEW_MOEX_HYPERLIQUID_SESSION_MSK = '0700-2350|0930-1900:17'

/**
 * Сессия Forex (Europe/Moscow): почти 24×5, выходные закрыты.
 */
export const TRADINGVIEW_FOREX_SESSION_MSK = '0100-0000,0000-0100:23456'

/** Крипто/CEX-префиксы графика — сессия 24×7. */
const CRYPTO_CHART_PREFIX = /^(HYPERLIQUID|ASTER|EDGEX|BINANCE|BYBIT|GATEIO|GATE):/i

/** Форекс-префиксы графика — без выходных. */
const FOREX_CHART_PREFIX =
  /^(FXPRO|VANTAGE|BYBITFX|ALFAFX|BCSFX|GERCHIK|FOREX|CIFRA|TWELVEDATA|GATE_TRADFI|BYBIT_TRADFI):/i

/** Bare-символы FXPRO в тикерах арбитража. */
const FXPRO_BARE_SYMBOLS: ReadonlySet<string> = new Set([
  'XAUUSD',
  'XAGUSD',
  'XPTUSD',
  'XPDUSD',
  'USDCNH',
  'EURCNH',
  'EURUSD',
])

/** Сессия и часовой пояс для TradingView `LibrarySymbolInfo`. */
export interface ChartSessionInfo {
  /** Строка сессии TradingView */
  session: string
  /** Часовой пояс биржи для сессии */
  timezone: typeof CHART_SESSION_TZ
}

/**
 * Нога графика с крипто/CEX-префиксом.
 */
export function isChartCryptoSessionPart(part: string): boolean {
  return CRYPTO_CHART_PREFIX.test(part.trim())
}

/**
 * Нога графика с расписанием Forex.
 */
export function isChartForexSessionPart(part: string): boolean {
  const p = part.trim()
  if (!p || isChartCryptoSessionPart(p)) {
    return false
  }
  if (p.includes('_xp')) {
    return true
  }
  if (FOREX_CHART_PREFIX.test(p)) {
    return true
  }
  const colon = p.indexOf(':')
  const bare = (colon > 0 ? p.slice(colon + 1) : p).trim().toUpperCase()
  return FXPRO_BARE_SYMBOLS.has(bare)
}

/**
 * Нога графика с расписанием MOEX / SPB (Alor).
 */
export function isChartMoexSessionPart(part: string): boolean {
  const p = part.trim()
  if (!p || isChartCryptoSessionPart(p) || isChartForexSessionPart(p)) {
    return false
  }
  if (/^(MOEX|ITS|SPBX|SPB):/i.test(p)) {
    return true
  }
  if (/^ISS:/i.test(p) || /^(FORTS|MXSE|MXCX|OPTIONS)\./i.test(p)) {
    return true
  }
  return true
}

/**
 * Ноги тикера: композит `A/B` или одиночный символ. Factor `*31.1` снимается.
 */
export function chartSessionPartsFromTicker(symbol: string): string[] {
  const trimmed = symbol.trim()
  if (!trimmed) {
    return []
  }
  const rawParts = trimmed.includes('/') ? trimmed.split('/') : [trimmed]
  return rawParts
    .map((part) => {
      const stripped = part.trim()
      const star = stripped.indexOf('*')
      return star > 0 ? stripped.slice(0, star).trim() : stripped
    })
    .filter(Boolean)
}

/**
 * Составной тикер MOEX + Hyperliquid (выходная сессия 09:30–19:00).
 */
export function shouldUseMoexHyperliquidChartSession(parts: readonly string[]): boolean {
  return parts.some(isChartMoexSessionPart) && parts.some(isChartHyperliquidSessionPart)
}

/**
 * Сессия графика по ногам тикера.
 * По умолчанию 24×7. Любая MOEX-нога → текущая сессия MOEX. Форекс без MOEX → без выходных.
 * MOEX + Hyperliquid: выходные 09:30–19:00.
 */
export function resolveChartSession(parts: readonly string[]): ChartSessionInfo {
  if (shouldUseMoexHyperliquidChartSession(parts)) {
    return { session: TRADINGVIEW_MOEX_HYPERLIQUID_SESSION_MSK, timezone: CHART_SESSION_TZ }
  }
  if (parts.some(isChartMoexSessionPart)) {
    return { session: TRADINGVIEW_MOEX_SESSION_MSK, timezone: CHART_SESSION_TZ }
  }
  if (parts.some(isChartForexSessionPart)) {
    return { session: TRADINGVIEW_FOREX_SESSION_MSK, timezone: CHART_SESSION_TZ }
  }
  return { session: '24x7', timezone: CHART_SESSION_TZ }
}

/**
 * Сессия по полному тикеру графика (`HYPERLIQUID:BTC/ASTER:BTCUSDT`, `SI-12.26`, …).
 */
export function resolveChartSessionForTicker(symbol: string): ChartSessionInfo {
  return resolveChartSession(chartSessionPartsFromTicker(symbol))
}

/**
 * Нога Hyperliquid в составном тикере.
 */
export function isChartHyperliquidSessionPart(part: string): boolean {
  return /^HYPERLIQUID:/i.test(part.trim())
}

/**
 * Время свечи (unix sec) попадает в TradingView MOEX FORTS session `0700-2350|1000-1900:17`.
 */
export function isTradingViewMoexSessionBarTime(timeSec: number): boolean {
  if (!Number.isFinite(timeSec)) {
    return false
  }
  const d = dayjs.unix(timeSec).tz(CHART_SESSION_TZ)
  const weekday = d.day()
  const hm = d.hour() * 100 + d.minute()
  if (weekday === 0 || weekday === 6) {
    return hm >= 1000 && hm < 1900
  }
  return hm >= 700 && hm < 2350
}

/**
 * Сессия MOEX + Hyperliquid: пн–пт 07:00–23:50, сб–вс 09:30–19:00 МСК.
 */
export function isTradingViewMoexHyperliquidSessionBarTime(timeSec: number): boolean {
  if (!Number.isFinite(timeSec)) {
    return false
  }
  const d = dayjs.unix(timeSec).tz(CHART_SESSION_TZ)
  const weekday = d.day()
  const hm = d.hour() * 100 + d.minute()
  if (weekday === 0 || weekday === 6) {
    return hm >= 930 && hm < 1900
  }
  return hm >= 700 && hm < 2350
}
