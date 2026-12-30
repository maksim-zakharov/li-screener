import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types';
import {
  fetchAlorAlltrades,
  subscribeAlorAlltrades,
} from '@/ClusterChart/cluster-chart-alor-data'
import { fetchMoexSecurityMinstep, getSecurity } from '@/ClusterChart/cluster-chart-moex-meta'
import { parseMoexPnlScaleFromSecurity } from '@/ClusterChart/cluster-chart-pnl-scale'
import { getAlorRefreshToken } from '@/api/alor-client'
import { useChartOverlayQuickHideStore } from '@/ClusterChart/deps/components/chart-overlay-quick-hide';
import type { ClusterChartPnlScale } from './cluster-chart-position';
import {
  getChartTwapTickerSetting,
  useChartTwapSettingsStore,
} from '@/ClusterChart/deps/components/chart-twap-settings';
import { chartTickerSupportsTwap } from '@/ClusterChart/deps/components/chart-twap-match';
import { filterSizesForChartTicker } from '@/ClusterChart/deps/components/useChartLargeTradeMarks';
import { mergeScalpingOrderbookTradeClusters } from '@/ClusterChart/deps/Scalping/scalping-orderbook-draw';
import type { ScalpingOrderbookQtyFormat } from '@/ClusterChart/deps/Scalping/scalping-orderbook-draw';
import type { ScalpingOrderbookTradeCluster } from '@/ClusterChart/deps/Scalping/scalping-orderbook-types';
import {
  normalizeClusterChartTapeAggregateMs,
  normalizeClusterChartTapeHideFiltered,
  normalizeClusterChartTapeMinVolumeInput,
  normalizeClusterChartTapeQtyFormat,
  readClusterChartTapeAggregateMs,
  readClusterChartTapeHideFiltered,
  readClusterChartTapeMinVolumeInput,
  readClusterChartTapeQtyFormat,
  writeClusterChartTapeAggregateMs,
  writeClusterChartTapeHideFiltered,
  writeClusterChartTapeMinVolumeInput,
  writeClusterChartTapeQtyFormat,
} from './cluster-chart-tape-settings';
import { serverTwapsStore } from '@/ClusterChart/server-twaps.store';
import {
  scalpingVisualLevelsApi,
  useScalpingVisualLevelPrices,
} from '@/ClusterChart/deps/stores/scalping-visual-levels/scalping-visual-levels.store';
import {
  readClusterChartBucketMsForSymbol,
  writeClusterChartBucketMsForSymbol,
} from './cluster-chart-bucket-ms';
import {
  buildClusterChartColumns,
  clampClusterChartOiH,
  clampClusterChartTwapLanes,
  clampClusterChartVolumeH,
  CLUSTER_CHART_BUCKET_MS,
  CLUSTER_CHART_COL_WIDTH,
  CLUSTER_CHART_OI_H,
  CLUSTER_CHART_TWAP_LANES_DEFAULT,
  CLUSTER_CHART_VOLUME_H,
  normalizeClusterChartBucketMs,
  resolveClusterChartMaxColumns,
  type ClusterChartColumn,
} from './cluster-chart-build';
import {
  clampClusterChartTapeW,
  CLUSTER_CHART_MIN_ROW_H,
  CLUSTER_CHART_TAPE_W,
  inferClusterChartTick,
  roundClusterChartPriceToTick,
} from './cluster-chart-draw';
import {
  buildClusterChartLargeTradeMarkers,
  buildClusterChartLargeTradeZones,
  buildClusterChartSizeHitsFromTrades,
  mergeClusterChartSizeHits,
  resolveClusterChartLargeTradeInterest,
  resolveClusterChartLargeTradesEnabled,
} from './cluster-chart-large-trades';
import { filterIcebergLevelsOutsideInsertions } from './cluster-chart-insertion';
import { mergeClusterChartTradeAndIceMarkers } from './cluster-chart-market-ice';
import type { ClusterChartTrade } from './cluster-chart-types';
import {
  mapAlorAlltradeToClusterChartTrade,
  mergeClusterChartCoverage,
  mergeClusterChartTrades,
  resolveClusterChartChunkCoverageAfterFetch,
  resolveClusterChartCoverageGaps,
  resolveClusterChartFetchChunkMs,
  resolveClusterChartTodayNeededWindow,
  resolveMoscowDayStartMs,
  splitClusterChartCoverageNewestFirst,
  type ClusterChartLoadedCoverage,
} from './cluster-chart-today';
import {
  parseClusterChartIceMinVolumeFilter,
  readClusterChartIceMinVolumeFilterForSymbol,
  readClusterChartMarketIceMinVolumeFilterForSymbol,
  writeClusterChartIceMinVolumeFilterForSymbol,
  writeClusterChartMarketIceMinVolumeFilterForSymbol,
} from './cluster-chart-ice-min-volume-filter';
import {
  readClusterChartMinVolumeFilterForSymbol,
  writeClusterChartMinVolumeFilterForSymbol,
} from './cluster-chart-min-volume-filter';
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
} from './cluster-chart-twap-filter';
import { usesMoexTapeIceDetection } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-tape-ice-detection'
import {
  ClusterChartTapeIceSession,
  filterClusterChartIcebergLevels,
  mapClusterChartIcebergLevelsToMarks,
  useClusterChartIcebergLevels,
} from './use-cluster-chart-icebergs';
import { useClusterChartTwapAndPosition } from './use-cluster-chart-twap-position';
import {
  readClusterChartVolumeColorMode,
  writeClusterChartVolumeColorMode,
} from './cluster-chart-volume-settings';

