import { bareArbLegCode, isExternalArbLegCode } from '@/arbitrages/arb-leg-catalog'
import {
  calcUsdQuotedContractVolumeRub,
  fetchCbrUsdRubRate,
} from '@/api/cbr-usd-rate'
import {
  binanceSymbolFromChartTicker,
  fetchBinanceFuturesQuotes,
  isBinanceChartTicker,
} from '@/api/binance-futures'
import {
  asterSymbolFromChartTicker,
  fetchAsterFuturesQuotes,
  isAsterChartTicker,
} from '@/api/aster-futures'
import {
  bybitSymbolFromChartTicker,
  fetchBybitFuturesQuotes,
  isBybitChartTicker,
} from '@/api/bybit-futures'
import {
  fetchGateFuturesQuotes,
  gateSymbolFromChartTicker,
  isGateChartTicker,
} from '@/api/gate-futures'
import {
  fetchHyperliquidCoinQuotes,
  hyperliquidCoinFromChartTicker,
  isHyperliquidChartTicker,
} from '@/api/hyperliquid-info'
import {
  fetchCtraderQuotes,
  isFxproChartTicker,
  normalizeFxproTicker,
} from '@/api/ctrader-fxpro'
import {
  bybitfxBareSymbol,
  calcBybitfxUsdNotionalPerLot,
  fetchBybitfxQuotesMap,
  fetchBybitfxSymbolMetaMap,
  isBybitfxChartTicker,
  normalizeBybitfxTicker,
  type BybitFxSymbolRow,
} from '@/api/bybitfx.api'
import {
  fetchMetatraderQuotes,
  isMetatraderChartTicker,
  normalizeMetatraderTicker,
} from '@/api/metatrader.api'
import {
  fetchVantageQuotesMap,
  isVantageChartTicker,
  normalizeVantageTicker,
} from '@/api/vantage.api'

/** Last USD из last / mid bid-ask. */
function usdLastFromQuote(quote: {
  last?: number | null
  bid?: number | null
  ask?: number | null
} | null | undefined): number | undefined {
  if (!quote) {
    return undefined
  }
  const mid =
    quote.last ??
    (quote.bid != null && quote.ask != null
      ? (quote.bid + quote.ask) / 2
      : (quote.bid ?? quote.ask))
  return mid != null && mid > 0 ? mid : undefined
}

/**
 * Last (USD/USDT) по внешним ногам для объёма контракта в ₽.
 */
export async function fetchExternalLegLastUsdByCode(
  codes: readonly string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const external = codes.map((c) => c.trim()).filter((c) => c && isExternalArbLegCode(c))
  if (external.length === 0) {
    return out
  }

  const bybit: string[] = []
  const binance: string[] = []
  const aster: string[] = []
  const gate: string[] = []
  const hl: string[] = []
  const fxpro: string[] = []
  const bybitfx: string[] = []
  const metatrader: string[] = []
  const vantage: string[] = []

  for (const code of external) {
    if (isBybitfxChartTicker(code)) {
      bybitfx.push(normalizeBybitfxTicker(code))
    } else if (isBybitChartTicker(code)) {
      const sym = bybitSymbolFromChartTicker(code)
      if (sym) bybit.push(sym)
    } else if (isBinanceChartTicker(code)) {
      const sym = binanceSymbolFromChartTicker(code)
      if (sym) binance.push(sym)
    } else if (isAsterChartTicker(code)) {
      const sym = asterSymbolFromChartTicker(code)
      if (sym) aster.push(sym)
    } else if (isGateChartTicker(code)) {
      const sym = gateSymbolFromChartTicker(code)
      if (sym) gate.push(sym)
    } else if (isHyperliquidChartTicker(code)) {
      const coin = hyperliquidCoinFromChartTicker(code)
      if (coin) hl.push(coin)
    } else if (isFxproChartTicker(code)) {
      fxpro.push(normalizeFxproTicker(code))
    } else if (isMetatraderChartTicker(code)) {
      metatrader.push(normalizeMetatraderTicker(code))
    } else if (isVantageChartTicker(code)) {
      vantage.push(normalizeVantageTicker(code))
    }
  }

  await Promise.all([
    bybit.length
      ? fetchBybitFuturesQuotes(bybit).then((map) => {
          for (const code of external) {
            if (!isBybitChartTicker(code)) continue
            const sym = bybitSymbolFromChartTicker(code)
            const last = sym ? map.get(sym)?.last : undefined
            if (last != null && last > 0) out.set(code, last)
          }
        })
      : Promise.resolve(),
    binance.length
      ? fetchBinanceFuturesQuotes(binance).then((map) => {
          for (const code of external) {
            if (!isBinanceChartTicker(code)) continue
            const sym = binanceSymbolFromChartTicker(code)
            const last = sym ? map.get(sym)?.last : undefined
            if (last != null && last > 0) out.set(code, last)
          }
        })
      : Promise.resolve(),
    aster.length
      ? fetchAsterFuturesQuotes(aster).then((map) => {
          for (const code of external) {
            if (!isAsterChartTicker(code)) continue
            const sym = asterSymbolFromChartTicker(code)
            const last = sym ? map.get(sym)?.last : undefined
            if (last != null && last > 0) out.set(code, last)
          }
        })
      : Promise.resolve(),
    gate.length
      ? fetchGateFuturesQuotes(gate).then((map) => {
          for (const code of external) {
            if (!isGateChartTicker(code)) continue
            const sym = gateSymbolFromChartTicker(code)
            const last = sym ? map.get(sym)?.last : undefined
            if (last != null && last > 0) out.set(code, last)
          }
        })
      : Promise.resolve(),
    hl.length
      ? fetchHyperliquidCoinQuotes(hl).then((map) => {
          for (const code of external) {
            if (!isHyperliquidChartTicker(code)) continue
            const coin = hyperliquidCoinFromChartTicker(code)
            const last = coin ? map.get(coin)?.mid : undefined
            if (last != null && last > 0) out.set(code, last)
          }
        })
      : Promise.resolve(),
    fxpro.length
      ? fetchCtraderQuotes(fxpro).then((map) => {
          for (const code of external) {
            if (!isFxproChartTicker(code)) continue
            const key = normalizeFxproTicker(code)
            const bare = bareArbLegCode(key).toUpperCase()
            const quote =
              map.get(key) ??
              map.get(bare) ??
              [...map.entries()].find(([sym]) => sym.toUpperCase() === bare)?.[1]
            const mid = usdLastFromQuote(quote)
            if (mid != null) out.set(code, mid)
          }
        })
      : Promise.resolve(),
    bybitfx.length
      ? fetchBybitfxQuotesMap(bybitfx).then((map) => {
          for (const code of external) {
            if (!isBybitfxChartTicker(code)) continue
            const key = normalizeBybitfxTicker(code)
            const last = usdLastFromQuote(map.get(key))
            if (last != null) out.set(code, last)
          }
        })
      : Promise.resolve(),
    metatrader.length
      ? fetchMetatraderQuotes(metatrader).then((map) => {
          for (const code of external) {
            if (!isMetatraderChartTicker(code)) continue
            const key = normalizeMetatraderTicker(code)
            const last = usdLastFromQuote(map.get(key))
            if (last != null) out.set(code, last)
          }
        })
      : Promise.resolve(),
    vantage.length
      ? fetchVantageQuotesMap(vantage).then((map) => {
          for (const code of external) {
            if (!isVantageChartTicker(code)) continue
            const key = normalizeVantageTicker(code)
            const last = usdLastFromQuote(map.get(key))
            if (last != null) out.set(code, last)
          }
        })
      : Promise.resolve(),
  ])

  return out
}

