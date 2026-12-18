import { useMemo, useRef } from 'react';
import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types';
import { chartTickerSupportsTwap } from '@/ClusterChart/deps/components/chart-twap-match';
import {
  resolveClusterChartTwapAndPosition,
  type ResolveClusterChartTwapAndPositionResult,
} from './cluster-chart-twap-position';
import type { ClusterChartPnlScale } from './cluster-chart-position';
import { CLUSTER_TAPE_ROBOT_CONFIRM, ClusterTapeTwapDetector } from './cluster-tape-twap-detect';
import type { ClusterChartTrade } from './cluster-chart-types';

export interface UseClusterChartTwapAndPositionParams {
  /** Тикер */
  symbol: string;
  /** Сделки дня */
  trades: readonly ClusterChartTrade[];
  /** Айс по рынку включён */
  marketIcesEnabled: boolean;
  /** Мин. Σ market-ice */
  marketIceMinVolume: number;
  /** Тик цены (для priceEps = tick/2) */
  tick: number;
  /** minstep / стоимость шага */
  pnlScale?: ClusterChartPnlScale | null;
  /** Явный playhead; иначе хвост данных */
  playheadMs?: number;
  /** Крупные сделки для входов в позицию */
  largeTradeSizes?: readonly AlorServerSizeHit[];
}

/**
 * Хук: TWAP-паттерны + market-ice + сегменты позиции / PnL.
 * Live не пересчитывает весь день: детектор догоняет только новые сделки.
 */
export function useClusterChartTwapAndPosition(
  params: UseClusterChartTwapAndPositionParams,
): ResolveClusterChartTwapAndPositionResult {
  const {
    symbol,
    trades,
    marketIcesEnabled,
    marketIceMinVolume,
    tick,
    pnlScale = null,
    playheadMs,
    largeTradeSizes = [],
  } = params;

  const priceEps = tick > 0 ? tick / 2 : 1e-9;
  const detectorRef = useRef(new ClusterTapeTwapDetector());
  const detectorSymbolRef = useRef(symbol);

  return useMemo(
    () => {
      if (detectorSymbolRef.current !== symbol) {
        detectorRef.current.reset();
        detectorSymbolRef.current = symbol;
      }
      if (!trades.length) {
        detectorRef.current.reset();
      }
      let maxTime = 0;
      for (const trade of trades) {
        if (trade.timeMs > maxTime) maxTime = trade.timeMs;
      }
      const twapPatterns =
        symbol && chartTickerSupportsTwap(symbol) && trades.length
          ? (() => {
              detectorRef.current.sync(trades);
              return detectorRef.current
                .snapshot(maxTime + 1)
                .filter((pattern) => pattern.count >= CLUSTER_TAPE_ROBOT_CONFIRM);
            })()
          : [];
      return resolveClusterChartTwapAndPosition({
        symbol,
        trades,
        marketIcesEnabled,
        marketIceMinVolume,
        priceEps,
        pnlScale,
        playheadMs,
        largeTradeSizes,
        twapPatterns,
      });
    },
    [
      symbol,
      trades,
      marketIcesEnabled,
      marketIceMinVolume,
      priceEps,
      pnlScale,
      playheadMs,
      largeTradeSizes,
    ],
  );
}
