import { useMemo } from 'react';
import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types';
import {
  resolveClusterChartTwapAndPosition,
  type ResolveClusterChartTwapAndPositionResult,
} from './cluster-chart-twap-position';
import type { ClusterChartPnlScale } from './cluster-chart-position';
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

  return useMemo(
    () =>
      resolveClusterChartTwapAndPosition({
        symbol,
        trades,
        marketIcesEnabled,
        marketIceMinVolume,
        priceEps,
        pnlScale,
        playheadMs,
        largeTradeSizes,
      }),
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