/**
 * Объёмы ₽ для внешних ног: lastUsd × курс ЦБ.
 * BybitFX: нотионал 1 лота (contractSize) × курс ЦБ.
 */
export async function resolveExternalLegVolumesRub(
  codes: readonly string[],
): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {}
  const external = codes.filter((c) => isExternalArbLegCode(c))
  for (const code of codes) {
    out[code] = null
  }
  if (external.length === 0) {
    return out
  }
  const bybitfxCodes = external.filter((code) => isBybitfxChartTicker(code))
  const [usdRate, lasts, bybitfxMeta] = await Promise.all([
    fetchCbrUsdRubRate(),
    fetchExternalLegLastUsdByCode(external),
    bybitfxCodes.length > 0
      ? fetchBybitfxSymbolMetaMap(bybitfxCodes)
      : Promise.resolve(new Map<string, BybitFxSymbolRow>()),
  ])
  for (const code of external) {
    const last = lasts.get(code)
    if (isBybitfxChartTicker(code)) {
      const meta = bybitfxMeta.get(bybitfxBareSymbol(code).toUpperCase())
      const usd = calcBybitfxUsdNotionalPerLot(last, meta)
      out[code] = usd != null ? calcUsdQuotedContractVolumeRub(usd, usdRate) : null
      continue
    }
    out[code] = last != null ? calcUsdQuotedContractVolumeRub(last, usdRate) : null
  }
  return out
}

/**
 * ГО 1 лота BybitFX в ₽: объём / плечо символа.
 */
export async function resolveBybitfxLegMarginsRub(
  codes: readonly string[],
  volumeByCode: Readonly<Record<string, number | null>>,
): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {}
  const fxCodes = codes.filter((code) => isBybitfxChartTicker(code))
  for (const code of fxCodes) {
    out[code] = null
  }
  if (fxCodes.length === 0) {
    return out
  }
  const metaByBare = await fetchBybitfxSymbolMetaMap(fxCodes)
  for (const code of fxCodes) {
    const volume = volumeByCode[code]
    const leverage = metaByBare.get(bybitfxBareSymbol(code).toUpperCase())?.leverage
    out[code] = calcExternalLegMarginRub(volume, leverage ?? null)
  }
  return out
}

/**
 * ГО 1 лота CEX в ₽: (объём₽ × multiplier) / maxLeverage.
 * Объём уже lastUsd × курс ЦБ.
 */
export function calcExternalLegMarginRub(
  volumeRub: number | null | undefined,
  maxLeverage: number | null | undefined,
  contractMultiplier = 1,
): number | null {
  if (volumeRub == null || !(volumeRub > 0) || !Number.isFinite(volumeRub)) {
    return null
  }
  if (maxLeverage == null || !(maxLeverage > 0) || !Number.isFinite(maxLeverage)) {
    return null
  }
  const mult =
    contractMultiplier > 0 && Number.isFinite(contractMultiplier) ? contractMultiplier : 1
  return (volumeRub * mult) / maxLeverage
}
