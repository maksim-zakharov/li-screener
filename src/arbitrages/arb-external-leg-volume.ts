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

  for (const code of external) {
    if (isBybitChartTicker(code)) {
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
            const mid =
              quote?.last ??
              (quote?.bid != null && quote?.ask != null
                ? (quote.bid + quote.ask) / 2
                : (quote?.bid ?? quote?.ask))
            if (mid != null && mid > 0) out.set(code, mid)
          }
        })
      : Promise.resolve(),
  ])

  return out
}

/**
 * Объёмы ₽ для внешних ног: lastUsd × курс ЦБ.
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
  const [usdRate, lasts] = await Promise.all([
    fetchCbrUsdRubRate(),
    fetchExternalLegLastUsdByCode(external),
  ])
  for (const code of external) {
    const last = lasts.get(code)
    out[code] = last != null ? calcUsdQuotedContractVolumeRub(last, usdRate) : null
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