/** localStorage: ширина ленты принтов, px. */
const CLUSTER_CHART_TAPE_W_KEY = 'cluster-chart-tape-w';

/** localStorage: лента принтов вкл/выкл. */
const CLUSTER_CHART_TAPE_ENABLED_KEY = 'cluster-chart-tape-enabled';

/** localStorage: док позиций вкл/выкл. */
const CLUSTER_CHART_POSITIONS_ENABLED_KEY = 'cluster-chart-positions-enabled';

/** localStorage: таймлайн (тайминг) вкл/выкл. */
const CLUSTER_CHART_TIMING_ENABLED_KEY = 'cluster-chart-timing-enabled';

/** localStorage: подсветка айсбергов вкл/выкл. */
const CLUSTER_CHART_ICES_ENABLED_KEY = 'cluster-chart-ices-enabled';

/** localStorage: айс по рынку вкл/выкл. */
const CLUSTER_CHART_MARKET_ICES_ENABLED_KEY = 'cluster-chart-market-ices-enabled';

/** localStorage: число дорожек TWAP. */
const CLUSTER_CHART_TWAP_LANES_KEY = 'cluster-chart-twap-lanes';

/** localStorage: высота панели Vol, px. */
const CLUSTER_CHART_VOLUME_H_KEY = 'cluster-chart-volume-h';

/** localStorage: высота панели OI, px. */
const CLUSTER_CHART_OI_H_KEY = 'cluster-chart-oi-h';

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
 * Читает флаг «лента принтов включена» (по умолчанию false).
 */
function readClusterChartTapeEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_TAPE_ENABLED_KEY);
    if (raw == null) return false;
    return raw !== '0' && raw !== 'false';
  } catch {
    return false;
  }
}

/**
 * Читает флаг «позиции» (по умолчанию false).
 */
function readClusterChartPositionsEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_POSITIONS_ENABLED_KEY);
    if (raw == null) return false;
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

/**
 * Читает флаг «тайминг» (по умолчанию false).
 */
function readClusterChartTimingEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_TIMING_ENABLED_KEY);
    if (raw == null) return false;
    return raw === '1' || raw === 'true';
  } catch {
    return false;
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

/**
 * Читает флаг «айс по рынку» (по умолчанию false).
 */
function readClusterChartMarketIcesEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_MARKET_ICES_ENABLED_KEY);
    if (raw == null) return false;
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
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
 * Читает высоту панели Vol.
 */
function readClusterChartVolumeH(): number {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_VOLUME_H_KEY);
    if (raw == null) return CLUSTER_CHART_VOLUME_H;
    const n = Number(raw);
    return Number.isFinite(n) ? clampClusterChartVolumeH(n) : CLUSTER_CHART_VOLUME_H;
  } catch {
    return CLUSTER_CHART_VOLUME_H;
  }
}

