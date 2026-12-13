import { useEffect, useMemo, useState } from 'react'
import {
  ARB_BB_HISTORY_REFRESH_MS,
  fetchArbBbBands,
} from '@/arbitrages/arb-bb-history'
import type { ArbPair } from '@/arbitrages/arb-pairs'
import type { ArbQuoteRow } from '@/arbitrages/arb-quote'
import {
  resolveBollingerDelta,
  resolveBollingerMaDelta,
  type BollingerBand,
} from '@/arbitrages/bollinger'
import { getAlorRefreshToken } from '@/api/alor-client'
import { isAsterChartTicker } from '@/api/aster-futures'
import { isBinanceChartTicker } from '@/api/binance-futures'
import { isBybitChartTicker } from '@/api/bybit-futures'
import { isFxproChartTicker } from '@/api/ctrader-fxpro'
import { isVantageChartTicker } from '@/api/vantage.api'
import { isGateChartTicker } from '@/api/gate-futures'
import { isHyperliquidChartTicker } from '@/api/hyperliquid-info'
import { isMetatraderChartTicker } from '@/api/metatrader.api'
import { arbPairLegCodes } from '@/arbitrages/arb-pairs'

/** Строка BB для списка арбитражей. */
export interface ArbBbDeltaRow {
  /** Последняя полоса по закрытым 15m */
  band: BollingerBand | null
  /** Дельта % к upper/lower от live last (от middle); null внутри полос */
  delta: number | null
  /** Потенциал: дельта % к машке (middle) */
  maDelta: number | null
}

/**
 * BB(200, 2) 15m по спреду: история раз в 15 мин, дельта — от live quotes.
 */
export function useArbBbDelta(
  pairs: ArbPair[],
  quotes: Record<string, ArbQuoteRow>,
): Record<string, ArbBbDeltaRow> {
  const tickersKey = useMemo(() => pairs.map((p) => p.ticker).join('|'), [pairs])
  const [bandsByTicker, setBandsByTicker] = useState<Record<string, BollingerBand | null>>({})

  useEffect(() => {
    if (pairs.length === 0) {
      setBandsByTicker({})
      return
    }
    const needsAlor = pairs.some((pair) =>
      arbPairLegCodes(pair).some(
        (code) =>
          !isHyperliquidChartTicker(code) &&
          !isBinanceChartTicker(code) &&
          !isAsterChartTicker(code) &&
          !isBybitChartTicker(code) &&
          !isGateChartTicker(code) &&
          !isFxproChartTicker(code) &&
          !isMetatraderChartTicker(code) &&
          !isVantageChartTicker(code),
      ),
    )
    if (needsAlor && !getAlorRefreshToken()) {
      setBandsByTicker({})
      return
    }

    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined

    const load = async () => {
      try {
        const next = await fetchArbBbBands(pairs)
        if (!cancelled) {
          setBandsByTicker(next)
        }
      } catch (error) {
        console.warn('BB15m refresh:', error)
      }
    }

    void load()
    timer = setInterval(() => {
      void load()
    }, ARB_BB_HISTORY_REFRESH_MS)

    return () => {
      cancelled = true
      if (timer) {
        clearInterval(timer)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- пары по tickersKey
  }, [tickersKey])

  return useMemo(() => {
    const out: Record<string, ArbBbDeltaRow> = {}
    for (const pair of pairs) {
      const band = bandsByTicker[pair.ticker] ?? null
      const last = quotes[pair.ticker]?.last ?? null
      out[pair.ticker] = {
        band,
        delta: resolveBollingerDelta(last, band),
        maDelta: resolveBollingerMaDelta(last, band),
      }
    }
    return out
  }, [bandsByTicker, pairs, quotes])
}
