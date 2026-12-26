import {
  applyClusterChartTradesToColumns,
  buildClusterChartColumns,
  normalizeClusterChartBucketMs,
  resolveClusterChartMaxColumns,
  type ClusterChartColumn,
} from '../../ClusterChart/cluster-chart-build';
import { inferClusterChartTick } from '../../ClusterChart/cluster-chart-draw';
import type { ClusterChartTrade } from '../../ClusterChart/cluster-chart-types';

/** Курсор кластеров реплея: столбики до playhead без полной пересборки на каждый тик. */
export interface ReplayClusterPlaybackCursor {
  /** Собранные столбики */
  columns: ClusterChartColumn[];
  /** Сколько сделок префикса уже учтено */
  appliedTradeCount: number;
  /** Шаг цены, с которым собраны столбики */
  tick: number;
  /** ТФ бакета, мс */
  bucketMs: number;
}

/**
 * Шаг цены для кластеров: minstep инструмента, иначе вывод из цен сделок.
 */
export function resolveReplayClusterTick(
  priceTick: number | null | undefined,
  trades: readonly { price: number }[],
): number {
  if (priceTick != null && Number.isFinite(priceTick) && priceTick > 0) {
    return priceTick;
  }
  if (!trades.length) return 0;
  const prices: number[] = [];
  const from = Math.max(0, trades.length - 64);
  for (let i = from; i < trades.length; i += 1) {
    const price = trades[i]?.price;
    if (price != null && Number.isFinite(price) && price > 0) prices.push(price);
  }
  const inferred = inferClusterChartTick(prices);
  return inferred > 0 ? inferred : 0;
}

/**
 * Пустой курсор кластеров.
 */
export function createReplayClusterPlaybackCursor(
  tick: number = 0,
  bucketMs: number = 60_000,
): ReplayClusterPlaybackCursor {
  return {
    columns: [],
    appliedTradeCount: 0,
    tick: tick > 0 ? tick : 0,
    bucketMs: normalizeClusterChartBucketMs(bucketMs),
  };
}

/**
 * Полная пересборка столбиков по сделкам до playhead.
 */
export function rebuildReplayClusterColumns(
  trades: readonly ClusterChartTrade[],
  options: {
    /** Шаг цены */
    tick: number;
    /** ТФ бакета, мс */
    bucketMs: number;
    /** Playhead, мс */
    playheadMs: number;
  },
): ClusterChartColumn[] {
  if (!(options.tick > 0) || !trades.length) return [];
  const untilMs =
    options.playheadMs > 0 && Number.isFinite(options.playheadMs)
      ? options.playheadMs
      : Number.POSITIVE_INFINITY;
  return buildClusterChartColumns(trades, {
    tick: options.tick,
    bucketMs: options.bucketMs,
    maxColumns: resolveClusterChartMaxColumns(options.bucketMs),
    untilMs,
  });
}

/**
 * Синхронизирует курсор с префиксом сделок плеера.
 * Play вперёд — инкремент хвоста; seek назад / смена ТФ / tick — полная пересборка.
 * @returns true, если столбики нужно отдать в canvas
 */
export function syncReplayClusterPlaybackCursor(
  cursor: ReplayClusterPlaybackCursor,
  params: {
    /** Сделки до playhead (массив плеера, может мутироваться) */
    trades: readonly ClusterChartTrade[];
    /** Playhead, мс */
    playheadMs: number;
    /** Шаг цены */
    tick: number;
    /** ТФ бакета, мс */
    bucketMs: number;
  },
): boolean {
  const tick = params.tick > 0 ? params.tick : 0;
  const bucketMs = normalizeClusterChartBucketMs(params.bucketMs);
  const tradeCount = params.trades.length;
  const tickOrTfChanged = cursor.tick !== tick || cursor.bucketMs !== bucketMs;
  const seekBack = tradeCount < cursor.appliedTradeCount;
  const needRebuild = tickOrTfChanged || seekBack || cursor.appliedTradeCount === 0;

  cursor.tick = tick;
  cursor.bucketMs = bucketMs;

  if (!(tick > 0) || tradeCount === 0) {
    const changed = cursor.columns.length > 0 || cursor.appliedTradeCount !== 0;
    cursor.columns = [];
    cursor.appliedTradeCount = 0;
    return changed;
  }

  if (!needRebuild && tradeCount === cursor.appliedTradeCount) {
    return false;
  }

  if (!needRebuild && tradeCount > cursor.appliedTradeCount) {
    const added = params.trades.slice(cursor.appliedTradeCount);
    cursor.columns = applyClusterChartTradesToColumns(cursor.columns, added, {
      tick,
      bucketMs,
      maxColumns: resolveClusterChartMaxColumns(bucketMs),
    });
    cursor.appliedTradeCount = tradeCount;
    return true;
  }

  cursor.columns = rebuildReplayClusterColumns(params.trades, {
    tick,
    bucketMs,
    playheadMs: params.playheadMs,
  });
  cursor.appliedTradeCount = tradeCount;
  return true;
}
