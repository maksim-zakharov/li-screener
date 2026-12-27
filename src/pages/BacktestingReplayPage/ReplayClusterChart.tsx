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
  CLUSTER_CHART_TWAP_LANES_DEFAULT,
  clampClusterChartTwapLanes,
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
import {
  parseClusterChartTwapMaxIntervalSec,
  parseClusterChartTwapMinIntervalSec,
  parseClusterChartTwapMinVolumePerMin,
  readClusterChartTwapMaxIntervalSecForSymbol,
  readClusterChartTwapMinIntervalSecForSymbol,
  readClusterChartTwapMinVolumePerMinForSymbol,
  writeClusterChartTwapMaxIntervalSecForSymbol,
  writeClusterChartTwapMinIntervalSecForSymbol,
  writeClusterChartTwapMinVolumePerMinForSymbol,
} from '../../ClusterChart/cluster-chart-twap-filter';
import type { ClusterChartTrade } from '../../ClusterChart/cluster-chart-types';
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import { useReplaySessionStore } from './use-replay-session-store';
import {
  createReplayClusterPlaybackCursor,
  resolveReplayClusterTick,
  syncReplayClusterPlaybackCursor,
  type ReplayClusterPlaybackCursor,
} from './replay-cluster-columns';
import {
  createReplayClusterTwapSession,
  replayClusterTwapPatternsSig,
  resetReplayClusterTwapSession,
  syncReplayClusterTwapPatterns,
  type ReplayClusterTwapSession,
} from './replay-cluster-twap';

/** Ключ localStorage дорожек TWAP — тот же, что у live-кластеров. */
const CLUSTER_CHART_TWAP_LANES_KEY = 'cluster-chart-twap-lanes';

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
  /** Показывать TWAP на Gantt */
  twapVisible?: boolean;
  /** Детекции реплея для тикеров без tape-TWAP */
  fallbackTwapPatterns?: readonly MoexAlgoPattern[];
}

/**
 * Читает число дорожек TWAP (1–10).
 */
