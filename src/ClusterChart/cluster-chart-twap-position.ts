/**
 * Общая детекция TWAP + market-ice → сегменты позиции / PnL для кластерного графика.
 */

import { chartTickerSupportsTwap } from '@/ClusterChart/deps/components/chart-twap-match';
import { usesMoexTapeIceDetection } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-tape-ice-detection';
import type { MoexAlgoPattern } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-algo-detection';
import type { ReplayAlgoChartMarker } from '@/ClusterChart/replay-algo-types';
import {
  buildClusterChartInsertionMarkers,
  collectClusterChartInsertionLevels,
  filterIcebergLevelsOutsideInsertions,
  mapClusterChartInsertionToIcebergLevels,
} from './cluster-chart-insertion';
import {
  buildClusterChartMarketIceMarkers,
  collectClusterChartMarketIceLevels,
  mapClusterChartMarketIceToIcebergLevels,
} from './cluster-chart-market-ice';
import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types';
import {
  buildClusterChartPositionRow,
  buildClusterChartPositionSegments,
  collectClusterChartPositionFills,
  collectClusterChartPositionFillsFromLargeTrades,
  mergeClusterChartPositionFills,
  type ClusterChartPnlScale,
  type ClusterChartPositionRow,
  type ClusterChartPositionSegment,
} from './cluster-chart-position';
import { detectClusterChartTwapPatterns } from './cluster-chart-twap';
import type { ClusterChartTrade } from './cluster-chart-types';
import {
  filterClusterChartIcebergLevels,
  type ClusterChartIcebergLevel,
} from './use-cluster-chart-icebergs';

/** Вход детекции TWAP + позиции. */
export interface ResolveClusterChartTwapAndPositionInput {
  /** Тикер */
  symbol: string;
  /** Сделки дня */
  trades: readonly ClusterChartTrade[];
  /** Айс по рынку включён */
  marketIcesEnabled: boolean;
  /** Мин. Σ market-ice */
  marketIceMinVolume: number;
  /** Допуск цены (обычно tick/2) */
  priceEps: number;
  /** minstep / стоимость шага для PnL в ₽ */
  pnlScale?: ClusterChartPnlScale | null;
  /**
   * Playhead для строки PnL, ms.
   * По умолчанию — хвост сделок / market-ice.
   */
  playheadMs?: number;
  /** Крупные сделки (уже отфильтрованные) — входы в позицию */
  largeTradeSizes?: readonly AlorServerSizeHit[];
  /** Готовые TWAP-паттерны; если нет — считаем по trades */
  twapPatterns?: readonly MoexAlgoPattern[];
}

/** Результат детекции TWAP + позиции. */
export interface ResolveClusterChartTwapAndPositionResult {
  /** TWAP-паттерны для Gantt */
  twapPatterns: MoexAlgoPattern[];
  /** Уровни market-ice (после фильтра) */
  marketIcebergLevels: ClusterChartIcebergLevel[];
  /** Голубые маркеры A */
  marketIceMarkers: ReplayAlgoChartMarker[];
  /** Сегменты полоски позиции */
  positionSegments: ClusterChartPositionSegment[];
  /** Компактная строка PnL на playhead (null = flat без realized) */
  positionRow: ClusterChartPositionRow | null;
  /** Playhead, по которому считали PnL */
  playheadMs: number;
}

/**
 * Хвост данных для playhead: max(trades, ice to/from).
 */
export function resolveClusterChartPositionPlayheadMs(
  trades: readonly ClusterChartTrade[],
  marketIceLevels: readonly ClusterChartIcebergLevel[],
): number {
  let max = 0;
  for (const t of trades) {
    if (t.timeMs > max) max = t.timeMs;
  }
  for (const level of marketIceLevels) {
    const to = level.toMs != null && level.toMs > 0 ? level.toMs : 0;
    const from = level.fromMs != null && level.fromMs > 0 ? level.fromMs : 0;
    if (to > max) max = to;
    if (from > max) max = from;
  }
  return max;
}

/**
 * Детекция TWAP + market-ice → сегменты позиции и PnL на playhead.
 */
export function resolveClusterChartTwapAndPosition(
  input: ResolveClusterChartTwapAndPositionInput,
): ResolveClusterChartTwapAndPositionResult {
  const {
    symbol,
    trades,
    marketIcesEnabled,
    marketIceMinVolume,
    priceEps,
    pnlScale = null,
    playheadMs: playheadOpt,
    largeTradeSizes = [],
    twapPatterns: twapPatternsOpt,
  } = input;

  const twapPatterns =
    twapPatternsOpt != null
      ? [...twapPatternsOpt]
      : symbol && chartTickerSupportsTwap(symbol) && trades.length
        ? detectClusterChartTwapPatterns(trades)
        : [];

  let marketIcebergLevels: ClusterChartIcebergLevel[] = [];
  let marketIceMarkers: ReplayAlgoChartMarker[] = [];
  if (marketIcesEnabled && symbol && usesMoexTapeIceDetection(symbol) && trades.length) {
    const raw = collectClusterChartMarketIceLevels(symbol, trades, { priceEps });
    const marketMapped = filterClusterChartIcebergLevels(
      mapClusterChartMarketIceToIcebergLevels(raw),
      marketIceMinVolume,
    );
    const insertions = collectClusterChartInsertionLevels(symbol, trades, {
      priceEps,
      tick: priceEps > 0 ? priceEps * 2 : undefined,
    });
    const insertionMapped = filterClusterChartIcebergLevels(
      mapClusterChartInsertionToIcebergLevels(insertions),
      marketIceMinVolume,
    );
    // Допуск = тик (priceEps обычно tick/2), чтобы POC и sticky-айс на соседнем шаге не двоились.
    const overlapEps = priceEps > 0 ? priceEps * 2 : 1e-9;
    const marketWithoutInsertions = filterIcebergLevelsOutsideInsertions(
      marketMapped,
      insertions,
      { priceEps: overlapEps },
    );
    marketIcebergLevels = [...marketWithoutInsertions, ...insertionMapped];
    const insertionsForMarks =
      marketIceMinVolume > 0
        ? insertions.filter(
            (hit) =>
              (hit.burstVolume > 0 ? hit.burstVolume : hit.sweepVolume + hit.responseVolume) >=
              marketIceMinVolume,
          )
        : insertions;
    marketIceMarkers = [
      ...buildClusterChartMarketIceMarkers(marketWithoutInsertions),
      ...buildClusterChartInsertionMarkers(insertionsForMarks),
    ];
  }

  const fills = mergeClusterChartPositionFills(
    collectClusterChartPositionFills(marketIcebergLevels),
    collectClusterChartPositionFillsFromLargeTrades(largeTradeSizes),
  );
  const playheadMs =
    playheadOpt != null && playheadOpt > 0
      ? playheadOpt
      : resolveClusterChartPositionPlayheadMs(trades, marketIcebergLevels);

  const positionSegments =
    fills.length && playheadMs > 0
      ? buildClusterChartPositionSegments(fills, playheadMs)
      : [];

  const positionRow =
    playheadMs > 0
      ? buildClusterChartPositionRow({
          ticker: symbol,
          fills,
          trades,
          playheadMs,
          pnlScale,
        })
      : null;

  return {
    twapPatterns,
    marketIcebergLevels,
    marketIceMarkers,
    positionSegments,
    positionRow,
    playheadMs,
  };
}
