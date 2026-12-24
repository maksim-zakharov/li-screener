import { useEffect, useMemo, useState } from 'react'
import {
  ARB_BB_HISTORY_REFRESH_MS,
  fetchArbBbBands,
} from '@/arbitrages/arb-bb-history'
import {
  fetchArbGldrubfFairValues,
  resolveDatedTripleParityFair,
  resolveFairPotentialDelta,
  resolveGldrubfFairOverlay,
} from '@/arbitrages/arb-fair-potential'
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
import { isBybitfxChartTicker } from '@/api/bybitfx.api'
import { isGateChartTicker } from '@/api/gate-futures'
import { isHyperliquidChartTicker } from '@/api/hyperliquid-info'
import { isMetatraderChartTicker } from '@/api/metatrader.api'
import { arbPairLegCodes } from '@/arbitrages/arb-pairs'

/** Строка BB для списка арбитражей. */
export interface ArbBbDeltaRow {
  /** Последняя полоса по закрытым 15m */
  band: BollingerBand | null
  /**
   * Δ BB15m: к полосам BB, либо к fair (GLDRUBF / датированный паритет) — (last−fair)/fair·100.
   */
  delta: number | null
  /** Потенциал: к машке BB или к fair (GLDRUBF / датированный паритет 100) */
  maDelta: number | null
  /** База Δ/потенциала: BB или fair */
  potentialKind: 'bb' | 'fair'
  /** Значение fair, если Δ/потенциал от справедливой */
  fairValue: number | null
}

/**
 * BB(200, 2) 15m по спреду; для GLDRUBF и датированных тройников паритета — Δ и потенциал к справедливой.
 */
export function useArbBbDelta(
  pairs: ArbPair[],
  quotes: Record<string, ArbQuoteRow>,
): Record<string, ArbBbDeltaRow> {
  const tickersKey = useMemo(() => pairs.map((p) => p.ticker).join('|'), [pairs])
  const [bandsByTicker, setBandsByTicker] = useState<Record<string, BollingerBand | null>>({})
  const [fairByTicker, setFairByTicker] = useState<Record<string, number | null>>({})

  useEffect(() => {
    if (pairs.length === 0) {
      setBandsByTicker({})
      setFairByTicker({})
      return
    }
    const historyPairs = pairs.filter(
      (pair) => resolveDatedTripleParityFair(pair.ticker) == null,
    )
    if (historyPairs.length === 0) {
      setBandsByTicker({})
      setFairByTicker({})
      return
    }
    const needsAlor = historyPairs.some((pair) =>
      arbPairLegCodes(pair).some(
        (code) =>
          !isHyperliquidChartTicker(code) &&
          !isBinanceChartTicker(code) &&
          !isAsterChartTicker(code) &&
          !isBybitChartTicker(code) &&
          !isGateChartTicker(code) &&
          !isFxproChartTicker(code) &&
          !isMetatraderChartTicker(code) &&
          !isVantageChartTicker(code) &&
          !isBybitfxChartTicker(code),
      ),
    )
    if (needsAlor && !getAlorRefreshToken()) {
      setBandsByTicker({})
      setFairByTicker({})
      return
    }

    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined

    const load = async () => {
      try {
        const [bands, fair] = await Promise.all([
          fetchArbBbBands(historyPairs),
          fetchArbGldrubfFairValues(historyPairs),
        ])
        if (!cancelled) {
          setBandsByTicker(bands)
          setFairByTicker(fair)
        }
      } catch (error) {
        console.warn('BB15m / fair potential refresh:', error)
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
      const parityFair = resolveDatedTripleParityFair(pair.ticker)
      const fairOverlay = resolveGldrubfFairOverlay(pair.ticker)
      const fairValue =
        parityFair ?? (fairOverlay != null ? (fairByTicker[pair.ticker] ?? null) : null)
      const useFair = fairValue != null && fairValue > 0
      const fairDelta = useFair
        ? resolveFairPotentialDelta(last, fairValue)
        : null
      out[pair.ticker] = {
        band,
        delta: useFair ? fairDelta : resolveBollingerDelta(last, band),
        maDelta: useFair ? fairDelta : resolveBollingerMaDelta(last, band),
        potentialKind: useFair ? 'fair' : 'bb',
        fairValue: useFair ? fairValue : null,
      }
    }
    return out
  }, [bandsByTicker, fairByTicker, pairs, quotes])
}