function readClusterChartTwapLanes(): number {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_TWAP_LANES_KEY);
    if (raw == null) return CLUSTER_CHART_TWAP_LANES_DEFAULT;
    const n = Number(raw);
    return Number.isFinite(n) ? clampClusterChartTwapLanes(n) : CLUSTER_CHART_TWAP_LANES_DEFAULT;
  } catch {
    return CLUSTER_CHART_TWAP_LANES_DEFAULT;
  }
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
      twapVisible = true,
      fallbackTwapPatterns = [],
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
    const [twapMinVolumePerMinInput, setTwapMinVolumePerMinInput] = useState(() =>
      readClusterChartTwapMinVolumePerMinForSymbol(symbol),
    );
    const [twapMinIntervalSecInput, setTwapMinIntervalSecInput] = useState(() =>
      readClusterChartTwapMinIntervalSecForSymbol(symbol),
    );
    const [twapMaxIntervalSecInput, setTwapMaxIntervalSecInput] = useState(() =>
      readClusterChartTwapMaxIntervalSecForSymbol(symbol),
    );
    const [twapLanes, setTwapLanes] = useState(readClusterChartTwapLanes);
    const [twapPatterns, setTwapPatterns] = useState<MoexAlgoPattern[]>([]);
    const [playheadMs, setPlayheadMs] = useState(0);
    const [playing, setPlaying] = useState(false);
    const twapMode = useReplaySessionStore((s) => s.twapMode);
    const realtimeAlgos = useReplaySessionStore((s) => s.realtimeAlgos);

    const cursorRef = useRef<ReplayClusterPlaybackCursor>(
      createReplayClusterPlaybackCursor(
        priceTick != null && priceTick > 0 ? priceTick : 0,
        bucketMs,
      ),
    );
    const twapSessionRef = useRef<ReplayClusterTwapSession>(createReplayClusterTwapSession());
    const twapSigRef = useRef('0');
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
    const twapVisibleRef = useRef(twapVisible);
    twapVisibleRef.current = twapVisible;
    const fallbackTwapPatternsRef = useRef(fallbackTwapPatterns);
    fallbackTwapPatternsRef.current =
      twapMode === 'realtime' ? realtimeAlgos : fallbackTwapPatterns;

    const minVolumeFilter = useMemo(() => {
      const n = Number(minVolumeFilterInput.replace(',', '.'));
      return Number.isFinite(n) && n > 0 ? n : 0;
    }, [minVolumeFilterInput]);

    const twapMinVolumePerMin = useMemo(
      () => parseClusterChartTwapMinVolumePerMin(twapMinVolumePerMinInput),
      [twapMinVolumePerMinInput],
    );
    const twapMinIntervalSec = useMemo(
      () => parseClusterChartTwapMinIntervalSec(twapMinIntervalSecInput),
      [twapMinIntervalSecInput],
    );
    const twapMaxIntervalSec = useMemo(
      () => parseClusterChartTwapMaxIntervalSec(twapMaxIntervalSecInput),
      [twapMaxIntervalSecInput],
    );

    const applyTwapPlayback = useCallback((next: ReplayClusterChartPlayback) => {
      const patterns = syncReplayClusterTwapPatterns(twapSessionRef.current, {
        symbol: symbolRef.current,
        trades: next.trades,
        playheadMs: next.playheadMs,
        visible: twapVisibleRef.current,
        fallbackPatterns: fallbackTwapPatternsRef.current,
      });
      const sig = replayClusterTwapPatternsSig(patterns);
      if (sig === twapSigRef.current) return;
      twapSigRef.current = sig;
      setTwapPatterns(patterns);
    }, []);

    const applyPlayback = useCallback(
      (next: ReplayClusterChartPlayback) => {
        lastPlaybackRef.current = next;
        setPlayheadMs(next.playheadMs);
        setPlaying(Boolean(next.playing));
        applyTwapPlayback(next);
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
      },
      [applyTwapPlayback],
    );

    const resetView = useCallback(() => {
      cursorRef.current = createReplayClusterPlaybackCursor(
        priceTickRef.current != null && priceTickRef.current > 0 ? priceTickRef.current : 0,
        bucketMsRef.current,
      );
      resetReplayClusterTwapSession(twapSessionRef.current);
      twapSigRef.current = '0';
      lastPlaybackRef.current = { playheadMs: 0, trades: [] };
      setPlayheadMs(0);
      setPlaying(false);
      setColumns([]);
      setTwapPatterns([]);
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
      setTwapMinVolumePerMinInput(readClusterChartTwapMinVolumePerMinForSymbol(symbol));
      setTwapMinIntervalSecInput(readClusterChartTwapMinIntervalSecForSymbol(symbol));
      setTwapMaxIntervalSecInput(readClusterChartTwapMaxIntervalSecForSymbol(symbol));
      resetView();
    }, [symbol, resetKey, resetView]);

    useEffect(() => {
      applyPlayback(lastPlaybackRef.current);
    }, [bucketMs, priceTick, applyPlayback, twapVisible, fallbackTwapPatterns, twapMode, realtimeAlgos]);

    useEffect(() => {
      try {
        localStorage.setItem(CLUSTER_CHART_TWAP_LANES_KEY, String(twapLanes));
      } catch {
        // ignore
      }
    }, [twapLanes]);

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

    const onTwapMinVolumePerMinInputChange = useCallback((value: string) => {
      setTwapMinVolumePerMinInput(value);
      writeClusterChartTwapMinVolumePerMinForSymbol(symbolRef.current, value);
    }, []);

    const onTwapMinIntervalSecInputChange = useCallback((value: string) => {
      setTwapMinIntervalSecInput(value);
      writeClusterChartTwapMinIntervalSecForSymbol(symbolRef.current, value);
    }, []);

    const onTwapMaxIntervalSecInputChange = useCallback((value: string) => {
      setTwapMaxIntervalSecInput(value);
      writeClusterChartTwapMaxIntervalSecForSymbol(symbolRef.current, value);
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
            showOiPanel={false}
            twapPatterns={twapPatterns}
            twapMinVolumePerMinInput={twapMinVolumePerMinInput}
            onTwapMinVolumePerMinInputChange={onTwapMinVolumePerMinInputChange}
            twapMinVolumePerMin={twapMinVolumePerMin}
            twapMinIntervalSecInput={twapMinIntervalSecInput}
            onTwapMinIntervalSecInputChange={onTwapMinIntervalSecInputChange}
            twapMinIntervalSec={twapMinIntervalSec}
            twapMaxIntervalSecInput={twapMaxIntervalSecInput}
            onTwapMaxIntervalSecInputChange={onTwapMaxIntervalSecInputChange}
            twapMaxIntervalSec={twapMaxIntervalSec}
            nowMs={playheadMs > 0 ? playheadMs : undefined}
            twapNotifyLive={playing}
            twapLanes={twapLanes}
            onTwapLanesChange={setTwapLanes}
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
