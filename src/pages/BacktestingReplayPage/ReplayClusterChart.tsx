import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ClusterChartCanvas } from '../../ClusterChart/ClusterChartCanvas';
import {
  CLUSTER_CHART_BUCKET_MS,
  CLUSTER_CHART_COL_WIDTH,
  normalizeClusterChartBucketMs,
  type ClusterChartColumn,
} from '../../ClusterChart/cluster-chart-build';
import {
  readClusterChartBucketMsForSymbol,
  writeClusterChartBucketMsForSymbol,
} from '../../ClusterChart/cluster-chart-bucket-ms';
import { CLUSTER_CHART_MIN_ROW_H } from '../../ClusterChart/cluster-chart-draw';
import {
  readClusterChartMinVolumeFilterForSymbol,
  writeClusterChartMinVolumeFilterForSymbol,
} from '../../ClusterChart/cluster-chart-min-volume-filter';
import type { ClusterChartTrade } from '../../ClusterChart/cluster-chart-types';
import {
  createReplayClusterPlaybackCursor,
  resolveReplayClusterTick,
  syncReplayClusterPlaybackCursor,
  type ReplayClusterPlaybackCursor,
} from './replay-cluster-columns';

/** Сделка плеера / кластера: общий минимум полей. */
export type ReplayClusterChartTrade = ClusterChartTrade;

/** Снимок playback для кластерного графика реплея. */
export interface ReplayClusterChartPlayback {
  /** Playhead, мс */
  playheadMs: number;
  /** Сделки до playhead */
  trades: readonly ReplayClusterChartTrade[];
  /** Идёт воспроизведение */
  playing?: boolean;
}

/** Imperative API: тики плеера без React на странице. */
export interface ReplayClusterChartHandle {
  /** Столбики до playhead; seek назад пересобирает префикс */
  setPlayback(next: ReplayClusterChartPlayback): void;
  /** Сброс столбиков и окна (смена дня / инструмента) */
  reset(): void;
}

export interface ReplayClusterChartProps {
  /** Тикер */
  symbol: string;
  /** minstep; null — вывести из сделок */
  priceTick?: number | null;
  /** День готов к воспроизведению */
  ready?: boolean;
  /** Первичная загрузка */
  loading?: boolean;
  /** Пустое состояние */
  emptyMessage?: string;
  /** Сброс вида при новой сессии */
  resetKey?: string;
  /** className */
  className?: string;
}

/**
 * Кластерный график реплея: столбики из сделок ≤ playhead, Play и перемотка.
 */
