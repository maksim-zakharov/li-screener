import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types';
import { fetchAlorAlltrades, subscribeAlorAlltrades } from '@/ClusterChart/cluster-chart-alor-data';
import { fetchMoexSecurityMinstep } from '@/ClusterChart/cluster-chart-moex-meta';
import { useChartOverlayQuickHideStore } from '@/ClusterChart/deps/components/chart-overlay-quick-hide';
import {
  getChartTwapTickerSetting,
  useChartTwapSettingsStore,
} from '@/ClusterChart/deps/components/chart-twap-settings';
import { chartTickerSupportsTwap } from '@/ClusterChart/deps/components/chart-twap-match';
import { filterSizesForChartTicker } from '@/ClusterChart/deps/components/useChartLargeTradeMarks';
import { mergeScalpingOrderbookTradeClusters } from '@/ClusterChart/deps/Scalping/scalping-orderbook-draw';
import type { ScalpingOrderbookTradeCluster } from '@/ClusterChart/deps/Scalping/scalping-orderbook-types';
import { serverTwapsStore } from '@/ClusterChart/server-twaps.stub';
import {
  scalpingVisualLevelsApi,
  useScalpingVisualLevelPrices,
} from '@/ClusterChart/deps/stores/scalping-visual-levels/scalping-visual-levels.store';
import {
  readClusterChartBucketMsForSymbol,
  writeClusterChartBucketMsForSymbol,
} from '@/ClusterChart/cluster-chart-bucket-ms';
import {
  buildClusterChartColumns,
  CLUSTER_CHART_BUCKET_MS,
  CLUSTER_CHART_COL_WIDTH,
  normalizeClusterChartBucketMs,
  resolveClusterChartMaxColumns,
  type ClusterChartColumn,
} from '@/ClusterChart/cluster-chart-build';
import {
  clampClusterChartTapeW,
  CLUSTER_CHART_MIN_ROW_H,
  CLUSTER_CHART_TAPE_W,
  inferClusterChartTick,
  roundClusterChartPriceToTick,
} from '@/ClusterChart/cluster-chart-draw';
import {
  buildClusterChartLargeTradeMarkers,
  buildClusterChartLargeTradeZones,
  buildClusterChartSizeHitsFromTrades,
  mergeClusterChartSizeHits,
  resolveClusterChartLargeTradeInterest,
  resolveClusterChartLargeTradesEnabled,
} from '@/ClusterChart/cluster-chart-large-trades';
import type { ClusterChartTrade } from '@/ClusterChart/cluster-chart-types';
import {
  mapAlorAlltradeToClusterChartTrade,
  mergeClusterChartCoverage,
  mergeClusterChartTrades,
  resolveClusterChartCoverageGaps,
  resolveClusterChartFetchChunkMs,
  resolveClusterChartTodayNeededWindow,
  resolveMoscowDayStartMs,
  splitClusterChartCoverageNewestFirst,
  type ClusterChartLoadedCoverage,
} from '@/ClusterChart/cluster-chart-today';
import {
  parseClusterChartIceMinVolumeFilter,
  readClusterChartIceMinVolumeFilterForSymbol,
  writeClusterChartIceMinVolumeFilterForSymbol,
} from '@/ClusterChart/cluster-chart-ice-min-volume-filter';
import {
  readClusterChartMinVolumeFilterForSymbol,
  writeClusterChartMinVolumeFilterForSymbol,
} from '@/ClusterChart/cluster-chart-min-volume-filter';
import { useClusterChartIcebergPrices } from '@/ClusterChart/use-cluster-chart-icebergs';

/** localStorage: ширина ленты принтов, px. */
const CLUSTER_CHART_TAPE_W_KEY = 'cluster-chart-tape-w';

/** localStorage: лента принтов вкл/выкл. */
const CLUSTER_CHART_TAPE_ENABLED_KEY = 'cluster-chart-tape-enabled';

/** localStorage: подсветка айсбергов вкл/выкл. */
const CLUSTER_CHART_ICES_ENABLED_KEY = 'cluster-chart-ices-enabled';

/**
 * Читает сохранённую ширину ленты.
 */
function readClusterChartTapeW(): number {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_TAPE_W_KEY);
    if (raw == null) return CLUSTER_CHART_TAPE_W;
    const n = Number(raw);
    return Number.isFinite(n) ? clampClusterChartTapeW(n, 2000) : CLUSTER_CHART_TAPE_W;
  } catch {
    return CLUSTER_CHART_TAPE_W;
  }
}