/**
 * Читает высоту панели OI.
 */
function readClusterChartOiH(): number {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_OI_H_KEY);
    if (raw == null) return CLUSTER_CHART_OI_H;
    const n = Number(raw);
    return Number.isFinite(n) ? clampClusterChartOiH(n) : CLUSTER_CHART_OI_H;
  } catch {
    return CLUSTER_CHART_OI_H;
  }
}

export interface UseClusterChartLiveSessionParams {
  /** Тикер MOEX */
  symbol: string
  /** Начальный ТФ, мс */
  initialBucketMs?: number
}

/**
 * Live-сессия кластерного графика (сегодня): REST alltrades + WS + large trades.
 */
export function useClusterChartLiveSession(params: UseClusterChartLiveSessionParams) {
  const { symbol, initialBucketMs } = params
  const hasAlorToken = Boolean(getAlorRefreshToken())

  const [bucketMs, setBucketMs] = useState(() =>
    normalizeClusterChartBucketMs(
      initialBucketMs ?? readClusterChartBucketMsForSymbol(symbol, CLUSTER_CHART_BUCKET_MS),
    ),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trades, setTrades] = useState<ClusterChartTrade[]>([]);
  const tradesRef = useRef(trades);
  tradesRef.current = trades;
  const [priceTick, setPriceTick] = useState<number | null>(null);
  const [pnlScale, setPnlScale] = useState<ClusterChartPnlScale | null>(null);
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
  const [tapeAggregateMs, setTapeAggregateMs] = useState(readClusterChartTapeAggregateMs);
  const tapeAggregateMsRef = useRef(tapeAggregateMs);
  tapeAggregateMsRef.current = tapeAggregateMs;
  const [tapeQtyFormat, setTapeQtyFormat] = useState(readClusterChartTapeQtyFormat);
  const [tapeMinVolumeFilterInput, setTapeMinVolumeFilterInput] = useState(
    readClusterChartTapeMinVolumeInput,
  );
  const tapeMinVolumeFilter = useMemo(() => {
    const n = Number(tapeMinVolumeFilterInput.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [tapeMinVolumeFilterInput]);
  const [tapeHideFilteredTicks, setTapeHideFilteredTicks] = useState(
    readClusterChartTapeHideFiltered,
  );
  const [positionsEnabled, setPositionsEnabled] = useState(readClusterChartPositionsEnabled);
  const [timingEnabled, setTimingEnabled] = useState(readClusterChartTimingEnabled);
  const [icesEnabled, setIcesEnabled] = useState(readClusterChartIcesEnabled);
  const [iceMinVolumeFilterInput, setIceMinVolumeFilterInput] = useState(() =>
    readClusterChartIceMinVolumeFilterForSymbol(symbol),
  );
  const iceMinVolumeFilter = useMemo(
    () => parseClusterChartIceMinVolumeFilter(iceMinVolumeFilterInput),
    [iceMinVolumeFilterInput],
  );
  const [marketIcesEnabled, setMarketIcesEnabled] = useState(readClusterChartMarketIcesEnabled);
  const [marketIceMinVolumeFilterInput, setMarketIceMinVolumeFilterInput] = useState(() =>
    readClusterChartMarketIceMinVolumeFilterForSymbol(symbol),
  );
  const marketIceMinVolumeFilter = useMemo(
    () => parseClusterChartIceMinVolumeFilter(marketIceMinVolumeFilterInput),
    [marketIceMinVolumeFilterInput],
  );
  const [twapMinVolumePerMinInput, setTwapMinVolumePerMinInput] = useState(() =>
    readClusterChartTwapMinVolumePerMinForSymbol(symbol),
  );
  const twapMinVolumePerMin = useMemo(
    () => parseClusterChartTwapMinVolumePerMin(twapMinVolumePerMinInput),
    [twapMinVolumePerMinInput],
  );
  const [twapMinIntervalSecInput, setTwapMinIntervalSecInput] = useState(() =>
    readClusterChartTwapMinIntervalSecForSymbol(symbol),
  );
  const twapMinIntervalSec = useMemo(
    () => parseClusterChartTwapMinIntervalSec(twapMinIntervalSecInput),
    [twapMinIntervalSecInput],
  );
  const [twapMaxIntervalSecInput, setTwapMaxIntervalSecInput] = useState(() =>
    readClusterChartTwapMaxIntervalSecForSymbol(symbol),
  );
  const twapMaxIntervalSec = useMemo(
    () => parseClusterChartTwapMaxIntervalSec(twapMaxIntervalSecInput),
    [twapMaxIntervalSecInput],
  );
  const [twapLanes, setTwapLanes] = useState(readClusterChartTwapLanes);
  const [volumePanelH, setVolumePanelH] = useState(readClusterChartVolumeH);
  const [volumeColorMode, setVolumeColorMode] = useState(readClusterChartVolumeColorMode);
  const [oiPanelH, setOiPanelH] = useState(readClusterChartOiH);
  /** Book-ice (не tape): sticky уровни с side/volume — SI и т.п. (иначе клик без тултипа). */
  const bookIcebergLevelsRaw = useClusterChartIcebergLevels({
    symbol,
    enabled: icesEnabled && !usesMoexTapeIceDetection(symbol),
  })
  const bookIcebergLevels = useMemo(
    () =>
      icesEnabled && !usesMoexTapeIceDetection(symbol)
        ? filterClusterChartIcebergLevels(bookIcebergLevelsRaw, iceMinVolumeFilter)
        : [],
    [icesEnabled, symbol, bookIcebergLevelsRaw, iceMinVolumeFilter],
  )

  const tapeIceSessionRef = useRef(new ClusterChartTapeIceSession());

  /** Tape-ice по сделкам дня: эпизоды с from/to (после проедания заливка не тянется). */
  const tapeIcebergLevels = useMemo(() => {
    if (!icesEnabled || !usesMoexTapeIceDetection(symbol) || !trades.length) {
      tapeIceSessionRef.current.reset();
      return [];
    }
    tapeIceSessionRef.current.sync(symbol, trades);
    return filterClusterChartIcebergLevels(tapeIceSessionRef.current.levels(), iceMinVolumeFilter);
  }, [icesEnabled, symbol, trades, iceMinVolumeFilter]);

  const abortRef = useRef<AbortController | null>(null);
  const loadGenRef = useRef(0);
  const coverageRef = useRef<ClusterChartLoadedCoverage | null>(null);
  const todayFetchInFlightRef = useRef(false);
  const todayQueueRef = useRef(false);
  const todaySeedReadyRef = useRef(false);
  const wsBufferRef = useRef<ClusterChartTrade[]>([]);
  const wsFlushRafRef = useRef<number | null>(null);
  const scrollFromEndRef = useRef(scrollFromEnd);
  const visibleColumnCountRef = useRef(visibleColumnCount);
  scrollFromEndRef.current = scrollFromEnd;
  visibleColumnCountRef.current = visibleColumnCount;

  useEffect(() => {
    setMinVolumeFilterInput(readClusterChartMinVolumeFilterForSymbol(symbol));
    setIceMinVolumeFilterInput(readClusterChartIceMinVolumeFilterForSymbol(symbol));
    setMarketIceMinVolumeFilterInput(readClusterChartMarketIceMinVolumeFilterForSymbol(symbol));
    setTwapMinVolumePerMinInput(readClusterChartTwapMinVolumePerMinForSymbol(symbol));
    setTwapMinIntervalSecInput(readClusterChartTwapMinIntervalSecForSymbol(symbol));
    setTwapMaxIntervalSecInput(readClusterChartTwapMaxIntervalSecForSymbol(symbol));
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

  const onMarketIceMinVolumeFilterInputChange = useCallback(
    (value: string) => {
      setMarketIceMinVolumeFilterInput(value);
      writeClusterChartMarketIceMinVolumeFilterForSymbol(symbol, value);
    },
    [symbol],
  );

  const onTwapMinVolumePerMinInputChange = useCallback(
    (value: string) => {
      setTwapMinVolumePerMinInput(value);
      writeClusterChartTwapMinVolumePerMinForSymbol(symbol, value);
    },
    [symbol],
  );

  const onTwapMinIntervalSecInputChange = useCallback(
    (value: string) => {
      setTwapMinIntervalSecInput(value);
      writeClusterChartTwapMinIntervalSecForSymbol(symbol, value);
    },
    [symbol],
  );

  const onTwapMaxIntervalSecInputChange = useCallback(
    (value: string) => {
      setTwapMaxIntervalSecInput(value);
      writeClusterChartTwapMaxIntervalSecForSymbol(symbol, value);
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

  useEffect(() => {
    try {
      localStorage.setItem(
        CLUSTER_CHART_POSITIONS_ENABLED_KEY,
        positionsEnabled ? '1' : '0',
      );
    } catch {
      // ignore
    }
  }, [positionsEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(CLUSTER_CHART_TIMING_ENABLED_KEY, timingEnabled ? '1' : '0');
    } catch {
      // ignore
    }
  }, [timingEnabled]);

  const onTapeWChange = useCallback((next: number) => {
    setTapeW(clampClusterChartTapeW(next, 2000));
  }, []);

  const onTapeEnabledChange = useCallback((enabled: boolean) => {
    setTapeEnabled(enabled);
  }, []);

  const onTapeAggregateMsChange = useCallback((value: number) => {
    const next = normalizeClusterChartTapeAggregateMs(value);
    setTapeAggregateMs(next);
    writeClusterChartTapeAggregateMs(next);
  }, []);

  const onTapeQtyFormatChange = useCallback((value: ScalpingOrderbookQtyFormat) => {
    const next = normalizeClusterChartTapeQtyFormat(value);
    setTapeQtyFormat(next);
    writeClusterChartTapeQtyFormat(next);
  }, []);

  const onTapeMinVolumeFilterInputChange = useCallback((value: string) => {
    const next = normalizeClusterChartTapeMinVolumeInput(value);
    setTapeMinVolumeFilterInput(next);
    writeClusterChartTapeMinVolumeInput(next);
  }, []);

  const onTapeHideFilteredTicksChange = useCallback((hide: boolean) => {
    const next = normalizeClusterChartTapeHideFiltered(hide);
    setTapeHideFilteredTicks(next);
    writeClusterChartTapeHideFiltered(next);
  }, []);

  const onPositionsEnabledChange = useCallback((enabled: boolean) => {
    setPositionsEnabled(enabled);
  }, []);

  const onTimingEnabledChange = useCallback((enabled: boolean) => {
    setTimingEnabled(enabled);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CLUSTER_CHART_ICES_ENABLED_KEY, icesEnabled ? '1' : '0');
    } catch {
      // ignore
    }
  }, [icesEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(
        CLUSTER_CHART_MARKET_ICES_ENABLED_KEY,
        marketIcesEnabled ? '1' : '0',
      );
    } catch {
      // ignore
    }
  }, [marketIcesEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(CLUSTER_CHART_TWAP_LANES_KEY, String(twapLanes));
    } catch {
      // ignore
    }
  }, [twapLanes]);

  useEffect(() => {
    try {
      localStorage.setItem(CLUSTER_CHART_VOLUME_H_KEY, String(volumePanelH));
    } catch {
      // ignore
    }
  }, [volumePanelH]);

  useEffect(() => {
    writeClusterChartVolumeColorMode(volumeColorMode);
  }, [volumeColorMode]);

  useEffect(() => {
    try {
      localStorage.setItem(CLUSTER_CHART_OI_H_KEY, String(oiPanelH));
    } catch {
      // ignore
    }
  }, [oiPanelH]);

  const onIcesEnabledChange = useCallback((enabled: boolean) => {
    setIcesEnabled(enabled);
  }, []);

  const onMarketIcesEnabledChange = useCallback((enabled: boolean) => {
    setMarketIcesEnabled(enabled);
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
      setServerSizes([])
      return
    }
    const interest = resolveClusterChartLargeTradeInterest(symbol)
    serverTwapsStore.acquire(interest)
    setServerSizes(serverTwapsStore.getSnapshot().sizes)
    const unsub = serverTwapsStore.subscribe(() => {
      setServerSizes(serverTwapsStore.getSnapshot().sizes)
    })
    return () => {
      unsub()
      serverTwapsStore.release(interest)
    }
  }, [largeTradesEnabled, symbol])

  const largeTradeSizes = useMemo(() => {
    if (!largeTradesEnabled || !symbol || !twapSetting) return [];
    const minVolume = twapSetting.largeTradesMinVolume;
    const fromServer = filterSizesForChartTicker(serverSizes, symbol, minVolume);
    const fromTrades = buildClusterChartSizeHitsFromTrades(symbol, trades, minVolume);
    return mergeClusterChartSizeHits(fromServer, fromTrades);
  }, [largeTradesEnabled, symbol, twapSetting, trades, serverSizes]);

  const largeTradeMarkers = useMemo(() => {
    if (!largeTradesEnabled || !symbol || !twapSetting) return [];
    return buildClusterChartLargeTradeMarkers(symbol, largeTradeSizes, twapSetting, bucketMs);
  }, [largeTradesEnabled, symbol, twapSetting, largeTradeSizes, bucketMs]);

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
    let cancelled = false;
    setPriceTick(null);
    setPnlScale(null);
    const ticker = symbol.trim();
    if (!ticker) return;

    /** SI/GOLD: без pricestep — ₽/шаг = minstep; CNYRUB (<0.1) — ждём полный Security. */
    const scaleFromMinstep = (minstep: number | null): ClusterChartPnlScale | null => {
      if (minstep == null || !(minstep > 0)) return null;
      if (minstep >= 0.1) return { priceStep: minstep, stepPrice: minstep };
      return null;
    };

    const applyScale = (scale: ClusterChartPnlScale | null, minstepFallback: number | null) => {
      if (cancelled) return;
      const resolved = scale ?? scaleFromMinstep(minstepFallback);
      setPnlScale(resolved);
      setPriceTick(resolved?.priceStep ?? minstepFallback);
    };

    void getSecurity(ticker)
      .then((row: unknown) => {
        const raw =
          Array.isArray(row) && row.length > 0
            ? (row[0] as Record<string, unknown>)
            : typeof row === 'object' && row != null
              ? (row as Record<string, unknown>)
              : null;
        const scale = parseMoexPnlScaleFromSecurity(raw);
        if (scale) {
          applyScale(scale, scale.priceStep);
          return;
        }
        return fetchMoexSecurityMinstep(ticker).then((minstep) => {
          applyScale(null, minstep);
        });
      })
      .catch(() =>
        fetchMoexSecurityMinstep(ticker).then((minstep) => {
          applyScale(null, minstep);
        }),
      );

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

  const {
    twapPatterns,
    marketIcebergLevels,
    marketIceMarkers,
    positionSegments,
    positionRow,
  } = useClusterChartTwapAndPosition({
    symbol,
    trades,
    marketIcesEnabled,
    marketIceMinVolume: marketIceMinVolumeFilter,
    tick,
    pnlScale,
    largeTradeSizes,
  });

  /** Границы дня для таймлайна позиции (встроенный док). */
  const positionDayBounds = useMemo(() => {
    let tradeMax = 0;
    for (const t of trades) {
      if (t.timeMs > tradeMax) tradeMax = t.timeMs;
    }
    const fromMs = resolveMoscowDayStartMs(Date.now());
    const toMs = Math.max(Date.now(), tradeMax > 0 ? tradeMax : fromMs) + 1_000;
    return { fromMs, toMs };
  }, [trades]);

  const icebergMarks = useMemo(() => {
    const insertions = marketIcebergLevels
      .filter((level) => level.source === 'insertion')
      .map((level) => ({
        stopPrice: level.price,
        iceSide: (level.side === 'ask' ? 'ask' : 'bid') as 'ask' | 'bid',
        fromMs: level.fromMs ?? 0,
        toMs: level.toMs ?? 0,
      }));
    const overlapEps = tick > 0 ? tick : 1e-9;
    const bookAndTape = filterIcebergLevelsOutsideInsertions(
      [...bookIcebergLevels, ...tapeIcebergLevels],
      insertions,
      { priceEps: overlapEps },
    );
    const marketVisible = marketIcebergLevels.filter((level) => {
      if (level.source !== 'tape') return true;
      return !bookAndTape.some(
        (ice) =>
          ice.side === level.side &&
          Math.abs(ice.price - level.price) <= overlapEps &&
          (ice.fromMs ?? 0) <= (level.toMs ?? 0) &&
          (ice.toMs ?? 0) >= (level.fromMs ?? 0),
      );
    });
    return mapClusterChartIcebergLevelsToMarks([...bookAndTape, ...marketVisible]);
  }, [bookIcebergLevels, tapeIcebergLevels, marketIcebergLevels, tick]);

  const icebergPrices = useMemo(
    () => icebergMarks.map((mark) => mark.price),
    [icebergMarks],
  );

  const sizeAndIceMarkers = useMemo(
    () => mergeClusterChartTradeAndIceMarkers(largeTradeMarkers, marketIceMarkers),
    [largeTradeMarkers, marketIceMarkers],
  );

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
    setLoading(false);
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
    setTapeClusters((prev) =>
      mergeScalpingOrderbookTradeClusters(prev, batch, tapeAggregateMsRef.current),
    );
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
    if (!symbol) return
    if (!hasAlorToken) {
      setLoading(false)
      setError('Нет токена Alor в Настройках')
      return
    }
    if (todayFetchInFlightRef.current) {
      todayQueueRef.current = true;
      return;
    }

    const nowMs = Date.now();
    const dayStartMs = resolveMoscowDayStartMs(nowMs);
    const needed = resolveClusterChartTodayNeededWindow({
      columns: columnsRef.current,
      scrollFromEnd: scrollFromEndRef.current,
      visibleColumnCount: visibleColumnCountRef.current,
      bucketMs,
      nowMs,
      dayStartMs,
    });
    const gaps = resolveClusterChartCoverageGaps(needed, coverageRef.current);
    if (!gaps.length) {
      setLoading(false);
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

    const historyBuffer: ClusterChartTrade[][] = [];
    try {
      let centerSeeded = false;
      /** Первый непустой чанк показываем сразу; остальные копим и вливаем одним merge. */
      let shownSeedEdge = tradesRef.current.length > 0;
      const fetchChunkMs = resolveClusterChartFetchChunkMs(bucketMs);
      for (const gap of gaps) {
        const chunks = splitClusterChartCoverageNewestFirst(gap, fetchChunkMs);
        for (const chunk of chunks) {
          if (ac.signal.aborted || loadGenRef.current !== gen) return;
          const truncatedOut = { value: false }
          const raw = await fetchAlorAlltrades(symbol, {
            fromSec: Math.floor(chunk.fromMs / 1000),
            toSec: Math.ceil(chunk.toMs / 1000),
            descending: false,
            signal: ac.signal,
            truncatedOut,
          })
          if (ac.signal.aborted || loadGenRef.current !== gen) return;
          const mapped: ClusterChartTrade[] = [];
          for (const item of raw) {
            const trade = mapAlorAlltradeToClusterChartTrade(item);
            if (trade) mapped.push(trade);
          }
          if (!shownSeedEdge) {
            setTrades((prev) => mergeClusterChartTrades(prev, mapped));
            setTapeClusters((prev) =>
              mergeScalpingOrderbookTradeClusters(prev, mapped, tapeAggregateMsRef.current),
            );
            if (mapped.length) shownSeedEdge = true;
          } else if (mapped.length) {
            historyBuffer.push(mapped);
          }
          const covered = resolveClusterChartChunkCoverageAfterFetch({
            chunk,
            trades: mapped,
            truncated: truncatedOut.value,
            descending: false,
          });
          coverageRef.current = mergeClusterChartCoverage(coverageRef.current, covered);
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
        if (historyBuffer.length) {
          const buffered: ClusterChartTrade[] = [];
          for (const chunk of historyBuffer) {
            for (const trade of chunk) buffered.push(trade);
          }
          setTrades((prev) => mergeClusterChartTrades(prev, buffered));
          setTapeClusters((prev) =>
            mergeScalpingOrderbookTradeClusters(prev, buffered, tapeAggregateMsRef.current),
          );
        }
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
  }, [symbol, hasAlorToken, bucketMs, flushWsBuffer])

  useEffect(() => {
    resetSession()
  }, [symbol]) // eslint-disable-line react-hooks/exhaustive-deps -- сброс только при смене тикера

  // scroll/visible читаются из ref внутри ensure — в deps только чтобы дернуть догрузку при пане.
  useEffect(() => {
    void ensureTodayCoverage()
  }, [scrollFromEnd, visibleColumnCount, ensureTodayCoverage])

  const bucketMsRef = useRef(bucketMs)
  bucketMsRef.current = bucketMs

  useEffect(() => {
    if (!symbol || !hasAlorToken) return
    const sub = subscribeAlorAlltrades(symbol).subscribe({
      next: (item) => {
        const trade = mapAlorAlltradeToClusterChartTrade(item)
        if (!trade) return
        const coverage = coverageRef.current
        const padMs = bucketMsRef.current
        if (coverage && trade.timeMs < coverage.fromMs - padMs) return
        if (!todaySeedReadyRef.current) {
          wsBufferRef.current.push(trade)
          return
        }
        enqueueWsTrade(trade)
      },
      error: (err) => {
        console.warn('Кластер-график: ошибка alltrades Alor', err)
      },
    })
    return () => {
      sub.unsubscribe()
      if (wsFlushRafRef.current != null) {
        cancelAnimationFrame(wsFlushRafRef.current)
        wsFlushRafRef.current = null
      }
    }
  }, [symbol, hasAlorToken, enqueueWsTrade])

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

  // Пересборка ленты при смене окна агрегации (как в скальперском стакане).
  useEffect(() => {
    setTapeClusters(
      mergeScalpingOrderbookTradeClusters([], tradesRef.current, tapeAggregateMs),
    );
  }, [tapeAggregateMs]);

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
    tapeAggregateMs,
    tapeQtyFormat,
    tapeMinVolumeFilter,
    tapeMinVolumeFilterInput,
    tapeHideFilteredTicks,
    onTapeWChange,
    onTapeEnabledChange,
    onTapeAggregateMsChange,
    onTapeQtyFormatChange,
    onTapeMinVolumeFilterInputChange,
    onTapeHideFilteredTicksChange,
    positionsEnabled,
    onPositionsEnabledChange,
    timingEnabled,
    onTimingEnabledChange,
    icesEnabled,
    onIcesEnabledChange,
    iceMinVolumeFilterInput,
    setIceMinVolumeFilterInput: onIceMinVolumeFilterInputChange,
    marketIcesEnabled,
    onMarketIcesEnabledChange,
    marketIceMinVolumeFilterInput,
    setMarketIceMinVolumeFilterInput: onMarketIceMinVolumeFilterInputChange,
    icebergPrices,
    icebergMarks,
    twapPatterns,
    twapMinVolumePerMinInput,
    onTwapMinVolumePerMinInputChange,
    twapMinVolumePerMin,
    twapMinIntervalSecInput,
    onTwapMinIntervalSecInputChange,
    twapMinIntervalSec,
    twapMaxIntervalSecInput,
    onTwapMaxIntervalSecInputChange,
    twapMaxIntervalSec,
    twapLanes,
    onTwapLanesChange: setTwapLanes,
    volumePanelH,
    onVolumePanelHChange: setVolumePanelH,
    volumeColorMode,
    onVolumeColorModeChange: setVolumeColorMode,
    oiPanelH,
    onOiPanelHChange: setOiPanelH,
    positionSegments,
    positionRow,
    symbol,
    trades,
    marketIcebergLevels,
    largeTradeSizes,
    positionDayFromMs: positionDayBounds.fromMs,
    positionDayToMs: positionDayBounds.toMs,
    pnlScale,
    visualLevelPrices,
    onToggleVisualLevel,
    onVisibleWindowChange,
    largeTradeMarkers: sizeAndIceMarkers,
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