export const ReplayClusterChart = forwardRef<ReplayClusterChartHandle, ReplayClusterChartProps>(
  function ReplayClusterChart(
    {
      symbol,
      priceTick = null,
      ready = false,
      loading = false,
      emptyMessage,
      resetKey,
      className,
    },
    ref,
  ) {
    const [bucketMs, setBucketMs] = useState(() =>
      readClusterChartBucketMsForSymbol(symbol, CLUSTER_CHART_BUCKET_MS),
    );
    const [columns, setColumns] = useState<ClusterChartColumn[]>([]);
    const [tick, setTick] = useState(() => (priceTick != null && priceTick > 0 ? priceTick : 0));
    const [centerPrice, setCenterPrice] = useState<number | null>(null);
    const [scrollFromEnd, setScrollFromEnd] = useState(0);
    const [colWidth, setColWidth] = useState(CLUSTER_CHART_COL_WIDTH);
    const [priceRowH, setPriceRowH] = useState(CLUSTER_CHART_MIN_ROW_H);
    const [minVolumeFilterInput, setMinVolumeFilterInput] = useState(() =>
      readClusterChartMinVolumeFilterForSymbol(symbol),
    );

    const cursorRef = useRef<ReplayClusterPlaybackCursor>(
      createReplayClusterPlaybackCursor(
        priceTick != null && priceTick > 0 ? priceTick : 0,
        bucketMs,
      ),
    );
    const lastPlaybackRef = useRef<ReplayClusterChartPlayback>({
      playheadMs: 0,
      trades: [],
    });
    const priceTickRef = useRef(priceTick);
    priceTickRef.current = priceTick;
    const bucketMsRef = useRef(bucketMs);
    bucketMsRef.current = bucketMs;
    const symbolRef = useRef(symbol);
    symbolRef.current = symbol;

    const minVolumeFilter = useMemo(() => {
      const n = Number(minVolumeFilterInput.replace(',', '.'));
      return Number.isFinite(n) && n > 0 ? n : 0;
    }, [minVolumeFilterInput]);

    const applyPlayback = useCallback((next: ReplayClusterChartPlayback) => {
      lastPlaybackRef.current = next;
      const resolvedTick = resolveReplayClusterTick(priceTickRef.current, next.trades);
      const changed = syncReplayClusterPlaybackCursor(cursorRef.current, {
        trades: next.trades,
        playheadMs: next.playheadMs,
        tick: resolvedTick,
        bucketMs: bucketMsRef.current,
      });
      if (resolvedTick > 0) {
        setTick((prev) => (prev === resolvedTick ? prev : resolvedTick));
      }
      if (!changed) return;
      const nextColumns = cursorRef.current.columns;
      setColumns(nextColumns);
      const last = next.trades.length ? next.trades[next.trades.length - 1] : null;
      if (last && last.price > 0) {
        setCenterPrice((prev) => (prev != null && prev > 0 ? prev : last.price));
      }
    }, []);

    const resetView = useCallback(() => {
      cursorRef.current = createReplayClusterPlaybackCursor(
        priceTickRef.current != null && priceTickRef.current > 0 ? priceTickRef.current : 0,
        bucketMsRef.current,
      );
      lastPlaybackRef.current = { playheadMs: 0, trades: [] };
      setColumns([]);
      setCenterPrice(null);
      setScrollFromEnd(0);
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        setPlayback: applyPlayback,
        reset: resetView,
      }),
      [applyPlayback, resetView],
    );

    useEffect(() => {
      const nextBucket = readClusterChartBucketMsForSymbol(symbol, CLUSTER_CHART_BUCKET_MS);
      setBucketMs(nextBucket);
      setMinVolumeFilterInput(readClusterChartMinVolumeFilterForSymbol(symbol));
      resetView();
    }, [symbol, resetKey, resetView]);

    useEffect(() => {
      applyPlayback(lastPlaybackRef.current);
    }, [bucketMs, priceTick, applyPlayback]);

    const onBucketMsChange = useCallback((next: number) => {
      const normalized = normalizeClusterChartBucketMs(next);
      setBucketMs(normalized);
      writeClusterChartBucketMsForSymbol(symbolRef.current, normalized);
      setScrollFromEnd(0);
    }, []);

    const onMinVolumeFilterInputChange = useCallback((value: string) => {
      setMinVolumeFilterInput(value);
      writeClusterChartMinVolumeFilterForSymbol(symbolRef.current, value);
    }, []);

    const canvasTick = tick > 0 ? tick : 1;
    const showLoading = Boolean(loading && columns.length === 0);
    const empty = !ready && !loading ? emptyMessage : undefined;
    const showEmpty = Boolean(empty && columns.length === 0);

    return (
      <div className={className ?? 'absolute inset-0 min-h-0 min-w-0'}>
        {showEmpty ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            {empty}
          </div>
        ) : (
          <ClusterChartCanvas
            className="h-full min-h-0 w-full"
            columns={columns}
            tick={canvasTick}
            bucketMs={bucketMs}
            centerPrice={centerPrice}
            scrollFromEnd={scrollFromEnd}
            colWidth={colWidth}
            priceRowH={priceRowH}
            minVolumeFilter={minVolumeFilter}
            minVolumeFilterInput={minVolumeFilterInput}
            onMinVolumeFilterInputChange={onMinVolumeFilterInputChange}
            tapeEnabled={false}
            tapeW={0}
            positionsEnabled={false}
            symbol={symbol}
            onCenterPriceChange={setCenterPrice}
            onScrollFromEndChange={setScrollFromEnd}
            onColWidthChange={setColWidth}
            onPriceRowHChange={setPriceRowH}
            onBucketMsChange={onBucketMsChange}
            loading={showLoading}
          />
        )}
      </div>
    );
  },
);
