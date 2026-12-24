import type { Bar } from '@/assets/charting_library'
import { fetchAlorCandles } from '@/api/alor-candles'
import { getAlorRefreshToken } from '@/api/alor-client'
import {
  asterSymbolFromChartTicker,
  fetchAsterCandles,
  isAsterChartTicker,
  mapTfToAsterInterval,
} from '@/api/aster-futures'
import {
  binanceSymbolFromChartTicker,
  fetchBinanceCandles,
  isBinanceChartTicker,
  mapTfToBinanceInterval,
} from '@/api/binance-futures'
import {
  bybitSymbolFromChartTicker,
  fetchBybitCandles,
  isBybitChartTicker,
  mapTfToBybitInterval,
} from '@/api/bybit-futures'
import { fetchCtraderCandles, isFxproChartTicker } from '@/api/ctrader-fxpro'
import {
  fetchGateCandles,
  gateSymbolFromChartTicker,
  isGateChartTicker,
  mapTfToGateInterval,
} from '@/api/gate-futures'
import {
  fetchHyperliquidCandles,
  hyperliquidCoinFromChartTicker,
  isHyperliquidChartTicker,
  mapTfToHyperliquidInterval,
} from '@/api/hyperliquid-info'
import {
  fetchMetatraderCandles,
  isMetatraderChartTicker,
} from '@/api/metatrader.api'
import { fetchVantageCandles, isVantageChartTicker } from '@/api/vantage.api'
import { fetchBybitfxCandles, isBybitfxChartTicker } from '@/api/bybitfx.api'
import {
  ARB_BB_PERIOD,
  ARB_BB_STD_DEV,
  computeLatestBollingerBand,
  type BollingerBand,
} from '@/arbitrages/bollinger'
import { resolveDatedTripleParityFair } from '@/arbitrages/arb-fair-potential'
import { arbPairLegCodes, type ArbPair } from '@/arbitrages/arb-pairs'
import {
  mergeCompositeHistory,
  parseCompositeTicker,
} from '@/chart/alor-spread'

/** Нога истории не через Alor (HL / CEX / FXPRO / MT5 / Vantage / BybitFX). */
function isNonAlorLeg(code: string): boolean {
  return (
    isHyperliquidChartTicker(code) ||
    isBinanceChartTicker(code) ||
    isAsterChartTicker(code) ||
    isBybitChartTicker(code) ||
    isGateChartTicker(code) ||
    isFxproChartTicker(code) ||
    isMetatraderChartTicker(code) ||
    isVantageChartTicker(code) ||
    isBybitfxChartTicker(code)
  )
}

function mapCandlesToBars(
  candles: Array<{
    time: number
    open: number
    high: number
    low: number
    close: number
    volume: number
  }>,
): Bar[] {
  return candles.map((bar) => ({
    time: bar.time * 1000,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
  }))
}

/** ТФ Alor для BB в списке арбитражей. */
export const ARB_BB_TF = '900'
/** Секунд в баре 15m. */
export const ARB_BB_TF_SEC = 900
/** Интервал обновления истории BB. */
export const ARB_BB_HISTORY_REFRESH_MS = 15 * 60 * 1000
/** Календарный lookback под ≥200 баров 15m FORTS. */
const ARB_BB_LOOKBACK_DAYS = 30
/** Параллельных REST getHistory. */
const LEG_FETCH_CONCURRENCY = 4

/**
 * Загружает BB(200, 2) по 15m-спреду для набора пар.
 * История ног дедупится в одном проходе.
 */
export async function fetchArbBbBands(
  pairs: readonly ArbPair[],
): Promise<Record<string, BollingerBand | null>> {
  const out: Record<string, BollingerBand | null> = {}
  if (pairs.length === 0) {
    return out
  }
  const pairLegs = new Map<string, string[]>()
  const allCodes = new Set<string>()
  for (const pair of pairs) {
    if (resolveDatedTripleParityFair(pair.ticker) != null) {
      out[pair.ticker] = null
      continue
    }
    const codes = arbPairLegCodes(pair)
    if (codes.length < 2) {
      out[pair.ticker] = null
      continue
    }
    pairLegs.set(pair.ticker, codes)
    for (const code of codes) {
      allCodes.add(code)
    }
  }
  if (pairLegs.size === 0) {
    return out
  }
  const needsAlor = [...allCodes].some((code) => !isNonAlorLeg(code))
  if (needsAlor && !getAlorRefreshToken()) {
    return out
  }

  const to = Math.floor(Date.now() / 1000)
  const from = to - ARB_BB_LOOKBACK_DAYS * 24 * 60 * 60
  const historyByCode = await fetchLegHistories([...allCodes], from, to)

  for (const [ticker, codes] of pairLegs) {
    try {
      const legs = parseCompositeTicker(ticker)
      if (!legs || legs.length !== codes.length) {
        out[ticker] = null
        continue
      }
      const histories = codes.map((code) => historyByCode.get(code) ?? [])
      if (histories.some((bars) => bars.length === 0)) {
        out[ticker] = null
        continue
      }
      const merged = mergeCompositeHistory(histories, legs, ticker)
      const closed = filterClosedBars(merged, to)
      const closes = closed.map((bar) => bar.close)
      out[ticker] = computeLatestBollingerBand(closes, {
        period: ARB_BB_PERIOD,
        stdDev: ARB_BB_STD_DEV,
      })
    } catch (error) {
      console.warn('BB15m история:', ticker, error)
      out[ticker] = null
    }
  }

  return out
}