/**
 * Читает флаг «лента принтов включена» (по умолчанию true).
 */
function readClusterChartTapeEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_TAPE_ENABLED_KEY);
    if (raw == null) return true;
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

/**
 * Читает флаг «отображать айсы» (по умолчанию false).
 */
function readClusterChartIcesEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_ICES_ENABLED_KEY);
    if (raw == null) return false;
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

export interface UseClusterChartLiveSessionParams {
  /** Тикер MOEX */
  symbol: string;
  /** Начальный ТФ, мс */
  initialBucketMs?: number;
}

/**
 * Live-сессия кластерного графика (сегодня): REST alltrades + WS + large trades.
 */
export function useClusterChartLiveSession(params: UseClusterChartLiveSessionParams) {
  const { symbol, initialBucketMs } = params;

  const [bucketMs, setBucketMs] = useState(() =>
    normalizeClusterChartBucketMs(
      initialBucketMs ?? readClusterChartBucketMsForSymbol(symbol, CLUSTER_CHART_BUCKET_MS),
    ),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trades, setTrades] = useState<ClusterChartTrade[]>([]);
  const [priceTick, setPriceTick] = useState<number | null>(null);
  const [centerPrice, setCenterPrice] = useState<number | null>(null);
  const [scrollFromEnd, setScrollFromEnd] = useState(0);
  const [colWidth, setColWidth] = useState(CLUSTER_CHART_COL_WIDTH);
  const [priceRowH, setPriceRowH] = useState(CLUSTER_CHART_MIN_ROW_H);
  const [minVolumeFilterInput, setMinVolumeFilterInput] = useState(() =>
    readClusterChartMinVolumeFilterForSymbol(symbol),
  );
  const minVolumeFilter = useMemo(() => {
    const n = Number(minVolumeFilterInput.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [minVolumeFilterInput]);
  const [visibleColumnCount, setVisibleColumnCount] = useState(24);
  const [tapeClusters, setTapeClusters] = useState<ScalpingOrderbookTradeCluster[]>([]);
  const [tapeW, setTapeW] = useState(readClusterChartTapeW);
  const [tapeEnabled, setTapeEnabled] = useState(readClusterChartTapeEnabled);
  const [icesEnabled, setIcesEnabled] = useState(readClusterChartIcesEnabled);
  const [iceMinVolumeFilterInput, setIceMinVolumeFilterInput] = useState(() =>
    readClusterChartIceMinVolumeFilterForSymbol(symbol),
  );
  const iceMinVolumeFilter = useMemo(
    () => parseClusterChartIceMinVolumeFilter(iceMinVolumeFilterInput),
    [iceMinVolumeFilterInput],
  );
  const icebergPrices = useClusterChartIcebergPrices({
    symbol,
    enabled: icesEnabled,
    minVolume: iceMinVolumeFilter,
  });

  const abortRef = useRef<AbortController | null>(null);
  const loadGenRef = useRef(0);
  const coverageRef = useRef<ClusterChartLoadedCoverage | null>(null);
  const todayFetchInFlightRef = useRef(false);
  const todayQueueRef = useRef(false);
  const todaySeedReadyRef = useRef(false);
  const wsBufferRef = useRef<ClusterChartTrade[]>([]);
  const wsFlushRafRef = useRef<number | null>(null);

  useEffect(() => {
    setMinVolumeFilterInput(readClusterChartMinVolumeFilterForSymbol(symbol));
    setIceMinVolumeFilterInput(readClusterChartIceMinVolumeFilterForSymbol(symbol));
    if (initialBucketMs != null) {
      setBucketMs(normalizeClusterChartBucketMs(initialBucketMs));
      return;
    }
    setBucketMs(readClusterChartBucketMsForSymbol(symbol, CLUSTER_CHART_BUCKET_MS));
  }, [symbol, initialBucketMs]);

  const onMinVolumeFilterInputChange = useCallback(
    (value: string) => {
      setMinVolumeFilterInput(value);
      writeClusterChartMinVolumeFilterForSymbol(symbol, value);
    },
    [symbol],
  );

  const onIceMinVolumeFilterInputChange = useCallback(
    (value: string) => {
      setIceMinVolumeFilterInput(value);
      writeClusterChartIceMinVolumeFilterForSymbol(symbol, value);
    },
    [symbol],
  );

  useEffect(() => {
    try {
      localStorage.setItem(CLUSTER_CHART_TAPE_W_KEY, String(tapeW));
    } catch {
      // ignore
    }
  }, [tapeW]);

  useEffect(() => {
    try {
      localStorage.setItem(CLUSTER_CHART_TAPE_ENABLED_KEY, tapeEnabled ? '1' : '0');
    } catch {
      // ignore
    }
  }, [tapeEnabled]);

  const onTapeWChange = useCallback((next: number) => {
    setTapeW(clampClusterChartTapeW(next, 2000));
  }, []);

  const onTapeEnabledChange = useCallback((enabled: boolean) => {
    setTapeEnabled(enabled);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CLUSTER_CHART_ICES_ENABLED_KEY, icesEnabled ? '1' : '0');
    } catch {
      // ignore
    }
  }, [icesEnabled]);

  const onIcesEnabledChange = useCallback((enabled: boolean) => {
    setIcesEnabled(enabled);
  }, []);

  /** Ширина ленты для layout: 0, если выключена. */
  const effectiveTapeW = tapeEnabled ? tapeW : 0;

  const visualLevelPrices = useScalpingVisualLevelPrices(symbol || undefined);

  const twapByTicker = useChartTwapSettingsStore((s) => s.byTicker);
  const patchTwapSetting = useChartTwapSettingsStore((s) => s.patchTwapSetting);
  const quickHideByTicker = useChartOverlayQuickHideStore((s) => s.byTicker);
  const twapSetting = useMemo(
    () => (symbol ? getChartTwapTickerSetting(twapByTicker, symbol) : null),
    [twapByTicker, symbol],
  );
  const largeTradesEnabled = useMemo(
    () =>
      Boolean(
        symbol &&
          twapSetting &&
          resolveClusterChartLargeTradesEnabled(symbol, twapSetting, quickHideByTicker),
      ),
    [symbol, twapSetting, quickHideByTicker],
  );
  const [serverSizes, setServerSizes] = useState<readonly AlorServerSizeHit[]>(
    () => serverTwapsStore.getSnapshot().sizes,
  );

  useEffect(() => {
    if (!largeTradesEnabled || !symbol) {
      setServerSizes([]);
      return;
    }
    const interest = resolveClusterChartLargeTradeInterest(symbol);
    serverTwapsStore.acquire(interest);
    setServerSizes(serverTwapsStore.getSnapshot().sizes);
    const unsub = serverTwapsStore.subscribe((snap) => {
      setServerSizes(snap.sizes);
    });
    return () => {
      unsub();
      serverTwapsStore.release(interest);
    };
  }, [largeTradesEnabled, symbol]);

  const largeTradeSizes = useMemo(() => {
    if (!largeTradesEnabled || !symbol || !twapSetting) return [];
    const minVolume = twapSetting.largeTradesMinVolume;
    const fromServer = filterSizesForChartTicker(serverSizes, symbol, minVolume);
    const fromTrades = buildClusterChartSizeHitsFromTrades(symbol, trades, minVolume);
    return mergeClusterChartSizeHits(fromServer, fromTrades);
  }, [largeTradesEnabled, symbol, twapSetting, trades, serverSizes]);

  const largeTradeMarkers = useMemo(() => {
    if (!largeTradesEnabled || !symbol || !twapSetting) return [];
    return buildClusterChartLargeTradeMarkers(symbol, largeTradeSizes, twapSetting);
  }, [largeTradesEnabled, symbol, twapSetting, largeTradeSizes]);

  const largeTradeZones = useMemo(() => {
    if (!largeTradesEnabled || !symbol || !twapSetting) return [];
    return buildClusterChartLargeTradeZones(symbol, largeTradeSizes, twapSetting);
  }, [largeTradesEnabled, symbol, twapSetting, largeTradeSizes]);

  const onLargeTradesToggle = useCallback(
    (enabled: boolean) => {
      if (!symbol) return;
      patchTwapSetting(symbol, { showLargeTrades: enabled });
    },
    [symbol, patchTwapSetting],
  );

  useEffect(() => {
    if (!symbol) return;
    let cancelled = false;
    fetchMoexSecurityMinstep(symbol)
      .then((minstep) => {
        if (cancelled) return;
        setPriceTick(minstep != null && minstep > 0 ? minstep : null);
      })
      .catch(() => {
        if (!cancelled) setPriceTick(null);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const tick = useMemo(() => {
    if (priceTick != null && priceTick > 0) return priceTick;
    if (!trades.length) return 1;
    return inferClusterChartTick(trades.map((t) => t.price));
  }, [priceTick, trades]);

  const onToggleVisualLevel = useCallback(
    (price: number) => {
      if (!symbol || !(price > 0)) return;
      const eps = tick > 0 ? tick / 2 : 1e-9;
      const rounded = roundClusterChartPriceToTick(price, tick > 0 ? tick : 1);
      scalpingVisualLevelsApi.toggleLevel(symbol, rounded, eps);
    },
    [symbol, tick],
  );

  const columns: ClusterChartColumn[] = useMemo(() => {
    if (!trades.length || !(tick > 0)) return [];
    return buildClusterChartColumns(trades, {
      tick,
      bucketMs,
      maxColumns: resolveClusterChartMaxColumns(bucketMs),
    });
  }, [trades, tick, bucketMs]);

  const columnsRef = useRef(columns);
  columnsRef.current = columns;

  const resetSession = useCallback(() => {
    abortRef.current?.abort();
    loadGenRef.current += 1;
    coverageRef.current = null;
    todayFetchInFlightRef.current = false;
    todayQueueRef.current = false;
    todaySeedReadyRef.current = false;
    wsBufferRef.current = [];
    if (wsFlushRafRef.current != null) {
      cancelAnimationFrame(wsFlushRafRef.current);
      wsFlushRafRef.current = null;
    }
    setTrades([]);
    setScrollFromEnd(0);
    setCenterPrice(null);
    setError(null);
    setTapeClusters([]);
  }, []);

  const flushWsBuffer = useCallback(() => {
    wsFlushRafRef.current = null;
    const batch = wsBufferRef.current;
    if (!batch.length) return;
    wsBufferRef.current = [];
    setTrades((prev) => mergeClusterChartTrades(prev, batch));
    setTapeClusters((prev) => mergeScalpingOrderbookTradeClusters(prev, batch));
    const coverage = coverageRef.current;
    if (coverage) {
      let toMs = coverage.toMs;
      for (const trade of batch) {
        if (trade.timeMs > toMs) toMs = trade.timeMs;
      }
      coverageRef.current = mergeClusterChartCoverage(coverage, {
        fromMs: coverage.fromMs,
        toMs,
      });
    }
    const last = batch[batch.length - 1];
    if (last) {
      setCenterPrice((prev) => (prev != null && prev > 0 ? prev : last.price));
    }
  }, []);

  const enqueueWsTrade = useCallback(
    (trade: ClusterChartTrade) => {
      wsBufferRef.current.push(trade);
      if (wsFlushRafRef.current != null) return;
      wsFlushRafRef.current = requestAnimationFrame(() => {
        flushWsBuffer();
      });
    },
    [flushWsBuffer],
  );

  const ensureTodayCoverage = useCallback(async () => {
    if (!symbol) return;
    if (todayFetchInFlightRef.current) {
      todayQueueRef.current = true;
      return;
    }

    const nowMs = Date.now();
    const dayStartMs = resolveMoscowDayStartMs(nowMs);
    const needed = resolveClusterChartTodayNeededWindow({
      columns: columnsRef.current,
      scrollFromEnd,
      visibleColumnCount,
      bucketMs,
      nowMs,
      dayStartMs,
    });
    const gaps = resolveClusterChartCoverageGaps(needed, coverageRef.current);
    if (!gaps.length) {
      if (!todaySeedReadyRef.current) {
        todaySeedReadyRef.current = true;
        if (wsBufferRef.current.length) flushWsBuffer();
      }
      return;
    }

    todayFetchInFlightRef.current = true;
    const ac = new AbortController();
    abortRef.current?.abort();
    abortRef.current = ac;
    const gen = loadGenRef.current;
    setLoading(true);
    setError(null);

    try {
      let centerSeeded = false;
      const fetchChunkMs = resolveClusterChartFetchChunkMs(bucketMs);
      for (const gap of gaps) {
        const chunks = splitClusterChartCoverageNewestFirst(gap, fetchChunkMs);
        for (const chunk of chunks) {
          if (ac.signal.aborted || loadGenRef.current !== gen) return;
          const raw = await fetchAlorAlltrades(symbol, {
            fromSec: Math.floor(chunk.fromMs / 1000),
            toSec: Math.ceil(chunk.toMs / 1000),
            descending: false,
            signal: ac.signal,
          });
          if (ac.signal.aborted || loadGenRef.current !== gen) return;
          const mapped: ClusterChartTrade[] = [];
          for (const item of raw) {
            const trade = mapAlorAlltradeToClusterChartTrade(item);
            if (trade) mapped.push(trade);
          }
          setTrades((prev) => mergeClusterChartTrades(prev, mapped));
          setTapeClusters((prev) => mergeScalpingOrderbookTradeClusters(prev, mapped));
          coverageRef.current = mergeClusterChartCoverage(coverageRef.current, chunk);
          if (!centerSeeded && mapped.length) {
            centerSeeded = true;
            const last = mapped.reduce((a, b) => (a.timeMs >= b.timeMs ? a : b));
            setCenterPrice((prev) => (prev != null && prev > 0 ? prev : last.price));
          }
          if (!todaySeedReadyRef.current) {
            todaySeedReadyRef.current = true;
            if (wsBufferRef.current.length) flushWsBuffer();
          }
        }
      }
    } catch (err) {
      if (ac.signal.aborted) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      todayFetchInFlightRef.current = false;
      if (loadGenRef.current === gen) {
        setLoading(false);
        if (!todaySeedReadyRef.current) {
          todaySeedReadyRef.current = true;
          if (wsBufferRef.current.length) flushWsBuffer();
        }
      }
      if (todayQueueRef.current) {
        todayQueueRef.current = false;
        void ensureTodayCoverage();
      }
    }
  }, [symbol, scrollFromEnd, visibleColumnCount, bucketMs, flushWsBuffer]);

  useEffect(() => {
    resetSession();
  }, [symbol]); // eslint-disable-line react-hooks/exhaustive-deps -- сброс только при смене тикера

  useEffect(() => {
    void ensureTodayCoverage();
  }, [ensureTodayCoverage]);

  const bucketMsRef = useRef(bucketMs);
  bucketMsRef.current = bucketMs;

  useEffect(() => {
    if (!symbol) return;
    const sub = subscribeAlorAlltrades(symbol).subscribe({
      next: (item) => {
        const trade = mapAlorAlltradeToClusterChartTrade(item);
        if (!trade) return;
        const coverage = coverageRef.current;
        const padMs = bucketMsRef.current;
        if (coverage && trade.timeMs < coverage.fromMs - padMs) return;
        if (!todaySeedReadyRef.current) {
          wsBufferRef.current.push(trade);
          return;
        }
        enqueueWsTrade(trade);
      },
      error: (err) => {
        console.warn('Кластер-график (SI): ошибка alltrades Alor', err);
      },
    });
    return () => {
      sub.unsubscribe();
      if (wsFlushRafRef.current != null) {
        cancelAnimationFrame(wsFlushRafRef.current);
        wsFlushRafRef.current = null;
      }
    };
  }, [symbol, enqueueWsTrade]);

  const onVisibleWindowChange = useCallback(
    (info: { visibleColumnCount: number; fromMs: number | null; toMs: number | null }) => {
      setVisibleColumnCount(info.visibleColumnCount);
    },
    [],
  );

  useEffect(() => {
    if (centerPrice != null && centerPrice > 0) return;
    if (!columns.length) return;
    const last = columns[columns.length - 1];
    setCenterPrice(last?.close ?? last?.open ?? null);
  }, [columns, centerPrice]);

  const onBucketMsChange = useCallback(
    (next: number) => {
      const normalized = normalizeClusterChartBucketMs(next);
      setBucketMs(normalized);
      writeClusterChartBucketMsForSymbol(symbol, normalized);
    },
    [symbol],
  );

  return {
    bucketMs,
    onBucketMsChange,
    loading,
    error,
    trades,
    columns,
    tick,
    centerPrice,
    setCenterPrice,
    scrollFromEnd,
    setScrollFromEnd,
    colWidth,
    setColWidth,
    priceRowH,
    setPriceRowH,
    minVolumeFilter,
    minVolumeFilterInput,
    setMinVolumeFilterInput: onMinVolumeFilterInputChange,
    tapeClusters,
    tapeW: effectiveTapeW,
    tapeEnabled,
    onTapeWChange,
    onTapeEnabledChange,
    icesEnabled,
    onIcesEnabledChange,
    iceMinVolumeFilterInput,
    setIceMinVolumeFilterInput: onIceMinVolumeFilterInputChange,
    icebergPrices,
    visualLevelPrices,
    onToggleVisualLevel,
    onVisibleWindowChange,
    largeTradeMarkers,
    largeTradeZones,
    largeTradesAvailable: Boolean(symbol && chartTickerSupportsTwap(symbol)),
    largeTradesEnabled: twapSetting?.showLargeTrades === true,
    onLargeTradesToggle,
    refresh: () => {
      resetSession();
      void ensureTodayCoverage();
    },
  };
}
