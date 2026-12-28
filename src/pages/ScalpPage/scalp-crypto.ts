import { isAsterChartTicker, asterSymbolFromChartTicker } from '@/api/aster-futures'
import { isBinanceChartTicker, binanceSymbolFromChartTicker } from '@/api/binance-futures'
import { isBybitChartTicker, bybitSymbolFromChartTicker } from '@/api/bybit-futures'
import { edgexSymbolFromChartTicker, isEdgexChartTicker } from '@/api/edgex-futures'
import { gateSymbolFromChartTicker, isGateChartTicker } from '@/api/gate-futures'
import { hyperliquidCoinFromChartTicker, isHyperliquidChartTicker } from '@/api/hyperliquid-info'

/** Площадки крипты, которые уже есть в скринере. */
export type ScalpCryptoVenue = 'binance' | 'bybit' | 'gate' | 'aster' | 'edgex' | 'hyperliquid'

/** Разобранный крипто-тикер скальпа. */
export interface ScalpCryptoTicker {
  /** Площадка */
  venue: ScalpCryptoVenue
  /** Символ рынка на площадке */
  quoteSymbol: string
  /** Chart-тикер `BINANCE:BTCUSDT` */
  chartSymbol: string
}

const VENUE_HEADER: Record<ScalpCryptoVenue, string> = {
  binance: 'Binance',
  bybit: 'Bybit',
  gate: 'Gate',
  aster: 'Aster',
  edgex: 'EdgeX',
  hyperliquid: 'Hyperliquid',
}

/**
 * Крипто-рынок каталога скальпа.
 */
export function isScalpCryptoMarket(market: string): market is ScalpCryptoVenue {
  return (
    market === 'binance' ||
    market === 'bybit' ||
    market === 'gate' ||
    market === 'aster' ||
    market === 'edgex' ||
    market === 'hyperliquid'
  )
}

/**
 * Разбирает chart-тикер крипты из скринера.
 */
export function parseScalpCryptoTicker(symbol: string): ScalpCryptoTicker | null {
  const raw = String(symbol ?? '').trim()
  if (!raw) return null
  if (isBinanceChartTicker(raw)) {
    const quoteSymbol = binanceSymbolFromChartTicker(raw)
    return quoteSymbol ? { venue: 'binance', quoteSymbol, chartSymbol: `BINANCE:${quoteSymbol}` } : null
  }
  if (isBybitChartTicker(raw)) {
    const quoteSymbol = bybitSymbolFromChartTicker(raw)
    return quoteSymbol ? { venue: 'bybit', quoteSymbol, chartSymbol: `BYBIT:${quoteSymbol}` } : null
  }
  if (isGateChartTicker(raw)) {
    const quoteSymbol = gateSymbolFromChartTicker(raw)
    return quoteSymbol ? { venue: 'gate', quoteSymbol, chartSymbol: `GATEIO:${quoteSymbol}` } : null
  }
  if (isAsterChartTicker(raw)) {
    const quoteSymbol = asterSymbolFromChartTicker(raw)
    return quoteSymbol ? { venue: 'aster', quoteSymbol, chartSymbol: `ASTER:${quoteSymbol}` } : null
  }
  if (isEdgexChartTicker(raw)) {
    const quoteSymbol = edgexSymbolFromChartTicker(raw)
    return quoteSymbol ? { venue: 'edgex', quoteSymbol, chartSymbol: `EDGEX:${quoteSymbol}` } : null
  }
  if (isHyperliquidChartTicker(raw)) {
    const quoteSymbol = hyperliquidCoinFromChartTicker(raw)
    return quoteSymbol ? { venue: 'hyperliquid', quoteSymbol, chartSymbol: `HYPERLIQUID:${quoteSymbol}` } : null
  }
  return null
}

/**
 * Крипто-тикер скальпа.
 */
export function isScalpCryptoTicker(symbol: string): boolean {
  return parseScalpCryptoTicker(symbol) != null
}

/**
 * Подпись площадки в шапке стакана.
 */
export function scalpCryptoVenueHeaderLabel(symbol: string): string | null {
  const parsed = parseScalpCryptoTicker(symbol)
  return parsed ? VENUE_HEADER[parsed.venue] : null
}

/**
 * Нормализует тикер для избранного / последних: MOEX в верхний регистр, HIP-3 HL без порчи dex.
 */
export function normalizeScalpStoredSymbol(raw: string): string {
  const symbol = raw.trim()
  if (!symbol) return ''
  const crypto = parseScalpCryptoTicker(symbol)
  if (crypto) return crypto.chartSymbol
  return symbol.toUpperCase()
}

/**
 * Ключ сравнения тикеров (избранное / последние).
 */
export function scalpSymbolMatchKey(symbol: string): string {
  const normalized = normalizeScalpStoredSymbol(symbol)
  return normalized.toUpperCase()
}