/** Только закрытые 15m-бары (без формирующейся свечи). */
function filterClosedBars(bars: readonly Bar[], nowSec: number): Bar[] {
  const cutoffMs = (nowSec - ARB_BB_TF_SEC) * 1000
  return bars.filter((bar) => bar.time <= cutoffMs)
}

async function fetchLegHistories(
  codes: string[],
  from: number,
  to: number,
): Promise<Map<string, Bar[]>> {
  const result = new Map<string, Bar[]>()
  let index = 0

  const workers = Array.from({ length: Math.min(LEG_FETCH_CONCURRENCY, codes.length) }, async () => {
    while (index < codes.length) {
      const current = index
      index += 1
      const code = codes[current]!
      try {
        if (isHyperliquidChartTicker(code)) {
          const coin = hyperliquidCoinFromChartTicker(code)
          const interval = mapTfToHyperliquidInterval(ARB_BB_TF)
          if (!coin || !interval) {
            result.set(code, [])
            continue
          }
          const candles = await fetchHyperliquidCandles({
            coin,
            interval,
            fromSec: from,
            toSec: to,
          })
          result.set(
            code,
            candles.map((bar) => ({
              time: bar.time * 1000,
              open: bar.open,
              high: bar.high,
              low: bar.low,
              close: bar.close,
              volume: bar.volume,
            })),
          )
          continue
        }
        if (isBinanceChartTicker(code)) {
          const symbol = binanceSymbolFromChartTicker(code)
          const interval = mapTfToBinanceInterval(ARB_BB_TF)
          if (!symbol || !interval) {
            result.set(code, [])
            continue
          }
          result.set(
            code,
            mapCandlesToBars(
              await fetchBinanceCandles({
                symbol,
                interval,
                fromSec: from,
                toSec: to,
              }),
            ),
          )
          continue
        }
        if (isAsterChartTicker(code)) {
          const symbol = asterSymbolFromChartTicker(code)
          const interval = mapTfToAsterInterval(ARB_BB_TF)
          if (!symbol || !interval) {
            result.set(code, [])
            continue
          }
          result.set(
            code,
            mapCandlesToBars(
              await fetchAsterCandles({
                symbol,
                interval,
                fromSec: from,
                toSec: to,
              }),
            ),
          )
          continue
        }
        if (isBybitChartTicker(code)) {
          const symbol = bybitSymbolFromChartTicker(code)
          const interval = mapTfToBybitInterval(ARB_BB_TF)
          if (!symbol || !interval) {
            result.set(code, [])
            continue
          }
          result.set(
            code,
            mapCandlesToBars(
              await fetchBybitCandles({
                symbol,
                interval,
                fromSec: from,
                toSec: to,
              }),
            ),
          )
          continue
        }
        if (isGateChartTicker(code)) {
          const symbol = gateSymbolFromChartTicker(code)
          const interval = mapTfToGateInterval(ARB_BB_TF)
          if (!symbol || !interval) {
            result.set(code, [])
            continue
          }
          result.set(
            code,
            mapCandlesToBars(
              await fetchGateCandles({
                symbol,
                interval,
                fromSec: from,
                toSec: to,
              }),
            ),
          )
          continue
        }
        if (isFxproChartTicker(code)) {
          result.set(
            code,
            mapCandlesToBars(
              await fetchCtraderCandles({
                symbol: code,
                tf: ARB_BB_TF,
                fromSec: from,
                toSec: to,
              }),
            ),
          )
          continue
        }
        if (isMetatraderChartTicker(code)) {
          result.set(
            code,
            mapCandlesToBars(
              await fetchMetatraderCandles({
                symbol: code,
                tf: ARB_BB_TF,
                fromSec: from,
                toSec: to,
              }),
            ),
          )
          continue
        }
        if (isBybitfxChartTicker(code)) {
          result.set(
            code,
            mapCandlesToBars(await fetchBybitfxCandles(code, from, to, ARB_BB_TF)),
          )
          continue
        }
        if (isVantageChartTicker(code)) {
          result.set(
            code,
            mapCandlesToBars(
              await fetchVantageCandles(code, from, to, ARB_BB_TF),
            ),
          )
          continue
        }
        result.set(
          code,
          mapCandlesToBars(
            await fetchAlorCandles({
              symbol: code,
              tf: ARB_BB_TF,
              from,
              to,
            }),
          ),
        )
      } catch (error) {
        console.warn('BB15m getHistory:', code, error)
        result.set(code, [])
      }
    }
  })

  await Promise.all(workers)
  return result
}
