// @ts-nocheck
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getOiServiceToken,
  OI_SERVICE_TOKEN_CHANGED_EVENT,
} from '../../api/oi-service';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, ChevronLeft, ChevronRight, Dices, Layers, Sparkles } from 'lucide-react';
import { Button } from '@max89701/react-bybit-uikit/button';
import { DatePicker } from '@max89701/react-bybit-uikit/DatePicker';
import { Label } from '@max89701/react-bybit-uikit/label';
import { SearchSelect } from '@max89701/react-bybit-uikit/search-select';
import { useLazyGetOiHistoryQuery } from '../../api/algopack.api';
import { MoexDetectionSettingsDialog } from '../ScalpingMoex/MoexDetectionSettingsDialog';
import {
  getMoexDetectionTickerSettings,
  loadMoexDetectionSettingsMap,
  upsertMoexDetectionTickerSettings,
  type MoexDetectionTickerSettings,
} from '../ScalpingMoex/moex-detection-settings';
import {
  ensureReplayApiBaseUrl,
  fetchReplayDayStats,
  fetchReplayDays,
  fetchReplayDetections,
  fetchReplayEventsPages,
  fetchReplayOrderbookFrames,
  postReplayDetectionsBackfill,
  REPLAY_ORDERBOOK_FRAMES_AFTER,
  REPLAY_ORDERBOOK_FRAMES_BEFORE,
  fetchReplaySymbols,
  type ReplayDayAvailability,
  type ReplaySymbolInfo,
  type ReplayTimelineEvent,
} from './replay-api';
import {
  mapStoredDetectionsToReplayResult,
  storedDetectionsHaveKinds,
} from './replay-stored-detections';
import { ReplayPlayer } from './replay-player';
import {
  buildReplayCoverageSegments,
  dayBoundsLocal,
  formatReplayDayString,
  parseReplayDayString,
  resolveReplayLoadWindow,
  type ReplayCoverageSegment,
} from './replay-coverage';
import {
  appendReplayLoadStreamPage,
  createReplayLoadDayBuffer,
} from './replay-load-buffer';
import {
  appendOrderbookCoverage,
  orderbookAheadBufferedMs,
  orderbookNeedsSeekFetch,
  REPLAY_ORDERBOOK_PREFETCH_WHEN_REMAINING_MS,
  sliceReplayOrderbookTradesWindow,
} from './replay-orderbook-window';
import { isUsableReplayOrderbookEvent, type ReplaySpeed } from './replay-map';
import {
  fetchReplayHistoryWarmupCandles,
  mergeReplayCandlesWithHistory,
} from './replay-history-candles';
import {
  countScalpingOrderbookPriceDecimals,
  inferScalpingOrderbookFillTick,
  roundScalpingOrderbookPriceToTick,
} from '../Scalping/scalping-orderbook-draw';
import { fetchMoexSecurityMinstep } from '../ScalpingMoex/moex-securities-search';
import { parseMoexPnlScaleFromSecurity } from '../BacktestingTest3Page/backtesting-test3-position-planner';
import { getSecurity } from '../../utils';
import { useDataService } from '../../api/market-clients';
import {
  formatReplayDetectionsComputePhase,
  getReplayDetectionVisibility,
  loadReplayDetectionVisibilityMap,
  upsertReplayDetectionVisibility,
  type ReplayDetectionKind,
  type ReplayDetectionVisibilityMap,
  type ReplayDetectionsResult,
} from './replay-detections';
import { detectReplayDetectionsInWorker } from './replay-detections-worker-client';
import { collectReplayAlgoTrades } from './replay-algos';
import {
  isReplayCnyTransferSymbol,
  loadReplayCnyTwapTransfers,
} from './replay-twap-transfers';
import {
  advanceReplayAlgoRealtime,
  createReplayAlgoRealtimeEngine,
  loadReplayTwapDetectionMode,
  saveReplayTwapDetectionMode,
  type ReplayAlgoRealtimeEngine,
  type ReplayTwapDetectionMode,
} from './replay-algo-realtime';
import {
  advanceReplayIceV2,
  buildReplayIceV2ChartSegments,
  createReplayIceV2RealtimeEngine,
  mapStoredDetectionsToReplayIceV2Levels,
  projectStoredReplayIceV2,
  resolveReplayIceMinVolume,
  type ReplayIceV2Level,
  type ReplayIceV2RealtimeEngine,
} from './replay-ice-v2';
import {
  advanceReplayTapeIce,
  createReplayTapeIceRealtimeEngine,
  usesReplayTapeIce,
  type ReplayTapeIceRealtimeEngine,
} from './replay-tape-ice';
import { moexTapeIceMinVolume } from '../ScalpingMoex/detection/moex-tape-ice-detection';
import {
  advanceReplayDensityZones,
  buildReplayDensityZonePaintModels,
  createReplayDensityZoneRealtimeEngine,
  replayTickerSupportsDensityZones,
  resolveReplayDensityZoneMinVolume,
  type ReplayDensityZoneRealtimeEngine,
} from './replay-density-zones';
import {
  getChartDensityZoneSetting,
  normalizeChartDensityZoneTickerKey,
  useChartDensityZoneSettingsStore,
} from '../../components/TWChart/modules/chart-density-zone-settings/chart-density-zone-settings';
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import type { UTCTimestamp } from 'lightweight-charts';
import { ReplayOrderbookCanvas, type ReplayOrderbookCanvasHandle } from './ReplayOrderbookCanvas';
import { ReplayTimelineBar, type ReplayTimelineBarHandle } from './ReplayTimelineBar';
import {
  ReplayTradesChart,
  type ReplayChartDrawingTool,
  type ReplayTradesChartHandle,
} from './ReplayTradesChart';
import { ReplayChartToolbar } from './ReplayChartToolbar';
import {
  ReplayClusterChart,
  type ReplayClusterChartHandle,
} from './ReplayClusterChart';
import { saveReplayChartMode } from './replay-chart-mode';
import { ReplayRoundLevelsDialog } from './ReplayRoundLevelsDialog';
import { ReplayTrendlinesDialog } from './ReplayTrendlinesDialog';
import { ReplayAtrDialog } from './ReplayAtrDialog';
import { useReplayTrendlineContCandles } from './useReplayTrendlineContCandles';
import { resolveTrendlineContInstrumentParams } from './replay-strategy-trendline-cont';
import {
  getChartAtrTickerSetting,
  useChartAtrSettingsStore,
} from '../../components/TWChart/modules/chart-atr-settings/chart-atr-settings';
import {
  getChartTechAnalysisSetting,
  useChartTechAnalysisSettingsStore,
} from '../../components/TWChart/modules/chart-tech-analysis-settings/chart-tech-analysis-settings';
import {
  getRoundLevelsSetting,
  isRoundLevelsSettingActive,
  useRoundLevelsSettingsStore,
} from '../../components/round-levels-settings';
import { getChartIceSetting, useChartIceSettingsStore } from '../../components/TWChart/modules/chart-ice-settings/chart-ice-settings';
import { isReplayAutoTrendlinesEnabled } from './useReplayAutoTrendlines';
import {
  advanceReplayStrategyEngine,
  buildReplayStrategyChartMarkers,
  isSiIceStrategyId,
  collectReplayStrategyPrints,
  configureReplayTrendlineCont,
  createReplayStrategyEngine,
  emptyReplayStrategySnapshot,
  isTrendlineContStrategyId,
  loadReplayStrategyId,
  saveReplayStrategyId,
  type ReplayMoexPnlScale,
  type ReplayStrategyEngine,
  type ReplayStrategyId,
  type ReplayStrategySnapshot,
} from './replay-strategy-engine';
import {
  cancelReplayVirtualLimitOrder,
  clearReplayVirtualTradePlacements,
  collectReplayVirtualTrades,
  createReplayVirtualTradeEngine,
  emptyReplayVirtualTradeSnapshot,
  flattenReplayVirtualSession,
  isReplayVirtualDrawdownBreached,
  moveReplayVirtualLimitOrder,
  placeReplayVirtualOrder,
  rebuildReplayVirtualTradeSnapshot,
  replayVirtualDayPnlRub,
  resolveReplayVirtualClickAction,
  resolveReplayVirtualMarkPrice,
  type ReplayVirtualTradeEngine,
  type ReplayVirtualTradeSnapshot,
} from './replay-virtual-trade';
import {
  loadReplayQuickVolumeState,
  resolveReplayQuickVolume,
} from './replay-quick-volume';
import { mapImbalanceZonesToBoxes } from './replay-strategy-imbalance';
import { mapSiIceZonesToBoxes } from './replay-strategy-si-ice';
import type { ScalpingOrderbookLadderSide } from '../Scalping/scalping-orderbook-draw';
import { replaySessionStore } from './replay-session.store';
import { useReplaySessionStore } from './use-replay-session-store';
import {
  buildReplayOrderbookTradeOverlays,
  ReplaySessionAtrBadge,
  ReplaySessionAutoTrendlinesBridge,
  ReplaySessionTwapBadges,
  ReplaySessionDetectionsSlot,
  ReplaySessionStatusLine,
  ReplaySessionStrategySlot,
  ReplaySessionTransport,
  ReplaySessionVirtualTradeSlot,
} from './ReplaySessionChrome';

import {
  createReplayCandleCursor,
  syncReplayCandleCursor,
  REPLAY_CHART_DEFAULT_TIMEFRAME_SEC,
  REPLAY_CHART_TIMEFRAMES,
  type ReplayChartTimeframeSec,
  type ReplayTradeCandle,
} from './replay-trades-candles';
import { collectReplayVolumeProfileTrades, type ReplayVolumeProfileTrade } from './replay-volume-profile';
import {
  mapAlgopackOiHistoryToReplaySeries,
  replaySymbolSupportsOpenInterest,
  type ReplayOiChartSeries,
} from './replay-oi';

/** Стабильные пустые props — график/таймлайн наполняются imperative API. */
const EMPTY_CANDLES: readonly ReplayTradeCandle[] = [];
const EMPTY_ALGOS: readonly MoexAlgoPattern[] = [];
const EMPTY_LARGE_TRADES = [] as const;
const EMPTY_DENSITIES = [] as const;
const EMPTY_COVERAGE: readonly ReplayCoverageSegment[] = [];

/** Сброс покрытия и штриховки обеих полос таймлайна. */
const CLEAR_TIMELINE_COVERAGE = {
  coverage: EMPTY_COVERAGE,
  tradesCoverage: EMPTY_COVERAGE,
  orderbooksCoverage: EMPTY_COVERAGE,
  tradesLoadingFromMs: null as number | null,
  tradesLoadingToMs: null as number | null,
  orderbooksLoadingFromMs: null as number | null,
  orderbooksLoadingToMs: null as number | null,
  orderbooksLoadingStyle: 'window' as const,
};
const EMPTY_VP_TRADES: readonly ReplayVolumeProfileTrade[] = [];

/** Стабильные пустые props стакана — тики через applyPlayback. */
const EMPTY_OB_CLUSTERS = [] as const;
const EMPTY_OB_TRADES = [] as const;
/**
 * Страница реплея: день в календаре, время — на таймлайне с зонами покрытия.
 * Инструмент и день — в query `?symbol=&day=`.
 */
export const BacktestingReplayPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSymbolQueryRef = useRef(searchParams.get('symbol')?.trim() ?? '');
  const initialDayQueryRef = useRef(searchParams.get('day')?.trim() ?? '');
  const replayPageInitRef = useRef(false);
  if (!replayPageInitRef.current) {
    replayPageInitRef.current = true;
    const sym = initialSymbolQueryRef.current;
    const d = initialDayQueryRef.current;
    if (sym || d) {
      replaySessionStore.patch({
        ...(sym ? { symbol: sym } : {}),
        ...(d ? { day: d } : {}),
      });
    }
  }
  const playerRef = useRef(new ReplayPlayer());
  const loadGenRef = useRef(0);
  const chartApiRef = useRef<ReplayTradesChartHandle | null>(null);
  const clusterChartApiRef = useRef<ReplayClusterChartHandle | null>(null);
  const timelineApiRef = useRef<ReplayTimelineBarHandle | null>(null);
  const orderbookApiRef = useRef<ReplayOrderbookCanvasHandle | null>(null);
  const loadedEventsRef = useRef<ReplayTimelineEvent[]>([]);
  const coverageRef = useRef<readonly ReplayCoverageSegment[]>([]);
  const tradesCoverageRef = useRef<readonly ReplayCoverageSegment[]>([]);
  /** Покрытие буфера стакана (YouTube-окно, не весь день). */
  const orderbookCoverageRef = useRef<readonly ReplayCoverageSegment[]>([]);
  /** Abort текущей догрузки сделок дня (смена дня / unmount). */
  const windowAbortRef = useRef<AbortController | null>(null);
  /** Abort догрузки окна стакана (seek / prefetch). */
  const seekOrderbookAbortRef = useRef<AbortController | null>(null);
  /** Abort загрузки стакана за весь день. */
  const orderbookDayAbortRef = useRef<AbortController | null>(null);
  const dayBoundsRef = useRef({ fromMs: 0, toMs: 0 });
  const symbolRef = useRef('');
  /** Стакан дня загружен — skip YouTube-окна. */
  const orderbookDayLoadedRef = useRef(false);
  /** Идёт загрузка стакана за день. */
  const loadingOrderbooksDayRef = useRef(false);
  /** Идёт fetch окна стакана — не стартуем второй параллельно (кроме force-seek). */
  const orderbookFetchInFlightRef = useRef(false);
  /** Поколение fetch стакана — finally сбрасывает inFlight только для своего gen. */
  const orderbookFetchGenRef = useRef(0);
  const tradesLoadingRangeRef = useRef<{ fromMs: number; toMs: number } | null>(null);
  const orderbooksLoadingRangeRef = useRef<{ fromMs: number; toMs: number } | null>(null);
  const ensureOrderbookBufferRef = useRef<
    ((opts: { playheadMs: number; force: boolean; prefetch?: boolean }) => Promise<void>) | null
  >(null);
  const daysRef = useRef<ReplayDayAvailability[]>([]);
  const volumeProfileTradesRef = useRef<readonly ReplayVolumeProfileTrade[]>([]);
  const loadingRunRef = useRef(false);
  const loadingTailRef = useRef(false);
  const candleStepSecRef = useRef<ReplayChartTimeframeSec>(REPLAY_CHART_DEFAULT_TIMEFRAME_SEC);
  const symbols = useReplaySessionStore((s) => s.symbols);
  const days = useReplaySessionStore((s) => s.days);
  daysRef.current = days;
  const symbol = useReplaySessionStore((s) => s.symbol);
  const day = useReplaySessionStore((s) => s.day);
  const dayRef = useRef(day);
  dayRef.current = day;
  const loadingMeta = useReplaySessionStore((s) => s.loadingMeta);
  const loadingDays = useReplaySessionStore((s) => s.loadingDays);
  const loadingRun = useReplaySessionStore((s) => s.loadingRun);
  loadingRunRef.current = loadingRun;
  const loadingTail = useReplaySessionStore((s) => s.loadingTail);
  loadingTailRef.current = loadingTail;
  const error = useReplaySessionStore((s) => s.error);
  const speed = useReplaySessionStore((s) => s.speed);
  const ready = useReplaySessionStore((s) => s.ready);
  const dayFromMs = useReplaySessionStore((s) => s.dayFromMs);
  const dayToMs = useReplaySessionStore((s) => s.dayToMs);
  const candleStepSec = useReplaySessionStore((s) => s.candleStepSec);
  candleStepSecRef.current = candleStepSec;
  const chartMode = useReplaySessionStore((s) => s.chartMode);
  const volumeProfileToolActive = useReplaySessionStore((s) => s.volumeProfileToolActive);
  const drawingTool = useReplaySessionStore((s) => s.drawingTool);
  const chartToolbarCollapsed = useReplaySessionStore((s) => s.chartToolbarCollapsed);
  const roundLevelsDialogOpen = useReplaySessionStore((s) => s.roundLevelsDialogOpen);
  const trendlinesDialogOpen = useReplaySessionStore((s) => s.trendlinesDialogOpen);
  const atrDialogOpen = useReplaySessionStore((s) => s.atrDialogOpen);
  const roundLevelsByTicker = useRoundLevelsSettingsStore((state) => state.byTicker);
  const roundLevelsSetting = useMemo(
    () => getRoundLevelsSetting(roundLevelsByTicker, symbol),
    [roundLevelsByTicker, symbol],
  );
  const iceByTicker = useChartIceSettingsStore((state) => state.byTicker);
  const iceZonePoints = useMemo(
    () => getChartIceSetting(iceByTicker, symbol).zonePoints,
    [iceByTicker, symbol],
  );
  const densityZoneByTicker = useChartDensityZoneSettingsStore((state) => state.byTicker);
  const densityZoneSetting = useMemo(
    () => getChartDensityZoneSetting(densityZoneByTicker, symbol),
    [densityZoneByTicker, symbol],
  );
  const densityZoneMinVolume = useMemo(() => {
    const key = normalizeChartDensityZoneTickerKey(symbol);
    const hasOverride = Boolean(key && densityZoneByTicker[key]);
    return resolveReplayDensityZoneMinVolume(densityZoneSetting, hasOverride, symbol);
  }, [densityZoneByTicker, densityZoneSetting, symbol]);
  const densityZoneMinVolumeRef = useRef(densityZoneMinVolume);
  densityZoneMinVolumeRef.current = densityZoneMinVolume;
  const densityZoneStairClip = densityZoneSetting.stairClip === true;
  const densityZoneStairClipRef = useRef(densityZoneStairClip);
  densityZoneStairClipRef.current = densityZoneStairClip;
  const atrByTicker = useChartAtrSettingsStore((state) => state.byTicker);
  const atrSetting = useMemo(
    () => getChartAtrTickerSetting(atrByTicker, symbol),
    [atrByTicker, symbol],
  );
  const techAnalysisByTicker = useChartTechAnalysisSettingsStore((state) => state.byTicker);
  const techAnalysisLegacySeed = useChartTechAnalysisSettingsStore((state) => state.legacySeed);
  const techAnalysisSetting = useMemo(
    () => getChartTechAnalysisSetting(techAnalysisByTicker, symbol, techAnalysisLegacySeed),
    [techAnalysisByTicker, symbol, techAnalysisLegacySeed],
  );
  const autoTrendlinesEnabled = isReplayAutoTrendlinesEnabled(techAnalysisSetting);
  /** Подгрузка OI AlgoGoPack на график. */
  const openInterestActive = useReplaySessionStore((s) => s.openInterestActive);
  const openInterestSeries = useReplaySessionStore((s) => s.openInterestSeries);
  const [triggerOiHistory, oiHistoryQuery] = useLazyGetOiHistoryQuery();
  const orderbookSessionKey = useReplaySessionStore((s) => s.orderbookSessionKey);
  const orderbookRecenterKey = useReplaySessionStore((s) => s.orderbookRecenterKey);
  const priceTick = useReplaySessionStore((s) => s.priceTick);
  const priceTickRef = useRef(priceTick);
  priceTickRef.current = priceTick;
  const pnlScale = useReplaySessionStore((s) => s.pnlScale);
  const pnlScaleRef = useRef<ReplayMoexPnlScale | null>(null);
  pnlScaleRef.current = pnlScale;
  const detectionSettingsMap = useReplaySessionStore((s) => s.detectionSettingsMap);
  const detectionSettingsOpen = useReplaySessionStore((s) => s.detectionSettingsOpen);
  const detections = useReplaySessionStore((s) => s.detections);
  const detectionsRef = useRef(detections);
  detectionsRef.current = detections;
  const detectionsPending = useReplaySessionStore((s) => s.detectionsPending);
  const detectionsComputeLabel = useReplaySessionStore((s) => s.detectionsComputeLabel);
  const twapMode = useReplaySessionStore((s) => s.twapMode);
  const iceV2BookGen = useReplaySessionStore((s) => s.iceV2BookGen);
  const loadingOrderbooksDay = useReplaySessionStore((s) => s.loadingOrderbooksDay);
  const orderbookDayLoaded = useReplaySessionStore((s) => s.orderbookDayLoaded);
  const backfillingDetections = useReplaySessionStore((s) => s.backfillingDetections);
  const detectionsReloadKey = useReplaySessionStore((s) => s.detectionsReloadKey);
  const detectionVisibilityMap = useReplaySessionStore((s) => s.detectionVisibilityMap);
  const loadingTwapTransfers = useReplaySessionStore((s) => s.loadingTwapTransfers);
  const twapTransferByKey = useReplaySessionStore((s) => s.twapTransferByKey);
  const twapTransferCount = useReplaySessionStore((s) => s.twapTransferCount);
  const showTwapTransfersButton = isReplayCnyTransferSymbol(symbol);
  const twapModeRef = useRef(twapMode);
  twapModeRef.current = twapMode;
  const algoRealtimeEngineRef = useRef<ReplayAlgoRealtimeEngine | null>(null);
  const iceV2RealtimeEngineRef = useRef<ReplayIceV2RealtimeEngine | null>(null);
  /** Tape-ice по ленте (CNYRUB_TOM / CNY-*.**). */
  const tapeIceRealtimeEngineRef = useRef<ReplayTapeIceRealtimeEngine | null>(null);
  const densityZoneRealtimeEngineRef = useRef<ReplayDensityZoneRealtimeEngine | null>(null);
  /** Сохранённые ice из CH (`alor.detections`) — без пересчёта стакана. */
  const iceV2StoredLevelsRef = useRef<readonly ReplayIceV2Level[] | null>(null);
  const iceV2VisibleRef = useRef(true);
  const strategyEngineRef = useRef<ReplayStrategyEngine | null>(null);
  const strategyIdRef = useRef<ReplayStrategyId>(loadReplayStrategyId());
  const virtualTradeEngineRef = useRef<ReplayVirtualTradeEngine | null>(null);
  const quickVolumeRef = useRef(resolveReplayQuickVolume(loadReplayQuickVolumeState()));
  const detectionSettingsForRealtimeRef = useRef(
    getMoexDetectionTickerSettings(detectionSettingsMap, symbol),
  );
  /** Инкрементальные свечи — без полного скана буфера на каждый кадр. */
  const candleCursorRef = useRef(createReplayCandleCursor(REPLAY_CHART_DEFAULT_TIMEFRAME_SEC));
  /** Реальные свечи ~недели до начала дня (Alor), до склейки с реплеем. */
  const historyCandlesRef = useRef<ReplayTradeCandle[]>([]);
  /** Локальная полночь выбранного дня, unix sec — граница history/live. */
  const historyDayStartSecRef = useRef(0);
  /** Abort подгрузки истории при смене дня/ТФ. */
  const historyAbortRef = useRef<AbortController | null>(null);
  /** Abort подгрузки переливов CNY. */
  const twapTransfersAbortRef = useRef<AbortController | null>(null);
  const dataService = useDataService();
  const dataServiceRef = useRef(dataService);
  dataServiceRef.current = dataService;
  /** Склейка history+live для setPlayback (через ref — в подписке плеера). */
  const composePlaybackCandlesRef = useRef(
    (live: readonly ReplayTradeCandle[]): readonly ReplayTradeCandle[] => live,
  );
  composePlaybackCandlesRef.current = (live) =>
    mergeReplayCandlesWithHistory(historyCandlesRef.current, live, historyDayStartSecRef.current);
  const strategyId = useReplaySessionStore((s) => s.strategyId);
  const trendlineContEnabled = isTrendlineContStrategyId(strategyId);
  const { m15: trendlineContM15, m5: trendlineContM5 } = useReplayTrendlineContCandles(
    dataService,
    symbol,
    trendlineContEnabled,
    dayToMs,
    `${symbol}|${day}|${dayToMs}|tl-cont`,
  );
  const tradeLockedRef = useRef(false);
  strategyIdRef.current = strategyId;
  const detectionVisibilityRef = useRef(getReplayDetectionVisibility(detectionVisibilityMap, symbol));

  useEffect(() => {
    const player = playerRef.current;
    let lastUiAt = 0;
    let lastPlaying = player.getState().playing;
    let lastStrategySig = '';
    let lastVirtualSig = '';
    let lastObPrefetchAt = 0;
    let lastDetectionLayersSig = '';
    /** Сигнатура активных ice (side|price|volume) — патч стора только при смене. */
    let lastIceActiveSig = '';
    return player.subscribe(() => {
      const state = player.getState();
      const liveCandles = syncReplayCandleCursor(
        candleCursorRef.current,
        loadedEventsRef.current,
        candleStepSecRef.current,
        state.playheadMs,
      );
      const candles = composePlaybackCandlesRef.current(liveCandles);
      chartApiRef.current?.setPlayback({
        playheadMs: state.playheadMs,
        candles,
        playing: state.playing,
      });
      clusterChartApiRef.current?.setPlayback({
        playheadMs: state.playheadMs,
        trades: state.trades,
        playing: state.playing,
      });
      timelineApiRef.current?.setPlayheadMs(state.playheadMs);

      let nextRealtimeAlgos: MoexAlgoPattern[] | null = null;
      if (twapModeRef.current === 'realtime' && algoRealtimeEngineRef.current) {
        nextRealtimeAlgos = advanceReplayAlgoRealtime(
          algoRealtimeEngineRef.current,
          state.playheadMs,
          detectionSettingsForRealtimeRef.current,
        );
      }

      let nextIceV2: ReplayIceV2Level[] | null = null;
      if (iceV2StoredLevelsRef.current) {
        nextIceV2 = projectStoredReplayIceV2(iceV2StoredLevelsRef.current, state.playheadMs);
      } else if (tapeIceRealtimeEngineRef.current) {
        nextIceV2 = advanceReplayTapeIce(tapeIceRealtimeEngineRef.current, state.playheadMs);
      } else if (iceV2RealtimeEngineRef.current) {
        nextIceV2 = advanceReplayIceV2(iceV2RealtimeEngineRef.current, state.playheadMs);
      }
      if (nextIceV2) {
        const iceMinVolume = resolveReplayIceMinVolume(
          symbolRef.current,
          detectionSettingsForRealtimeRef.current.iceV2MinVolume,
        );
        if (iceMinVolume > 0) {
          nextIceV2 = nextIceV2.filter((level) => level.volume >= iceMinVolume);
        }
        if (iceV2VisibleRef.current) {
          const iceSegments = buildReplayIceV2ChartSegments({
            levels: nextIceV2,
            playheadMs: state.playheadMs,
            barSec: candleStepSecRef.current,
            minVolume: iceMinVolume,
            bars: candles,
            pointSize: priceTickRef.current,
          });
          chartApiRef.current?.setIceV2Segments(
            iceSegments.map((segment) => ({
              timeFrom: segment.timeFrom as UTCTimestamp,
              timeTo: segment.timeTo as UTCTimestamp,
              price: segment.price,
              side: segment.side,
              color: segment.color,
              label: segment.label,
              labelBackgroundColor: segment.labelBackgroundColor,
              volume: segment.volume,
              appearedAtMs: segment.appearedAtMs,
              endMs: segment.endMs,
              active: segment.active,
            })),
          );
        } else {
          chartApiRef.current?.setIceV2Segments([]);
        }
      }

      if (densityZoneRealtimeEngineRef.current) {
        const densZones = advanceReplayDensityZones(
          densityZoneRealtimeEngineRef.current,
          state.playheadMs,
        );
        chartApiRef.current?.setDensityZonePaintModels(
          buildReplayDensityZonePaintModels({
            zones: densZones,
            chartTicker: symbolRef.current,
            playheadMs: state.playheadMs,
            barSec: candleStepSecRef.current,
            minVolume: densityZoneMinVolumeRef.current,
            stairClip: densityZoneStairClipRef.current,
            candles,
          }),
        );
      }

      let nextStrategySnap: ReplayStrategySnapshot | null = null;
      if (strategyEngineRef.current && strategyIdRef.current !== 'off') {
        const siIceCtx = isSiIceStrategyId(strategyIdRef.current)
          ? {
              iceLevels: nextIceV2 ?? undefined,
              twapPatterns: detectionsRef.current.algos
                .filter((p) => p.startTime <= state.playheadMs)
                .map((p) => ({
                  side: p.side,
                  startTime: p.startTime,
                  lastTime: p.lastTime,
                  volume: p.volume,
                  intervalMs: p.intervalMs,
                  count: p.count,
                  active: p.active,
                })),
            }
          : undefined;
        nextStrategySnap = advanceReplayStrategyEngine(
          strategyEngineRef.current,
          state.playheadMs,
          siIceCtx,
        );
        chartApiRef.current?.setStrategyMarkers(buildReplayStrategyChartMarkers(nextStrategySnap));
        chartApiRef.current?.setStrategySqueezes(
          isSiIceStrategyId(nextStrategySnap.strategyId)
            ? nextStrategySnap.siIceSqueezes.map((s) => ({
                timeMs: s.endMs,
                side: s.side,
                qty: s.qty,
                minPrice: s.minPrice,
                maxPrice: s.maxPrice,
                count: s.count,
              }))
            : [],
        );
        chartApiRef.current?.setImbalanceZones(
          isSiIceStrategyId(nextStrategySnap.strategyId)
            ? mapSiIceZonesToBoxes(nextStrategySnap.siIceZones, state.playheadMs)
            : mapImbalanceZonesToBoxes(nextStrategySnap.imbalanceZones),
        );
      } else if (strategyIdRef.current === 'off') {
        chartApiRef.current?.setStrategyMarkers([]);
        chartApiRef.current?.setStrategySqueezes([]);
        chartApiRef.current?.setImbalanceZones([]);
      }

      let nextVirtualSnap: ReplayVirtualTradeSnapshot | null = null;
      let drawdownJustLocked = false;
      if (virtualTradeEngineRef.current) {
        nextVirtualSnap = rebuildReplayVirtualTradeSnapshot(
          virtualTradeEngineRef.current,
          state.playheadMs,
        );
        if (nextVirtualSnap && !tradeLockedRef.current) {
          const mark = resolveReplayVirtualMarkPrice(state.book);
          const dayRub = replayVirtualDayPnlRub(nextVirtualSnap, mark, pnlScaleRef.current);
          if (isReplayVirtualDrawdownBreached(dayRub)) {
            const closePrice =
              mark ??
              nextVirtualSnap.position?.avgPrice ??
              0;
            nextVirtualSnap = flattenReplayVirtualSession(virtualTradeEngineRef.current, {
              atMs: state.playheadMs,
              markPrice: closePrice,
            });
            tradeLockedRef.current = true;
            drawdownJustLocked = true;
            chartApiRef.current?.setVirtualLimitOrders([]);
          }
        }
      }

      const markPrice = resolveReplayVirtualMarkPrice(state.book);
      const sessionSnap = replaySessionStore.getSnapshot();
      const virtualForOverlay = nextVirtualSnap ?? sessionSnap.virtualTrade;
      const overlays = buildReplayOrderbookTradeOverlays(
        virtualForOverlay,
        markPrice,
        pnlScaleRef.current,
        tradeLockedRef.current,
      );
      const icebergPricesForBook =
        nextIceV2 == null
          ? undefined
          : (() => {
              const tick =
                priceTickRef.current != null &&
                Number.isFinite(priceTickRef.current) &&
                priceTickRef.current > 0
                  ? priceTickRef.current
                  : 0;
              const prices: number[] = [];
              const seen = new Set<number>();
              for (const level of nextIceV2) {
                if (!level.active || !(level.price > 0)) continue;
                const snapped =
                  tick > 0
                    ? roundScalpingOrderbookPriceToTick(level.price, tick)
                    : level.price;
                if (seen.has(snapped)) continue;
                seen.add(snapped);
                prices.push(snapped);
              }
              return prices;
            })();
      orderbookApiRef.current?.applyPlayback({
        book: state.book,
        clusters: state.clusters,
        trades: sliceReplayOrderbookTradesWindow(state.trades, state.playheadMs),
        playheadMs: state.playheadMs,
        workingOrders: overlays.workingOrders,
        positionPnlBand: overlays.positionPnlBand,
        positionBar: overlays.positionBar,
        icebergPrices: icebergPricesForBook,
      });

      const visibility = detectionVisibilityRef.current;
      const batch = detectionsRef.current;
      const algosForChart =
        !visibility.algo
          ? []
          : twapModeRef.current === 'realtime'
            ? (nextRealtimeAlgos ?? sessionSnap.realtimeAlgos)
            : batch.algos;
      const largeForChart = !visibility.largeTrade
        ? []
        : batch.items.filter(
            (item): item is Extract<typeof item, { kind: 'largeTrade' }> =>
              item.kind === 'largeTrade' && item.timeMs <= state.playheadMs,
          );
      const densitiesForChart = !visibility.density
        ? []
        : batch.items.filter(
            (item): item is Extract<typeof item, { kind: 'density' }> => item.kind === 'density',
          );
      const detectionLayersSig = `${algosForChart.length}:${largeForChart.length}:${densitiesForChart.length}:${state.playheadMs | 0}`;
      if (detectionLayersSig !== lastDetectionLayersSig) {
        lastDetectionLayersSig = detectionLayersSig;
        chartApiRef.current?.setDetectionLayers({
          algos: algosForChart,
          largeTrades: largeForChart,
          largeTradeBaseline: detectionSettingsForRealtimeRef.current.largeTradeMinLots,
          densities: densitiesForChart,
        });
      }

      const now = performance.now();
      const playingChanged = state.playing !== lastPlaying;
      lastPlaying = state.playing;
      if (state.playing && (playingChanged || now - lastObPrefetchAt >= 500)) {
        lastObPrefetchAt = now;
        void ensureOrderbookBufferRef.current?.({
          playheadMs: state.playheadMs,
          force: false,
          prefetch: true,
        });
      }
      const strategySig = nextStrategySnap
        ? `${nextStrategySnap.phase}:${nextStrategySnap.tradeCount}:${nextStrategySnap.totalPnl.toFixed(4)}:${nextStrategySnap.position?.entryMs ?? 0}`
        : 'off';
      const strategyChanged = strategySig !== lastStrategySig;
      if (strategyChanged) lastStrategySig = strategySig;
      const virtualSig = nextVirtualSnap
        ? `${nextVirtualSnap.fills.length}:${nextVirtualSnap.workingOrders.map((o) => `${o.id}:${o.qty}`).join('|')}:${nextVirtualSnap.position?.qty ?? 0}:${nextVirtualSnap.realizedPnl.toFixed(6)}:${tradeLockedRef.current ? 1 : 0}`
        : 'off';
      const virtualChanged = virtualSig !== lastVirtualSig;
      if (virtualChanged) {
        lastVirtualSig = virtualSig;
        // Лимитки на графике = только working; после fill/cancel убираем линии.
        if (nextVirtualSnap) {
          chartApiRef.current?.setVirtualLimitOrders(
            nextVirtualSnap.workingOrders.map((order) => ({
              id: order.id,
              price: order.price,
              qty: order.qty,
              side: order.side,
            })),
          );
        }
      }
      // Ice в стор при смене активных уровней — подсветка/озвучка без UI-throttle и без ререндера каждый кадр.
      if (nextIceV2) {
        const iceActiveSig = nextIceV2
          .filter((level) => level.active && level.price > 0)
          .map((level) => `${level.side}|${level.price}|${level.volume}`)
          .sort()
          .join(';');
        if (iceActiveSig !== lastIceActiveSig) {
          lastIceActiveSig = iceActiveSig;
          replaySessionStore.patch({ realtimeIceV2: nextIceV2 });
        }
      }

      // Внешний стор — throttle; imperative canvas/chart уже обновлены выше.
      if (
        playingChanged ||
        strategyChanged ||
        virtualChanged ||
        drawdownJustLocked ||
        now - lastUiAt >= 200
      ) {
        lastUiAt = now;
        replaySessionStore.patch({
          playheadMs: state.playheadMs,
          playing: state.playing,
          eventCount: state.eventCount,
          tradeEventCount: state.tradeEventCount,
          clusterCount: state.clusters.length,
          candleCount: candles.length,
          markPrice,
          ...(nextRealtimeAlgos ? { realtimeAlgos: nextRealtimeAlgos } : {}),
          ...(nextStrategySnap
            ? { strategy: nextStrategySnap }
            : strategyIdRef.current === 'off'
              ? { strategy: emptyReplayStrategySnapshot('off') }
              : {}),
          ...(nextVirtualSnap ? { virtualTrade: nextVirtualSnap } : {}),
          ...(drawdownJustLocked ? { tradeLocked: true } : {}),
        });
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      replaySessionStore.reset();
      tradeLockedRef.current = false;
    };
  }, []);

  // Сначала календарь архива (день → потом тикеры).
  useEffect(() => {
    let cancelled = false;
    replaySessionStore.patch({ loadingDays: true, error: null });
    ensureReplayApiBaseUrl()
      .then(() => fetchReplayDays())
      .then((list) => {
        if (cancelled) return;
        replaySessionStore.patch({ days: list });
        if (list.length === 0) {
          replaySessionStore.patch({ day: '', error: 'Нет дней с данными в архиве' });
          return;
        }
        const want =
          initialDayQueryRef.current ||
          searchParams.get('day')?.trim() ||
          dayRef.current ||
          '';
        const fromQuery = want ? list.find((item) => item.day === want) : undefined;
        const nextDay = fromQuery?.day ?? list[list.length - 1]!.day;
        if (nextDay !== replaySessionStore.getSnapshot().day) {
          replaySessionStore.patch({ day: nextDay });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          replaySessionStore.patch({ error: err instanceof Error ? err.message : String(err) });
        }
      })
      .finally(() => {
        if (!cancelled) replaySessionStore.patch({ loadingDays: false });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только mount
  }, []);

  // Тикеры за выбранный день (полный список).
  useEffect(() => {
    if (!day) {
      replaySessionStore.patch({ symbols: [], loadingMeta: false });
      return;
    }
    let cancelled = false;
    replaySessionStore.patch({ loadingMeta: true, error: null });
    ensureReplayApiBaseUrl()
      .then(() => fetchReplaySymbols({ counts: false, day }))
      .then((list) => {
        if (cancelled) return;
        replaySessionStore.patch({ symbols: list });
        if (list.length === 0) {
          replaySessionStore.patch({
            symbol: '',
            error: 'Нет тикеров с Deals+Quotes за этот день',
          });
          return;
        }
        const snap = replaySessionStore.getSnapshot();
        const fromQuery = (
          searchParams.get('symbol')?.trim() ||
          initialSymbolQueryRef.current ||
          ''
        ).trim();
        const preferred =
          (fromQuery && list.find((item) => item.symbol === fromQuery)?.symbol) ||
          (snap.symbol && list.find((item) => item.symbol === snap.symbol)?.symbol) ||
          list[0]!.symbol;
        if (preferred !== snap.symbol) {
          replaySessionStore.patch({ symbol: preferred });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          replaySessionStore.patch({ error: err instanceof Error ? err.message : String(err) });
        }
      })
      .finally(() => {
        if (!cancelled) replaySessionStore.patch({ loadingMeta: false });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- query читаем в then
  }, [day]);

  // Query → store.
  useEffect(() => {
    const qSym = searchParams.get('symbol')?.trim() ?? '';
    const qDay = searchParams.get('day')?.trim() ?? '';
    if (qSym) initialSymbolQueryRef.current = qSym;
    if (qDay) initialDayQueryRef.current = qDay;
    const snap = replaySessionStore.getSnapshot();
    const patch: { symbol?: string; day?: string } = {};
    if (qSym && qSym !== snap.symbol) patch.symbol = qSym;
    if (qDay && qDay !== snap.day) patch.day = qDay;
    if (patch.symbol != null || patch.day != null) {
      replaySessionStore.patch(patch);
    }
  }, [searchParams]);

  // Пишем день и инструмент в query.
  useEffect(() => {
    if (!day) return;
    setSearchParams(
      (prev) => {
        const sameSymbol = !symbol || prev.get('symbol') === symbol;
        const sameDay = prev.get('day') === day;
        if (sameSymbol && sameDay) return prev;
        const next = new URLSearchParams(prev);
        next.set('day', day);
        if (symbol) next.set('symbol', symbol);
        return next;
      },
      { replace: true },
    );
  }, [symbol, day, setSearchParams]);

  useEffect(() => {
    let raf = 0;
    const loop = (now: number) => {
      playerRef.current.tick(now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  /** Настройки детекций текущего инструмента. */
  const detectionSettings = useMemo(
    () => getMoexDetectionTickerSettings(detectionSettingsMap, symbol),
    [detectionSettingsMap, symbol],
  );
  detectionSettingsForRealtimeRef.current = detectionSettings;

  /** Видимость видов детекций для текущего инструмента. */
  const detectionVisibility = useMemo(
    () => getReplayDetectionVisibility(detectionVisibilityMap, symbol),
    [detectionVisibilityMap, symbol],
  );
  iceV2VisibleRef.current = detectionVisibility.iceV2;
  detectionVisibilityRef.current = detectionVisibility;

  /** Sizes/плотности на график при загрузке и toggle (до playhead; свечи тоже по playhead). */
  useEffect(() => {
    const playheadMs = playerRef.current.getState().playheadMs;
    const algosForChart = !detectionVisibility.algo
      ? []
      : twapMode === 'realtime'
        ? replaySessionStore.getSnapshot().realtimeAlgos
        : detections.algos;
    const largeForChart = !detectionVisibility.largeTrade
      ? []
      : detections.items.filter(
          (item): item is Extract<(typeof detections.items)[number], { kind: 'largeTrade' }> =>
            item.kind === 'largeTrade' && item.timeMs <= playheadMs,
        );
    const densitiesForChart = !detectionVisibility.density
      ? []
      : detections.items.filter(
          (item): item is Extract<(typeof detections.items)[number], { kind: 'density' }> =>
            item.kind === 'density',
        );
    chartApiRef.current?.setDetectionLayers({
      algos: algosForChart,
      largeTrades: largeForChart,
      largeTradeBaseline: detectionSettings.largeTradeMinLots,
      densities: densitiesForChart,
    });
  }, [
    detections,
    detectionVisibility.algo,
    detectionVisibility.largeTrade,
    detectionVisibility.density,
    twapMode,
    detectionSettings.largeTradeMinLots,
    candleStepSec,
  ]);

  /**
   * Синхронизирует таймлайн: сделки (день) + буфер стакана (окно).
   * Loading-диапазоны обновляются только если ключ передан в opts.
   */
  const flushTimelineCoverage = useCallback(
    (opts?: {
      tradesLoadingFromMs?: number | null;
      tradesLoadingToMs?: number | null;
      orderbooksLoadingFromMs?: number | null;
      orderbooksLoadingToMs?: number | null;
      /** remainder — догрузка дня; window — YouTube-окно */
      orderbooksLoadingStyle?: 'remainder' | 'window';
    }) => {
      if (opts && 'tradesLoadingFromMs' in opts) {
        tradesLoadingRangeRef.current =
          opts.tradesLoadingFromMs == null
            ? null
            : {
                fromMs: opts.tradesLoadingFromMs,
                toMs: opts.tradesLoadingToMs ?? opts.tradesLoadingFromMs,
              };
      }
      if (opts && 'orderbooksLoadingFromMs' in opts) {
        orderbooksLoadingRangeRef.current =
          opts.orderbooksLoadingFromMs == null
            ? null
            : {
                fromMs: opts.orderbooksLoadingFromMs,
                toMs: opts.orderbooksLoadingToMs ?? opts.orderbooksLoadingFromMs,
              };
      }
      timelineApiRef.current?.setCoverage({
        tradesCoverage: tradesCoverageRef.current,
        orderbooksCoverage: orderbookCoverageRef.current,
        coverage: coverageRef.current,
        tradesLoadingFromMs: tradesLoadingRangeRef.current?.fromMs ?? null,
        tradesLoadingToMs: tradesLoadingRangeRef.current?.toMs ?? null,
        orderbooksLoadingFromMs: orderbooksLoadingRangeRef.current?.fromMs ?? null,
        orderbooksLoadingToMs: orderbooksLoadingRangeRef.current?.toMs ?? null,
        orderbooksLoadingStyle: opts?.orderbooksLoadingStyle ?? 'window',
      });
    },
    [],
  );

  /**
   * Пушит покрытие сделок и VP; буфер стакана не пересчитывает из полного дня.
   */
  const pushLoadedVisuals = useCallback(
    (
      events: readonly ReplayTimelineEvent[],
      opts?: {
        /** Обновить счётчик свечей в UI */
        syncCandleCount?: boolean;
        tradesLoadingFromMs?: number | null;
        tradesLoadingToMs?: number | null;
        orderbooksLoadingFromMs?: number | null;
        orderbooksLoadingToMs?: number | null;
      },
    ) => {
      const trades = events.filter((event) => event.kind === 'trade' || Boolean(event.trade));
      const segs = buildReplayCoverageSegments(trades, 60_000);
      const tradesCoverage = segs;
      coverageRef.current = segs;
      tradesCoverageRef.current = tradesCoverage;
      const vpTrades = collectReplayVolumeProfileTrades(events);
      volumeProfileTradesRef.current = vpTrades;
      const timelineOpts: {
        tradesLoadingFromMs?: number | null;
        tradesLoadingToMs?: number | null;
        orderbooksLoadingFromMs?: number | null;
        orderbooksLoadingToMs?: number | null;
      } = {};
      if (opts && 'tradesLoadingFromMs' in opts) {
        timelineOpts.tradesLoadingFromMs = opts.tradesLoadingFromMs ?? null;
        timelineOpts.tradesLoadingToMs = opts.tradesLoadingToMs ?? null;
      }
      if (opts && 'orderbooksLoadingFromMs' in opts) {
        timelineOpts.orderbooksLoadingFromMs = opts.orderbooksLoadingFromMs ?? null;
        timelineOpts.orderbooksLoadingToMs = opts.orderbooksLoadingToMs ?? null;
      }
      flushTimelineCoverage(timelineOpts);
      chartApiRef.current?.setVolumeProfileTrades(vpTrades);
      if (opts?.syncCandleCount) {
        const ph = playerRef.current.getState().playheadMs;
        const live = syncReplayCandleCursor(
          candleCursorRef.current,
          loadedEventsRef.current,
          candleStepSecRef.current,
          ph,
        );
        const candles = composePlaybackCandlesRef.current(live);
        replaySessionStore.patch({ candleCount: candles.length });
        chartApiRef.current?.setPlayback({
          playheadMs: playerRef.current.getState().playheadMs,
          candles,
          playing: false,
        });
      }
    },
    [flushTimelineCoverage],
  );

  /**
   * Детекции: сначала CH (ice/TWAP/крупные без day-стакана),
   * иначе fallback worker по сделкам после догрузки хвоста.
   */
  useEffect(() => {
    if (loadingRun || !ready || !symbol || !day) {
      replaySessionStore.patch({
        detections: { items: [], algos: [] },
        detectionsPending: false,
        detectionsComputeLabel: loadingRun ? 'Загрузка дня…' : null,
      });
      return;
    }
    const ac = new AbortController();
    replaySessionStore.patch({
      detectionsPending: true,
      detectionsComputeLabel: 'Загрузка детекций…',
    });
    void (async () => {
      let fromCh = { items: [], algos: [] } as ReplayDetectionsResult;
      let hasTradeKinds = false;
      try {
        const stored = await fetchReplayDetections({ symbol, day, signal: ac.signal });
        if (ac.signal.aborted) return;
        fromCh = mapStoredDetectionsToReplayResult(stored, symbol);
        hasTradeKinds = storedDetectionsHaveKinds(stored, ['algo', 'largeTrade']);
        if (fromCh.items.length > 0) {
          replaySessionStore.patch({ detections: fromCh });
        }
        if (hasTradeKinds || storedDetectionsHaveKinds(stored, ['ice'])) {
          replaySessionStore.patch({
            detectionsPending: false,
            detectionsComputeLabel: null,
          });
          if (hasTradeKinds) return;
        }
      } catch (error) {
        if (ac.signal.aborted) return;
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          console.warn('Не удалось загрузить detections из CH', error);
        }
      }
      if (ac.signal.aborted) return;
      if (loadingTail) {
        replaySessionStore.patch({
          detectionsPending: true,
          detectionsComputeLabel: 'Догрузка сделок…',
        });
        return;
      }
      try {
        replaySessionStore.patch({
          detectionsComputeLabel: formatReplayDetectionsComputePhase('largeTrade'),
        });
        const result = await detectReplayDetectionsInWorker(
          loadedEventsRef.current,
          detectionSettings,
          {
            signal: ac.signal,
            onPartial: (partial, phase) => {
              if (ac.signal.aborted) return;
              const iceFromCh = fromCh.items.filter((item) => item.kind === 'iceV2');
              const nextDetections =
                iceFromCh.length === 0
                  ? partial
                  : {
                      items: [
                        ...iceFromCh,
                        ...partial.items.filter((item) => item.kind !== 'iceV2'),
                      ],
                      algos: partial.algos,
                    };
              replaySessionStore.patch({
                detections: nextDetections,
                detectionsComputeLabel: formatReplayDetectionsComputePhase(phase),
              });
            },
          },
        );
        if (ac.signal.aborted) return;
        const iceFromCh = fromCh.items.filter((item) => item.kind === 'iceV2');
        if (iceFromCh.length > 0) {
          replaySessionStore.patch({ detections: {
            items: [...iceFromCh, ...result.items.filter((item) => item.kind !== 'iceV2')],
            algos: result.algos,
          } });
        } else {
          replaySessionStore.patch({ detections: result });
        }
        replaySessionStore.patch({
          detectionsPending: false,
          detectionsComputeLabel: null,
        });
      } catch (err: unknown) {
        if (ac.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        replaySessionStore.patch({
          detectionsPending: false,
          detectionsComputeLabel: null,
        });
      }
    })();
    return () => {
      ac.abort();
    };
  }, [
    loadingRun,
    loadingTail,
    ready,
    symbol,
    day,
    detectionSettings,
    iceV2BookGen,
    detectionsReloadKey,
  ]);

  /**
   * Режим «Плей»: движок TWAP как live — пересоздаём после догрузки / смены настроек / режима.
   */
  useEffect(() => {
    saveReplayTwapDetectionMode(twapMode);
    if (twapMode !== 'realtime' || loadingRun || loadingTail || !ready) {
      algoRealtimeEngineRef.current = null;
      replaySessionStore.patch({ realtimeAlgos: [] });
      return;
    }
    const engine = createReplayAlgoRealtimeEngine(collectReplayAlgoTrades(loadedEventsRef.current));
    algoRealtimeEngineRef.current = engine;
    const playheadMs = playerRef.current.getState().playheadMs;
    replaySessionStore.patch({ realtimeAlgos: advanceReplayAlgoRealtime(engine, playheadMs, detectionSettings) });
  }, [twapMode, loadingRun, loadingTail, ready, detectionSettings, symbol, day]);

  /**
   * Айс V2: сначала CH `detections`, иначе tape-ice (CNYRUB_TOM / CNY-*.**) или онлайн по стаканам.
   */
  useEffect(() => {
    if (loadingRun || loadingTail || !ready || !symbol || !day) {
      iceV2RealtimeEngineRef.current = null;
      tapeIceRealtimeEngineRef.current = null;
      iceV2StoredLevelsRef.current = null;
      replaySessionStore.patch({ realtimeIceV2: [] });
      chartApiRef.current?.setIceV2Segments([]);
      return;
    }
    const tapeMode = usesReplayTapeIce(symbol);
    // UI-фильтр (от N); детект tape всегда от floor тикера — иначе прокол до порога ломает эпизоды
    const iceMinVolume = resolveReplayIceMinVolume(symbol, detectionSettings.iceV2MinVolume);
    const iceDetectMinVolume = tapeMode ? moexTapeIceMinVolume(symbol) : iceMinVolume;
    const ac = new AbortController();
    const applyIceLevels = (levels: ReplayIceV2Level[]) => {
      const playheadMs = playerRef.current.getState().playheadMs;
      const filtered =
        iceMinVolume > 0 ? levels.filter((level) => level.volume >= iceMinVolume) : levels;
      replaySessionStore.patch({ realtimeIceV2: filtered });
      if (iceV2VisibleRef.current) {
        const live = syncReplayCandleCursor(
          candleCursorRef.current,
          loadedEventsRef.current,
          candleStepSecRef.current,
          playheadMs,
        );
        const iceSegments = buildReplayIceV2ChartSegments({
          levels: filtered,
          playheadMs,
          barSec: candleStepSecRef.current,
          minVolume: iceMinVolume,
          bars: composePlaybackCandlesRef.current(live),
          pointSize: priceTickRef.current,
        });
        chartApiRef.current?.setIceV2Segments(
          iceSegments.map((segment) => ({
            timeFrom: segment.timeFrom as UTCTimestamp,
            timeTo: segment.timeTo as UTCTimestamp,
            price: segment.price,
            side: segment.side,
            color: segment.color,
            label: segment.label,
            labelBackgroundColor: segment.labelBackgroundColor,
            volume: segment.volume,
            appearedAtMs: segment.appearedAtMs,
            endMs: segment.endMs,
            active: segment.active,
          })),
        );
      } else {
        chartApiRef.current?.setIceV2Segments([]);
      }
    };

    void (async () => {
      try {
        const stored = await fetchReplayDetections({
          symbol,
          day,
          kind: 'ice',
          signal: ac.signal,
        });
        if (ac.signal.aborted) return;
        const templates = mapStoredDetectionsToReplayIceV2Levels(stored, symbol);
        if (templates.length > 0) {
          iceV2RealtimeEngineRef.current = null;
          tapeIceRealtimeEngineRef.current = null;
          iceV2StoredLevelsRef.current = templates;
          applyIceLevels(
            projectStoredReplayIceV2(templates, playerRef.current.getState().playheadMs),
          );
          return;
        }
      } catch (error) {
        if (ac.signal.aborted) return;
        console.warn(
          tapeMode
            ? 'Не удалось загрузить detections из CH, fallback на tape-ice'
            : 'Не удалось загрузить detections из CH, fallback на стакан',
          error,
        );
      }
      if (ac.signal.aborted) return;
      iceV2StoredLevelsRef.current = null;
      if (tapeMode) {
        iceV2RealtimeEngineRef.current = null;
        const engine = createReplayTapeIceRealtimeEngine(
          loadedEventsRef.current,
          symbol,
          iceDetectMinVolume,
        );
        tapeIceRealtimeEngineRef.current = engine;
        applyIceLevels(advanceReplayTapeIce(engine, playerRef.current.getState().playheadMs));
        return;
      }
      tapeIceRealtimeEngineRef.current = null;
      const engine = createReplayIceV2RealtimeEngine(
        loadedEventsRef.current,
        symbol,
        iceDetectMinVolume,
      );
      iceV2RealtimeEngineRef.current = engine;
      applyIceLevels(advanceReplayIceV2(engine, playerRef.current.getState().playheadMs));
    })();

    return () => {
      ac.abort();
    };
  }, [loadingRun, loadingTail, ready, symbol, day, iceV2BookGen, detectionSettings.iceV2MinVolume]);

  /** Видимость / ТФ: перерисовать ice V2 без сброса трекера. */
  useEffect(() => {
    if (
      !iceV2StoredLevelsRef.current &&
      !iceV2RealtimeEngineRef.current &&
      !tapeIceRealtimeEngineRef.current
    ) {
      return;
    }
    if (!detectionVisibility.iceV2) {
      chartApiRef.current?.setIceV2Segments([]);
      return;
    }
    const playheadMs = playerRef.current.getState().playheadMs;
    const levels = iceV2StoredLevelsRef.current
      ? projectStoredReplayIceV2(iceV2StoredLevelsRef.current, playheadMs)
      : tapeIceRealtimeEngineRef.current
        ? advanceReplayTapeIce(tapeIceRealtimeEngineRef.current, playheadMs)
        : advanceReplayIceV2(iceV2RealtimeEngineRef.current!, playheadMs);
    const live = syncReplayCandleCursor(
      candleCursorRef.current,
      loadedEventsRef.current,
      candleStepSecRef.current,
      playheadMs,
    );
    const iceMinVolume = resolveReplayIceMinVolume(symbol, detectionSettings.iceV2MinVolume);
    const filtered =
      iceMinVolume > 0 ? levels.filter((level) => level.volume >= iceMinVolume) : levels;
    const iceSegments = buildReplayIceV2ChartSegments({
      levels: filtered,
      playheadMs,
      barSec: candleStepSec,
      minVolume: iceMinVolume,
      bars: composePlaybackCandlesRef.current(live),
      pointSize: priceTick,
    });
    chartApiRef.current?.setIceV2Segments(
      iceSegments.map((segment) => ({
        timeFrom: segment.timeFrom as UTCTimestamp,
        timeTo: segment.timeTo as UTCTimestamp,
        price: segment.price,
        side: segment.side,
        color: segment.color,
        label: segment.label,
        labelBackgroundColor: segment.labelBackgroundColor,
        volume: segment.volume,
        appearedAtMs: segment.appearedAtMs,
        endMs: segment.endMs,
        active: segment.active,
      })),
    );
  }, [detectionVisibility.iceV2, candleStepSec, detectionSettings.iceV2MinVolume, symbol, priceTick]);

  /**
   * Группы плотностей SI: онлайн по стаканам дня (порог по умолчанию 500 лотов).
   */
  useEffect(() => {
    if (
      loadingRun ||
      loadingTail ||
      !ready ||
      !symbol ||
      !day ||
      !replayTickerSupportsDensityZones(symbol)
    ) {
      densityZoneRealtimeEngineRef.current = null;
      chartApiRef.current?.setDensityZonePaintModels([]);
      return;
    }
    const engine = createReplayDensityZoneRealtimeEngine(loadedEventsRef.current, symbol);
    densityZoneRealtimeEngineRef.current = engine;
    const playheadMs = playerRef.current.getState().playheadMs;
    const live = syncReplayCandleCursor(
      candleCursorRef.current,
      loadedEventsRef.current,
      candleStepSecRef.current,
      playheadMs,
    );
    chartApiRef.current?.setDensityZonePaintModels(
      buildReplayDensityZonePaintModels({
        zones: advanceReplayDensityZones(engine, playheadMs),
        chartTicker: symbol,
        playheadMs,
        barSec: candleStepSecRef.current,
        minVolume: densityZoneMinVolume,
        stairClip: densityZoneStairClip,
        candles: composePlaybackCandlesRef.current(live),
      }),
    );
  }, [
    loadingRun,
    loadingTail,
    ready,
    symbol,
    day,
    iceV2BookGen,
    densityZoneMinVolume,
    densityZoneStairClip,
  ]);

  /** ТФ / порог / stair: перерисовать группы без сброса трекера. */
  useEffect(() => {
    if (!densityZoneRealtimeEngineRef.current || !replayTickerSupportsDensityZones(symbol)) {
      return;
    }
    const playheadMs = playerRef.current.getState().playheadMs;
    const live = syncReplayCandleCursor(
      candleCursorRef.current,
      loadedEventsRef.current,
      candleStepSec,
      playheadMs,
    );
    chartApiRef.current?.setDensityZonePaintModels(
      buildReplayDensityZonePaintModels({
        zones: advanceReplayDensityZones(densityZoneRealtimeEngineRef.current, playheadMs),
        chartTicker: symbol,
        playheadMs,
        barSec: candleStepSec,
        minVolume: densityZoneMinVolume,
        stairClip: densityZoneStairClip,
        candles: composePlaybackCandlesRef.current(live),
      }),
    );
  }, [candleStepSec, densityZoneMinVolume, densityZoneStairClip, symbol]);

  /**
   * Движок торговых стратегий — после догрузки дня / смены тикера.
   */
  useEffect(() => {
    if (loadingRun || !ready) {
      strategyEngineRef.current = null;
      replaySessionStore.patch({ strategy: emptyReplayStrategySnapshot(strategyId) });
      chartApiRef.current?.setStrategyMarkers([]);
      chartApiRef.current?.setStrategySqueezes([]);
      chartApiRef.current?.setImbalanceZones([]);
      return;
    }
    const engine = createReplayStrategyEngine(
      collectReplayStrategyPrints(loadedEventsRef.current),
      strategyId,
      symbol,
      dayToMs,
    );
    if (
      isTrendlineContStrategyId(strategyId) &&
      trendlineContM15.length > 0 &&
      dayToMs > dayFromMs
    ) {
      const dayStartSec = Math.floor(dayFromMs / 1000);
      const refPrice =
        trendlineContM5.find((c) => c.time >= dayStartSec)?.close ??
        trendlineContM15[trendlineContM15.length - 1]?.close ??
        0;
      const { point, roundStep } = resolveTrendlineContInstrumentParams(priceTick, refPrice);
      configureReplayTrendlineCont(
        engine,
        trendlineContM15,
        trendlineContM5,
        dayStartSec,
        Math.floor(dayToMs / 1000),
        undefined,
        undefined,
        undefined,
        point,
        roundStep,
      );
    }
    strategyEngineRef.current = engine;
    const playheadMs = playerRef.current.getState().playheadMs;
    const iceLevels = isSiIceStrategyId(strategyId)
      ? iceV2StoredLevelsRef.current
        ? projectStoredReplayIceV2(iceV2StoredLevelsRef.current, playheadMs)
        : tapeIceRealtimeEngineRef.current
          ? advanceReplayTapeIce(tapeIceRealtimeEngineRef.current, playheadMs)
          : iceV2RealtimeEngineRef.current
            ? advanceReplayIceV2(iceV2RealtimeEngineRef.current, playheadMs)
            : undefined
      : undefined;
    const siIceCtx = isSiIceStrategyId(strategyId)
      ? {
          iceLevels: iceLevels ?? undefined,
          twapPatterns: detectionsRef.current.algos
            .filter((p) => p.startTime <= playheadMs)
            .map((p) => ({
              side: p.side,
              startTime: p.startTime,
              lastTime: p.lastTime,
              volume: p.volume,
              intervalMs: p.intervalMs,
              count: p.count,
              active: p.active,
            })),
        }
      : undefined;
    const snap = advanceReplayStrategyEngine(engine, playheadMs, siIceCtx);
    replaySessionStore.patch({ strategy: snap });
    chartApiRef.current?.setStrategyMarkers(buildReplayStrategyChartMarkers(snap));
    chartApiRef.current?.setStrategySqueezes(
      isSiIceStrategyId(snap.strategyId)
        ? snap.siIceSqueezes.map((s) => ({
            timeMs: s.endMs,
            side: s.side,
            qty: s.qty,
            minPrice: s.minPrice,
            maxPrice: s.maxPrice,
            count: s.count,
          }))
        : [],
    );
    chartApiRef.current?.setImbalanceZones(
      isSiIceStrategyId(snap.strategyId)
        ? mapSiIceZonesToBoxes(snap.siIceZones, playheadMs)
        : mapImbalanceZonesToBoxes(snap.imbalanceZones),
    );
  }, [
    loadingRun,
    loadingTail,
    ready,
    symbol,
    day,
    strategyId,
    trendlineContM15,
    trendlineContM5,
    dayFromMs,
    dayToMs,
    priceTick,
  ]);

  /** Сброс виртуальной торговли при смене дня / тикера. */
  useEffect(() => {
    virtualTradeEngineRef.current = null;
    tradeLockedRef.current = false;
    replaySessionStore.patch({ virtualTrade: emptyReplayVirtualTradeSnapshot(), tradeLocked: false });
  }, [symbol, day]);

  /**
   * Движок виртуальной торговли (клики по стакану) — после догрузки дня.
   * При догрузке хвоста сохраняем placements.
   */
  useEffect(() => {
    if (loadingRun || !ready) {
      if (loadingRun) {
        virtualTradeEngineRef.current = null;
        tradeLockedRef.current = false;
    replaySessionStore.patch({ virtualTrade: emptyReplayVirtualTradeSnapshot(), tradeLocked: false });
      }
      return;
    }
    const trades = collectReplayVirtualTrades(loadedEventsRef.current);
    const prev = virtualTradeEngineRef.current;
    if (prev) {
      prev.trades = trades;
    } else {
      virtualTradeEngineRef.current = createReplayVirtualTradeEngine(trades);
    }
    const engine = virtualTradeEngineRef.current;
    if (!engine) return;
    const playheadMs = playerRef.current.getState().playheadMs;
    replaySessionStore.patch({ virtualTrade: rebuildReplayVirtualTradeSnapshot(engine, playheadMs) });
  }, [loadingRun, loadingTail, ready, symbol, day]);

  const oiSupported = useMemo(() => replaySymbolSupportsOpenInterest(symbol), [symbol]);
  const [oiTokenPresent, setOiTokenPresent] = useState(() => Boolean(getOiServiceToken()));

  useEffect(() => {
    const syncOiToken = () => setOiTokenPresent(Boolean(getOiServiceToken()));
    syncOiToken();
    window.addEventListener(OI_SERVICE_TOKEN_CHANGED_EVENT, syncOiToken);
    window.addEventListener('storage', syncOiToken);
    return () => {
      window.removeEventListener(OI_SERVICE_TOKEN_CHANGED_EVENT, syncOiToken);
      window.removeEventListener('storage', syncOiToken);
    };
  }, []);

  /**
   * Фьючерс + AlgoPack-токен → включаем OI и грузим историю дня.
   * Кнопка тулбара только скрывает панели (openInterestActive=false).
   */
  useEffect(() => {
    const canLoad = oiSupported && oiTokenPresent && Boolean(symbol) && dayToMs > dayFromMs;
    if (!canLoad) {
      replaySessionStore.patch({ openInterestActive: false, openInterestSeries: null });
      return;
    }
    // Автопоказ при смене инструмента/токена/дня (ручной toggle сбрасывается).
    replaySessionStore.patch({ openInterestActive: true, openInterestSeries: null });
    let cancelled = false;
    void (async () => {
      try {
        const points = await triggerOiHistory({
          symbol,
          from: Math.floor(dayFromMs / 1000),
          till: Math.ceil(dayToMs / 1000),
        }).unwrap();
        if (cancelled) return;
        if (!replaySessionStore.getSnapshot().openInterestActive) return;
        const series = mapAlgopackOiHistoryToReplaySeries(points);
        const hasData =
          series.fizLong.length > 0 ||
          series.fizShort.length > 0 ||
          series.yurLong.length > 0 ||
          series.yurShort.length > 0 ||
          series.fiz.length > 0 ||
          series.yur.length > 0;
        replaySessionStore.patch({ openInterestSeries: hasData ? series : null });
      } catch (err) {
        console.warn('Replay OI:', err);
        if (!cancelled) replaySessionStore.patch({ openInterestSeries: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [oiSupported, oiTokenPresent, symbol, dayFromMs, dayToMs, triggerOiHistory]);

  /**
   * Подгружает неделю реальных свечей выбранного ТФ до локальной полуночи дня.
   * Реплей текущего дня не трогает — только historyCandlesRef + перерисовка.
   */
  const loadHistoryWarmup = useCallback(
    async (opts: { symbol: string; day: string; stepSec: ReplayChartTimeframeSec; loadGen: number }) => {
      const cal = dayBoundsLocal(opts.day);
      if (!cal) return;
      historyDayStartSecRef.current = Math.floor(cal.fromMs / 1000);
      historyAbortRef.current?.abort();
      const ac = new AbortController();
      historyAbortRef.current = ac;
      // Пока грузим новый ТФ — не клеим чужие бары.
      historyCandlesRef.current = [];
      const ds = dataServiceRef.current;
      if (!ds) {
        return;
      }
      try {
        const history = await fetchReplayHistoryWarmupCandles({
          dataService: ds,
          symbol: opts.symbol,
          stepSec: opts.stepSec,
          dayFromMs: cal.fromMs,
          signal: ac.signal,
        });
        if (ac.signal.aborted || opts.loadGen !== loadGenRef.current) return;
        historyCandlesRef.current = history;
        const playheadMs = playerRef.current.getState().playheadMs;
        const live = syncReplayCandleCursor(
          candleCursorRef.current,
          loadedEventsRef.current,
          candleStepSecRef.current,
          playheadMs,
        );
        const candles = composePlaybackCandlesRef.current(live);
        replaySessionStore.patch({ candleCount: candles.length });
        chartApiRef.current?.setPlayback({ playheadMs, candles, playing: false });
      } catch {
        if (ac.signal.aborted || opts.loadGen !== loadGenRef.current) return;
        historyCandlesRef.current = [];
      }
    },
    [],
  );

  // Смена ТФ: пересобрать свечи из буфера + заново подтянуть недельную историю на этом ТФ.
  useEffect(() => {
    const events = loadedEventsRef.current;
    const playheadMs = playerRef.current.getState().playheadMs;
    if (events.length) {
      const live = syncReplayCandleCursor(
        candleCursorRef.current,
        events,
        candleStepSec,
        playheadMs,
      );
      const candles = composePlaybackCandlesRef.current(live);
      replaySessionStore.patch({ candleCount: candles.length });
      // После remount по key={candleStepSec} — два кадра: сначала API графика, потом оверлеи.
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        chartApiRef.current?.setPlayback({ playheadMs, candles, playing: false });
        chartApiRef.current?.setVolumeProfileTrades(volumeProfileTradesRef.current);
        raf2 = requestAnimationFrame(() => {
          const session = replaySessionStore.getSnapshot();
          const snap = session.strategy;
          if (strategyIdRef.current !== 'off') {
            chartApiRef.current?.setStrategyMarkers(buildReplayStrategyChartMarkers(snap));
            chartApiRef.current?.setStrategySqueezes(
              isSiIceStrategyId(snap.strategyId)
                ? snap.siIceSqueezes.map((s) => ({
                    timeMs: s.endMs,
                    side: s.side,
                    qty: s.qty,
                    minPrice: s.minPrice,
                    maxPrice: s.maxPrice,
                    count: s.count,
                  }))
                : [],
            );
            chartApiRef.current?.setImbalanceZones(
              isSiIceStrategyId(snap.strategyId)
                ? mapSiIceZonesToBoxes(snap.siIceZones, playheadMs)
                : mapImbalanceZonesToBoxes(snap.imbalanceZones),
            );
          } else {
            chartApiRef.current?.setStrategyMarkers([]);
            chartApiRef.current?.setStrategySqueezes([]);
            chartApiRef.current?.setImbalanceZones([]);
          }
          chartApiRef.current?.setVirtualLimitOrders(
            session.virtualTrade.workingOrders.map((order) => ({
              id: order.id,
              price: order.price,
              qty: order.qty,
              side: order.side,
            })),
          );
          // Remount графика сбрасывает largeTradesRef — вернуть sizes.
          const vis = detectionVisibilityRef.current;
          const batch = detectionsRef.current;
          chartApiRef.current?.setDetectionLayers({
            algos: !vis.algo
              ? []
              : twapModeRef.current === 'realtime'
                ? session.realtimeAlgos
                : batch.algos,
            largeTrades: !vis.largeTrade
              ? []
              : batch.items.filter(
                  (item): item is Extract<typeof item, { kind: 'largeTrade' }> =>
                    item.kind === 'largeTrade',
                ),
            largeTradeBaseline: detectionSettingsForRealtimeRef.current.largeTradeMinLots,
            densities: !vis.density
              ? []
              : batch.items.filter(
                  (item): item is Extract<typeof item, { kind: 'density' }> =>
                    item.kind === 'density',
                ),
          });
        });
      });
      const symbolNow = symbolRef.current;
      const dayNow = dayRef.current;
      if (symbolNow && dayNow) {
        void loadHistoryWarmup({
          symbol: symbolNow,
          day: dayNow,
          stepSec: candleStepSec,
          loadGen: loadGenRef.current,
        });
      }
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    return undefined;
    // day — через dayRef: при смене дня историю грузит loadDay.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- смена ТФ / возврат на свечи
  }, [candleStepSec, chartMode, loadHistoryWarmup]);

  // Кластеры после remount / смены дня: плеер уже держит префикс сделок.
  useEffect(() => {
    if (chartMode !== 'cluster') return undefined;
    const apply = () => {
      const state = playerRef.current.getState();
      clusterChartApiRef.current?.setPlayback({
        playheadMs: state.playheadMs,
        trades: state.trades,
        playing: state.playing,
      });
    };
    apply();
    const raf = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(raf);
  }, [chartMode, ready, symbol, day, priceTick]);

  useEffect(() => {
    let cancelled = false;
    replaySessionStore.patch({ priceTick: null });
    replaySessionStore.patch({ pnlScale: null });
    const ticker = symbol.trim();
    if (!ticker) return;

    /** SI/GOLD: без pricestep считаем ₽/шаг = minstep; CNYRUB (<0.1) — дефолт 0.5 ₽. */
    const scaleFromMinstep = (minstep: number | null): ReplayMoexPnlScale | null => {
      if (minstep == null || !(minstep > 0)) return null;
      if (minstep >= 0.1) return { priceStep: minstep, stepPrice: minstep };
      return null;
    };

    const applyScale = (scale: ReplayMoexPnlScale | null, minstepFallback: number | null) => {
      if (cancelled) return;
      const resolved = scale ?? scaleFromMinstep(minstepFallback);
      replaySessionStore.patch({ pnlScale: resolved });
      replaySessionStore.patch({ priceTick: resolved?.priceStep ?? minstepFallback });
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

  /** Знаков цены: minstep с API, иначе инференс по детекциям. */
  const detectionPriceDecimals = useMemo(() => {
    if (priceTick != null && priceTick > 0) {
      return countScalpingOrderbookPriceDecimals(priceTick);
    }
    const prices: number[] = [];
    for (const item of detections.items) {
      if (item.kind === 'iceberg' || item.kind === 'density') {
        if (Number.isFinite(item.price) && item.price > 0) prices.push(item.price);
      } else if (item.kind === 'largeTrade') {
        if (Number.isFinite(item.minPrice) && item.minPrice > 0) prices.push(item.minPrice);
        if (Number.isFinite(item.maxPrice) && item.maxPrice > 0) prices.push(item.maxPrice);
      }
    }
    for (const level of replaySessionStore.getSnapshot().realtimeIceV2) {
      if (Number.isFinite(level.price) && level.price > 0) prices.push(level.price);
    }
    if (prices.length === 0) return 2;
    return countScalpingOrderbookPriceDecimals(inferScalpingOrderbookFillTick(prices));
  }, [detections.items, priceTick]);

  const onToggleDetectionKind = (kind: ReplayDetectionKind) => {
    if (!symbol) return;
    const next = { ...detectionVisibility, [kind]: !detectionVisibility[kind] };
    replaySessionStore.patch({ detectionVisibilityMap: upsertReplayDetectionVisibility(symbol, next) });
  };

  const availableDayKeys = useMemo(() => new Set(days.map((item) => item.day)), [days]);

  const selectedDayMeta = useMemo(
    () => days.find((item) => item.day === day) ?? null,
    [days, day],
  );

  /** Каунтеры дня после /replay/day-stats (availability без counts даёт 0). */
  const selectedDayHasCounts = Boolean(
    selectedDayMeta &&
      (selectedDayMeta.tradeCount > 0 || selectedDayMeta.orderbookCount > 0),
  );

  const selectedDayDate = useMemo(() => (day ? parseReplayDayString(day) : undefined), [day]);

  const calendarDefaultMonth = useMemo(() => {
    if (selectedDayDate) return selectedDayDate;
    const last = days[days.length - 1];
    return (last ? parseReplayDayString(last.day) : undefined) ?? new Date();
  }, [selectedDayDate, days]);

  /** Соседний доступный день (±1 календарный, пропуск пустых). */
  const shiftAvailableDay = useCallback(
    (delta: -1 | 1) => {
      if (!day || availableDayKeys.size === 0) return;
      const start = parseReplayDayString(day);
      if (!start) return;
      const cursor = new Date(start.getTime());
      for (let step = 0; step < 400; step += 1) {
        cursor.setDate(cursor.getDate() + delta);
        const key = formatReplayDayString(cursor);
        if (availableDayKeys.has(key)) {
          replaySessionStore.patch({ day: key });
          return;
        }
      }
    },
    [availableDayKeys, day],
  );

  const canShiftDayPrev = useMemo(
    () => Boolean(day && days.some((item) => item.day < day)),
    [days, day],
  );

  const canShiftDayNext = useMemo(
    () => Boolean(day && days.some((item) => item.day > day)),
    [days, day],
  );

  const onSaveDetectionSettings = (next: MoexDetectionTickerSettings) => {
    if (!symbol) return;
    upsertMoexDetectionTickerSettings(symbol, next);
    replaySessionStore.patch({ detectionSettingsMap: loadMoexDetectionSettingsMap() });
  };

  const speedRef = useRef(speed);
  speedRef.current = speed;

  /**
   * Буфер стакана как YouTube: окно lookback+ahead от playhead.
   * При паузе — только force (seek / старт дня); при play — prefetch вперёд.
   */
  const ensureOrderbookBuffer = useCallback(
    async (opts: {
      playheadMs: number;
      /** seek / старт дня — грузим даже на паузе */
      force: boolean;
      /** prefetch только если playing */
      prefetch?: boolean;
    }) => {
      const symbolForFetch = symbolRef.current;
      const { fromMs: dayFromMs, toMs: dayToMs } = dayBoundsRef.current;
      const playheadMs = opts.playheadMs;
      if (!symbolForFetch || !(playheadMs > 0) || !(dayToMs > dayFromMs)) return;
      // Пока грузим «стакан дня» — не гоняем параллельное YouTube-окно (гонка abort).
      if (loadingOrderbooksDayRef.current) return;

      const playing = playerRef.current.getState().playing;
      if (!opts.force && !playing) return;
      if (!opts.force && orderbookFetchInFlightRef.current) return;

      const bookMissing = playerRef.current.getState().book == null;
      // Пустой book у playhead / дыра в coverage — догружаем frames.
      // После «стакан дня» coverage прорежен; окно всё равно нужно для плотного UI.
      const needsSeek =
        orderbookNeedsSeekFetch(orderbookCoverageRef.current, playheadMs) ||
        ((opts.force || playing) && bookMissing);

      let framesAtMs = 0;
      let framesBefore = 0;
      let framesAfter = 0;
      if (needsSeek) {
        framesAtMs = playheadMs;
        framesBefore = REPLAY_ORDERBOOK_FRAMES_BEFORE;
        // На паузе — меньше кадров вперёд: быстрее первый BBO.
        framesAfter =
          opts.force && !playing
            ? Math.min(800, REPLAY_ORDERBOOK_FRAMES_AFTER)
            : REPLAY_ORDERBOOK_FRAMES_AFTER;
      } else if (opts.prefetch && playing) {
        const bufferedAhead = orderbookAheadBufferedMs(orderbookCoverageRef.current, playheadMs);
        if (bufferedAhead >= REPLAY_ORDERBOOK_PREFETCH_WHEN_REMAINING_MS) return;
        if (playheadMs >= dayToMs - 200) return;
        framesAtMs = playheadMs + Math.max(0, bufferedAhead);
        framesBefore = 0;
        framesAfter = REPLAY_ORDERBOOK_FRAMES_AFTER;
      }
      if (!(framesAtMs > 0) || (framesBefore <= 0 && framesAfter <= 0)) return;

      seekOrderbookAbortRef.current?.abort();
      const fetchGen = ++orderbookFetchGenRef.current;
      orderbookFetchInFlightRef.current = true;
      const ac = new AbortController();
      seekOrderbookAbortRef.current = ac;

      flushTimelineCoverage({
        orderbooksLoadingFromMs: Math.max(dayFromMs, framesAtMs - 60_000),
        orderbooksLoadingToMs: Math.min(dayToMs, framesAtMs + 120_000),
      });

      try {
        const page = await fetchReplayOrderbookFrames({
          symbol: symbolForFetch,
          day: dayRef.current || undefined,
          atMs: framesAtMs,
          before: framesBefore,
          after: framesAfter,
          signal: ac.signal,
        });
        if (ac.signal.aborted || fetchGen !== orderbookFetchGenRef.current) return;

        const obEvents = page.events.filter((event) => isUsableReplayOrderbookEvent(event));
        const seed = isUsableReplayOrderbookEvent(page.initialOrderbook ?? null)
          ? page.initialOrderbook
          : null;
        if (obEvents.length === 0 && !seed) {
          flushTimelineCoverage({
            orderbooksLoadingFromMs: null,
            orderbooksLoadingToMs: null,
          });
          return;
        }

        playerRef.current.integrateEvents({
          events: obEvents,
          initialOrderbook: seed,
        });

        if (obEvents.length > 0) {
          const existingKeys = new Set(
            loadedEventsRef.current
              .filter((event) => event.kind === 'orderbook' || Boolean(event.orderbook))
              .map((event) => event.t),
          );
          const fresh = obEvents.filter((event) => !existingKeys.has(event.t));
          if (fresh.length > 0) {
            loadedEventsRef.current = [...loadedEventsRef.current, ...fresh];
            replaySessionStore.patch({
              iceV2BookGen: replaySessionStore.getSnapshot().iceV2BookGen + 1,
            });
          }
          const extentFrom = Date.parse(obEvents[0].t);
          const extentTo = Date.parse(obEvents[obEvents.length - 1].t);
          if (Number.isFinite(extentFrom) && Number.isFinite(extentTo)) {
            orderbookCoverageRef.current = appendOrderbookCoverage(orderbookCoverageRef.current, {
              fromMs: extentFrom,
              toMs: extentTo + 1,
            });
          }
        }

        flushTimelineCoverage({
          orderbooksLoadingFromMs: null,
          orderbooksLoadingToMs: null,
        });
        {
      const st = playerRef.current.getState();
      replaySessionStore.patch({
        playheadMs: st.playheadMs,
        playing: st.playing,
        eventCount: st.eventCount,
        tradeEventCount: st.tradeEventCount,
        clusterCount: st.clusters.length,
        markPrice: resolveReplayVirtualMarkPrice(st.book),
      });
    }
        if (opts.force) {
          replaySessionStore.patch({
            orderbookRecenterKey: replaySessionStore.getSnapshot().orderbookRecenterKey + 1,
          });
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (fetchGen !== orderbookFetchGenRef.current) return;
        flushTimelineCoverage({
          orderbooksLoadingFromMs: null,
          orderbooksLoadingToMs: null,
        });
      } finally {
        if (seekOrderbookAbortRef.current === ac) {
          seekOrderbookAbortRef.current = null;
        }
        if (fetchGen === orderbookFetchGenRef.current) {
          orderbookFetchInFlightRef.current = false;
        }
      }
    },
    [flushTimelineCoverage],
  );

  ensureOrderbookBufferRef.current = ensureOrderbookBuffer;

  /**
   * Серверный пересчёт ice/TWAP/крупных за день → CH, затем refetch в UI.
   */
  const runDetectionsBackfill = useCallback(async () => {
    const symbolForFetch = symbolRef.current;
    const dayForFetch = day;
    if (!ready || !symbolForFetch || !dayForFetch || backfillingDetections) return;
    replaySessionStore.patch({ backfillingDetections: true });
    replaySessionStore.patch({ error: null });
    try {
      await postReplayDetectionsBackfill({ symbol: symbolForFetch, day: dayForFetch });
      replaySessionStore.patch({
        detectionsReloadKey: replaySessionStore.getSnapshot().detectionsReloadKey + 1,
      });
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      replaySessionStore.patch({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      replaySessionStore.patch({ backfillingDetections: false });
    }
  }, [backfillingDetections, day, ready]);

  /**
   * Подгрузить сделки соседних CNY-инструментов → TWAP → переливы.
   */
  const runLoadTwapTransfers = useCallback(async () => {
    const symbolForFetch = symbolRef.current;
    const dayForFetch = day;
    const { fromMs, toMs } = dayBoundsRef.current;
    if (
      !ready ||
      !symbolForFetch ||
      !dayForFetch ||
      !(toMs > fromMs) ||
      !isReplayCnyTransferSymbol(symbolForFetch) ||
      loadingTwapTransfers
    ) {
      return;
    }
    twapTransfersAbortRef.current?.abort();
    const ac = new AbortController();
    twapTransfersAbortRef.current = ac;
    replaySessionStore.patch({
      loadingTwapTransfers: true,
      error: null,
      twapTransferByKey: new Map(),
      twapTransferCount: 0,
    });
    try {
      const settingsMap = replaySessionStore.getSnapshot().detectionSettingsMap;
      const result = await loadReplayCnyTwapTransfers({
        symbol: symbolForFetch,
        day: dayForFetch,
        fromMs,
        toMs,
        currentAlgos: detectionsRef.current.algos,
        settingsForSymbol: (peerSymbol) =>
          getMoexDetectionTickerSettings(settingsMap, peerSymbol),
        signal: ac.signal,
      });
      if (ac.signal.aborted) return;
      replaySessionStore.patch({
        twapTransferByKey: result.byKey,
        twapTransferCount: result.transferCount,
        loadingTwapTransfers: false,
      });
    } catch (err: unknown) {
      if (ac.signal.aborted) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      replaySessionStore.patch({
        loadingTwapTransfers: false,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (twapTransfersAbortRef.current === ac) {
        twapTransfersAbortRef.current = null;
      }
      if (!ac.signal.aborted) {
        replaySessionStore.patch({ loadingTwapTransfers: false });
      }
    }
  }, [day, loadingTwapTransfers, ready]);

  /**
   * Стакан за весь день (прореженный) — ручной fallback.
   * Сделки уже в буфере; грузим только stream=orderbooks.
   * Плотный стакан у playhead по-прежнему догружает YouTube-окно (frames).
   */
  const loadFullDayOrderbooks = useCallback(async () => {
    const symbolForFetch = symbolRef.current;
    const { fromMs: dayFromMs, toMs: dayToMs } = dayBoundsRef.current;
    if (!ready || !symbolForFetch || !(dayToMs > dayFromMs)) return;
    if (orderbookDayLoadedRef.current || loadingOrderbooksDayRef.current) return;
    if (loadingRun || loadingTail) return;

    seekOrderbookAbortRef.current?.abort();
    orderbookFetchGenRef.current += 1;
    orderbookFetchInFlightRef.current = false;
    orderbookDayAbortRef.current?.abort();
    const ac = new AbortController();
    orderbookDayAbortRef.current = ac;
    loadingOrderbooksDayRef.current = true;
    replaySessionStore.patch({ loadingOrderbooksDay: true });
    replaySessionStore.patch({ error: null });

    const tradesOnly = loadedEventsRef.current.filter(
      (event) => event.kind === 'trade' || Boolean(event.trade),
    );
    let dayBuffer = {
      trades: tradesOnly,
      orderbooks: [] as ReplayTimelineEvent[],
    };
    let orderbooksDone = false;
    let gotFirstOb = false;
    let pagesLoaded = 0;
    let lastIceBumpPages = 0;

    flushTimelineCoverage({
      orderbooksLoadingFromMs: dayFromMs,
      orderbooksLoadingToMs: dayFromMs,
      orderbooksLoadingStyle: 'remainder',
    });

    const yieldToBrowser = () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });

    const applyObSnapshot = (
      snapshot: ReturnType<typeof appendReplayLoadStreamPage>,
      seed: ReplayTimelineEvent | null,
    ) => {
      dayBuffer = snapshot.day;
      loadedEventsRef.current = snapshot.events;
      // Реальное coverage (не «весь день») — иначе seek после обрыва думает, что OB есть.
      orderbookCoverageRef.current = snapshot.orderbooksCoverage;
      if (snapshot.orderbooksDelta.length > 0 || seed) {
        playerRef.current.integrateEvents({
          events: snapshot.orderbooksDelta,
          initialOrderbook: seed ?? undefined,
        });
      }
    };

    try {
      await fetchReplayEventsPages({
        symbol: symbolForFetch,
        day: dayRef.current || undefined,
        from: new Date(dayFromMs).toISOString(),
        to: new Date(dayToMs).toISOString(),
        direction: 'asc',
        stream: 'orderbooks',
        signal: ac.signal,
        onPage: async (page) => {
          if (ac.signal.aborted) return;
          if (!page.hasMore) orderbooksDone = true;
          pagesLoaded += 1;

          const pageEvents = page.events.filter((event) => isUsableReplayOrderbookEvent(event));
          const snapshot = appendReplayLoadStreamPage({
            day: dayBuffer,
            stream: 'orderbooks',
            pageEvents,
          });
          const seed =
            !gotFirstOb && isUsableReplayOrderbookEvent(page.initialOrderbook ?? null)
              ? page.initialOrderbook
              : null;
          applyObSnapshot(snapshot, seed);
          gotFirstOb = true;

          flushTimelineCoverage({
            orderbooksLoadingFromMs: orderbooksDone ? null : dayFromMs,
            orderbooksLoadingToMs: orderbooksDone
              ? null
              : (snapshot.orderbooksExtent?.to ?? dayFromMs),
            orderbooksLoadingStyle: 'remainder',
          });

          // Периодически пересобираем ice — иначе ices появляются только в самом конце.
          if (pagesLoaded - lastIceBumpPages >= 8) {
            lastIceBumpPages = pagesLoaded;
            replaySessionStore.patch({
              iceV2BookGen: replaySessionStore.getSnapshot().iceV2BookGen + 1,
            });
          }

          {
            const st = playerRef.current.getState();
            replaySessionStore.patch({
              playheadMs: st.playheadMs,
              playing: st.playing,
              eventCount: st.eventCount,
              tradeEventCount: st.tradeEventCount,
              clusterCount: st.clusters.length,
              markPrice: resolveReplayVirtualMarkPrice(st.book),
            });
          }
          await yieldToBrowser();
        },
      });

      if (ac.signal.aborted) {
        replaySessionStore.patch({
          iceV2BookGen: replaySessionStore.getSnapshot().iceV2BookGen + 1,
        });
        return;
      }

      const obCount = dayBuffer.orderbooks.length;
      const extentTo = dayBuffer.orderbooks.length
        ? Date.parse(dayBuffer.orderbooks[dayBuffer.orderbooks.length - 1]!.t)
        : 0;
      // Хвост дня: не дальше 10 мин от конца окна (или от последней сделки).
      const tradesTo = tradesCoverageRef.current.reduce(
        (max, seg) => Math.max(max, seg.toMs),
        dayFromMs,
      );
      const targetEnd = Math.min(dayToMs, Math.max(tradesTo, dayFromMs));
      const coverageOk =
        obCount > 0 && Number.isFinite(extentTo) && targetEnd - extentTo <= 10 * 60_000;

      // Полный rebuild плеера из merged day — надёжнее кучи integrate по страницам.
      playerRef.current.replaceEvents({ events: loadedEventsRef.current });
      replaySessionStore.patch({
        iceV2BookGen: replaySessionStore.getSnapshot().iceV2BookGen + 1,
      });

      if (!coverageOk) {
        replaySessionStore.patch({ error: 
          obCount === 0
            ? 'Стакан дня: пустой ответ API'
            : `Стакан дня загружен частично (${obCount} снимков) — окно у playhead догрузится при seek`,
         });
        orderbookDayLoadedRef.current = false;
        replaySessionStore.patch({ orderbookDayLoaded: false });
      } else {
        orderbookDayLoadedRef.current = true;
        replaySessionStore.patch({ orderbookDayLoaded: true });
      }

      flushTimelineCoverage({
        orderbooksLoadingFromMs: null,
        orderbooksLoadingToMs: null,
      });
      {
        const st = playerRef.current.getState();
        replaySessionStore.patch({
          playheadMs: st.playheadMs,
          playing: st.playing,
          eventCount: st.eventCount,
          tradeEventCount: st.tradeEventCount,
          clusterCount: st.clusters.length,
          markPrice: resolveReplayVirtualMarkPrice(st.book),
        });
      }
      // Плотный стакан у текущего playhead (день прорежен).
      void ensureOrderbookBufferRef.current?.({
        playheadMs: playerRef.current.getState().playheadMs,
        force: true,
      });
    } catch (err: unknown) {
      replaySessionStore.patch({
        iceV2BookGen: replaySessionStore.getSnapshot().iceV2BookGen + 1,
      });
      if (err instanceof DOMException && err.name === 'AbortError') return;
      replaySessionStore.patch({ error: err instanceof Error ? err.message : String(err) });
      flushTimelineCoverage({
        orderbooksLoadingFromMs: null,
        orderbooksLoadingToMs: null,
      });
    } finally {
      if (orderbookDayAbortRef.current === ac) {
        orderbookDayAbortRef.current = null;
      }
      loadingOrderbooksDayRef.current = false;
      replaySessionStore.patch({ loadingOrderbooksDay: false });
    }
  }, [ready, loadingRun, loadingTail, flushTimelineCoverage]);

  const loadDay = useCallback(async (nextSymbol: string, nextDay: string, dayMeta?: ReplayDayAvailability | null) => {
    const gen = ++loadGenRef.current;
    windowAbortRef.current?.abort();
    try {
      await ensureReplayApiBaseUrl();
    } catch (err: unknown) {
      if (gen !== loadGenRef.current) return;
      replaySessionStore.patch({
        error: err instanceof Error ? err.message : String(err),
        ready: false,
        loadingRun: false,
      });
      return;
    }
    if (gen !== loadGenRef.current) return;
    seekOrderbookAbortRef.current?.abort();
    orderbookDayAbortRef.current?.abort();
    orderbookDayAbortRef.current = null;
    orderbookDayLoadedRef.current = false;
    loadingOrderbooksDayRef.current = false;
    replaySessionStore.patch({ orderbookDayLoaded: false });
    replaySessionStore.patch({ loadingOrderbooksDay: false });
    const wAc = new AbortController();
    windowAbortRef.current = wAc;
    replaySessionStore.patch({ error: null });
    replaySessionStore.patch({ ready: false });
    loadedEventsRef.current = [];
    coverageRef.current = [];
    tradesCoverageRef.current = [];
    orderbookCoverageRef.current = [];
    volumeProfileTradesRef.current = [];
    historyCandlesRef.current = [];
    historyAbortRef.current?.abort();
    historyAbortRef.current = null;
    candleCursorRef.current = createReplayCandleCursor(candleStepSecRef.current);
    twapTransfersAbortRef.current?.abort();
    twapTransfersAbortRef.current = null;
    replaySessionStore.resetPlayback();
    tradeLockedRef.current = false;
    replaySessionStore.patch({ orderbookSessionKey: '' });
    orderbookFetchInFlightRef.current = false;
    orderbookFetchGenRef.current += 1;
    tradesLoadingRangeRef.current = null;
    orderbooksLoadingRangeRef.current = null;
    timelineApiRef.current?.setCoverage(CLEAR_TIMELINE_COVERAGE);
    chartApiRef.current?.setVolumeProfileTrades(EMPTY_VP_TRADES);
    clusterChartApiRef.current?.reset();
    playerRef.current.pause();

    const dayWindow = resolveReplayLoadWindow({
      day: nextDay,
      minTime: dayMeta?.minTime,
      maxTime: dayMeta?.maxTime,
    });
    if (!nextSymbol || !dayWindow) {
      replaySessionStore.patch({ error: 'Выберите инструмент и день' });
      return;
    }

    symbolRef.current = nextSymbol;
    dayBoundsRef.current = {
      fromMs: dayWindow.timelineFromMs,
      toMs: dayWindow.timelineToMs,
    };
    const calBounds = dayBoundsLocal(nextDay);
    historyDayStartSecRef.current = Math.floor(
      (calBounds?.fromMs ?? dayWindow.timelineFromMs) / 1000,
    );
    replaySessionStore.patch({ dayFromMs: dayWindow.timelineFromMs });
    replaySessionStore.patch({ dayToMs: dayWindow.timelineToMs });
    replaySessionStore.patch({ loadingRun: true });
    void loadHistoryWarmup({
      symbol: nextSymbol,
      day: nextDay,
      stepSec: candleStepSecRef.current,
      loadGen: gen,
    });
    playerRef.current.load({
      events: [],
      fromMs: dayWindow.timelineFromMs,
      toMs: dayWindow.timelineToMs,
      playheadMs: dayWindow.timelineFromMs,
    });
    playerRef.current.setSpeed(speedRef.current);
    {
      const st = playerRef.current.getState();
      replaySessionStore.patch({
        playheadMs: st.playheadMs,
        playing: st.playing,
        eventCount: st.eventCount,
        tradeEventCount: st.tradeEventCount,
        clusterCount: st.clusters.length,
        markPrice: resolveReplayVirtualMarkPrice(st.book),
      });
    }
    flushTimelineCoverage({
      tradesLoadingFromMs: dayWindow.timelineFromMs,
      tradesLoadingToMs: dayWindow.timelineFromMs,
      orderbooksLoadingFromMs: null,
      orderbooksLoadingToMs: null,
    });

    const startPlayerFromTrades = (events: ReplayTimelineEvent[]) => {
      const segs = buildReplayCoverageSegments(events, 60_000);
      const firstTrade = events.find((event) => Boolean(event.trade) || event.kind === 'trade');
      let startMs = events.length > 0 ? Date.parse(events[0].t) : dayWindow.timelineFromMs;
      if (firstTrade) {
        const tradeMs = Date.parse(firstTrade.t);
        if (Number.isFinite(tradeMs)) startMs = tradeMs;
      } else if (segs.length > 0) {
        startMs = segs[0].fromMs;
      }

      playerRef.current.load({
        events,
        fromMs: dayWindow.timelineFromMs,
        toMs: dayWindow.timelineToMs,
        playheadMs: startMs,
      });
      playerRef.current.setSpeed(speedRef.current);
      playerRef.current.pause();
      {
      const st = playerRef.current.getState();
      replaySessionStore.patch({
        playheadMs: st.playheadMs,
        playing: st.playing,
        eventCount: st.eventCount,
        tradeEventCount: st.tradeEventCount,
        clusterCount: st.clusters.length,
        markPrice: resolveReplayVirtualMarkPrice(st.book),
      });
    }
      return startMs;
    };

    const yieldToBrowser = () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });

    let gotFirst = false;
    let dayBuffer = createReplayLoadDayBuffer();
    let tradesDone = false;

    try {
      await fetchReplayEventsPages({
        symbol: nextSymbol,
        day: nextDay,
        from: new Date(dayWindow.fromMs).toISOString(),
        to: new Date(dayWindow.toMs).toISOString(),
        direction: 'asc',
        stream: 'trades',
        signal: wAc.signal,
        onPage: async (page) => {
          if (gen !== loadGenRef.current) return;
          if (!page.hasMore) tradesDone = true;

          const snapshot = appendReplayLoadStreamPage({
            day: dayBuffer,
            stream: 'trades',
            pageEvents: page.events,
          });
          dayBuffer = snapshot.day;
          loadedEventsRef.current = snapshot.events;
          coverageRef.current = snapshot.tradesCoverage;
          tradesCoverageRef.current = snapshot.tradesCoverage;
          volumeProfileTradesRef.current = snapshot.vpTrades;

          flushTimelineCoverage({
            tradesLoadingFromMs: tradesDone ? null : dayWindow.timelineFromMs,
            tradesLoadingToMs: tradesDone
              ? null
              : (snapshot.tradesExtent?.to ?? dayWindow.timelineFromMs),
          });
          chartApiRef.current?.setVolumeProfileTrades(snapshot.vpTrades);
          replaySessionStore.patch({ loadingTail: !tradesDone });

          if (!gotFirst) {
            if (snapshot.events.length === 0) return;
            gotFirst = true;
            const startMs = startPlayerFromTrades(snapshot.events);
            replaySessionStore.patch({ orderbookSessionKey: `${nextSymbol}-${nextDay}-${gen}` });
            replaySessionStore.patch({ ready: true });
            replaySessionStore.patch({ loadingRun: false });
            {
              const ph = playerRef.current.getState().playheadMs || startMs;
              const live = syncReplayCandleCursor(
                candleCursorRef.current,
                loadedEventsRef.current,
                candleStepSecRef.current,
                ph,
              );
              const candles = composePlaybackCandlesRef.current(live);
              replaySessionStore.patch({ candleCount: candles.length });
              chartApiRef.current?.setPlayback({ playheadMs: ph, candles, playing: false });
            }
            await yieldToBrowser();
            // Стартовый буфер стакана от playhead (await — не теряем abort гонкой с хвостом сделок).
            await ensureOrderbookBuffer({
              playheadMs: playerRef.current.getState().playheadMs || startMs,
              force: true,
            });
            return;
          }

          playerRef.current.integrateEvents({ events: page.events });
          await yieldToBrowser();
        },
      });

      if (gen !== loadGenRef.current) return;
      if (!gotFirst) {
        replaySessionStore.patch({ error: 'В выбранном дне нет сделок для этого инструмента' });
        replaySessionStore.patch({ ready: false });
        timelineApiRef.current?.setCoverage(CLEAR_TIMELINE_COVERAGE);
        return;
      }
      tradesDone = true;
      pushLoadedVisuals(loadedEventsRef.current, { syncCandleCount: true });
    } catch (err: unknown) {
      if (gen !== loadGenRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      replaySessionStore.patch({ error: err instanceof Error ? err.message : String(err) });
      if (!gotFirst) {
        replaySessionStore.patch({ ready: false });
        timelineApiRef.current?.setCoverage(CLEAR_TIMELINE_COVERAGE);
      }
    } finally {
      if (windowAbortRef.current === wAc) {
        windowAbortRef.current = null;
      }
      if (gen !== loadGenRef.current) return;
      replaySessionStore.patch({ loadingRun: false });
      if (tradesDone) {
        replaySessionStore.patch({ loadingTail: false });
        pushLoadedVisuals(loadedEventsRef.current, { syncCandleCount: true });
      } else if (gotFirst) {
        flushTimelineCoverage({
          tradesLoadingFromMs: dayWindow.timelineFromMs,
          tradesLoadingToMs:
            tradesCoverageRef.current.length > 0
              ? tradesCoverageRef.current[tradesCoverageRef.current.length - 1].toMs
              : dayWindow.timelineFromMs,
        });
        replaySessionStore.patch({ loadingTail: true });
      }
    }
  }, [ensureOrderbookBuffer, flushTimelineCoverage, loadHistoryWarmup, pushLoadedVisuals]);

  // Автозагрузка событий + каунтеры дня (отдельно от списка дней).
  useEffect(() => {
    if (!symbol || !day) return;
    const dayMeta = daysRef.current.find((item) => item.day === day) ?? null;
    void loadDay(symbol, day, dayMeta);

    const statsAc = new AbortController();
    fetchReplayDayStats(symbol, day, statsAc.signal)
      .then((stats) => {
        {
          const prev = replaySessionStore.getSnapshot().days;
          replaySessionStore.patch({
            days: prev.map((item) => (item.day === stats.day ? { ...item, ...stats } : item)),
          });
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Каунтеры опциональны — не блокируем реплей.
      });

    return () => {
      statsAc.abort();
      // Прерываем догрузку при смене дня / unmount (Strict Mode тоже).
      loadGenRef.current += 1;
      windowAbortRef.current?.abort();
      windowAbortRef.current = null;
      seekOrderbookAbortRef.current?.abort();
      seekOrderbookAbortRef.current = null;
      orderbookDayAbortRef.current?.abort();
      orderbookDayAbortRef.current = null;
      historyAbortRef.current?.abort();
      historyAbortRef.current = null;
    };
  }, [symbol, day, loadDay]);

  const onTogglePlay = () => {
    if (playerRef.current.getState().playing) playerRef.current.pause();
    else playerRef.current.play();
  };

  const onSpeedChange = (next: ReplaySpeed) => {
    replaySessionStore.patch({ speed: next });
    playerRef.current.setSpeed(next);
  };

  const onSeekMs = (ms: number) => {
    if (!(dayToMs > dayFromMs)) return;
    const clamped = Math.min(Math.max(ms, dayFromMs), dayToMs);
    playerRef.current.seek(clamped);
    timelineApiRef.current?.setPlayheadMs(clamped);
    // Пока пауза — keepBboVisible только слегка двигает окно; без recenter сделки/BBO
    // могут остаться вне кадра до Play (когда стакан «догоняет» тиками).
    replaySessionStore.patch({
      orderbookRecenterKey: replaySessionStore.getSnapshot().orderbookRecenterKey + 1,
    });
    void ensureOrderbookBuffer({ playheadMs: clamped, force: true });
  };

  /** Seek из панели детекций (recenter уже в onSeekMs). */
  const onSeekDetectionMs = (ms: number) => {
    onSeekMs(ms);
  };

  const onStrategyChange = (id: ReplayStrategyId) => {
    saveReplayStrategyId(id);
    replaySessionStore.patch({ strategyId: id });
  };

  const onQuickVolumeChange = useCallback((volume: number) => {
    quickVolumeRef.current = volume > 0 ? volume : 1;
  }, []);

  const syncVirtualLimitLines = useCallback((snap: ReplayVirtualTradeSnapshot) => {
    chartApiRef.current?.setVirtualLimitOrders(
      snap.workingOrders.map((order) => ({
        id: order.id,
        price: order.price,
        qty: order.qty,
        side: order.side,
      })),
    );
  }, []);

  const enforceDrawdownAfterSnap = useCallback(
    (engine: ReplayVirtualTradeEngine, snap: ReplayVirtualTradeSnapshot, playheadMs: number) => {
      if (tradeLockedRef.current) return snap;
      const mark = resolveReplayVirtualMarkPrice(playerRef.current.getState().book);
      const dayRub = replayVirtualDayPnlRub(snap, mark, pnlScaleRef.current);
      if (!isReplayVirtualDrawdownBreached(dayRub)) return snap;
      const closePrice = mark ?? snap.position?.avgPrice ?? 0;
      const flat = flattenReplayVirtualSession(engine, { atMs: playheadMs, markPrice: closePrice });
      tradeLockedRef.current = true;
      replaySessionStore.patch({ tradeLocked: true });
      syncVirtualLimitLines(flat);
      return flat;
    },
    [syncVirtualLimitLines],
  );

  const onBookTradeClick = useCallback(
    (hit: { price: number; side: ScalpingOrderbookLadderSide; button: 'left' | 'right' }) => {
      const engine = virtualTradeEngineRef.current;
      if (!engine || !ready || tradeLockedRef.current) return;
      const qty = quickVolumeRef.current;
      if (!(qty > 0) || !(hit.price > 0)) return;
      const action = resolveReplayVirtualClickAction(hit.side, hit.button);
      const playheadMs = playerRef.current.getState().playheadMs;
      let snap = placeReplayVirtualOrder(engine, {
        atMs: playheadMs,
        side: action.orderSide,
        kind: action.kind,
        price: hit.price,
        qty,
      });
      snap = enforceDrawdownAfterSnap(engine, snap, playheadMs);
      replaySessionStore.patch({ virtualTrade: snap });
      syncVirtualLimitLines(snap);
    },
    [enforceDrawdownAfterSnap, ready, syncVirtualLimitLines],
  );

  /**
   * Alt + клик на графике: лимитка объёмом из стакана.
   * ЛКМ → buy, ПКМ → sell.
   */
  const onChartAltLimitClick = useCallback(
    (price: number, side: 'buy' | 'sell') => {
      const engine = virtualTradeEngineRef.current;
      if (!engine || !ready || tradeLockedRef.current) return;
      const qty = quickVolumeRef.current;
      if (!(qty > 0) || !(price > 0)) return;
      const playheadMs = playerRef.current.getState().playheadMs;
      let snap = placeReplayVirtualOrder(engine, {
        atMs: playheadMs,
        side,
        kind: 'limit',
        price,
        qty,
      });
      snap = enforceDrawdownAfterSnap(engine, snap, playheadMs);
      replaySessionStore.patch({ virtualTrade: snap });
      syncVirtualLimitLines(snap);
    },
    [enforceDrawdownAfterSnap, ready, syncVirtualLimitLines],
  );

  const onResetVirtualTradeSession = useCallback(() => {
    const engine = virtualTradeEngineRef.current;
    if (engine) {
      clearReplayVirtualTradePlacements(engine);
    }
    tradeLockedRef.current = false;
    replaySessionStore.patch({ tradeLocked: false });
    const playheadMs = playerRef.current.getState().playheadMs;
    const snap = engine
      ? rebuildReplayVirtualTradeSnapshot(engine, playheadMs)
      : emptyReplayVirtualTradeSnapshot();
    replaySessionStore.patch({ virtualTrade: snap });
    syncVirtualLimitLines(snap);
  }, [syncVirtualLimitLines]);

  const onCancelVirtualOrder = useCallback(
    (order: { price: number; side: 'buy' | 'sell' }) => {
      const engine = virtualTradeEngineRef.current;
      if (!engine || !ready) return;
      const playheadMs = playerRef.current.getState().playheadMs;
      const snap = cancelReplayVirtualLimitOrder(engine, {
        atMs: playheadMs,
        price: order.price,
        side: order.side,
      });
      replaySessionStore.patch({ virtualTrade: snap });
      chartApiRef.current?.setVirtualLimitOrders(
        snap.workingOrders.map((item) => ({
          id: item.id,
          price: item.price,
          qty: item.qty,
          side: item.side,
        })),
      );
    },
    [ready],
  );

  const onMoveVirtualOrder = useCallback(
    (order: { id: string }, price: number) => {
      const engine = virtualTradeEngineRef.current;
      if (!engine || !ready || tradeLockedRef.current) return;
      if (!(price > 0) || !order.id) return;
      const playheadMs = playerRef.current.getState().playheadMs;
      let snap = moveReplayVirtualLimitOrder(engine, {
        atMs: playheadMs,
        orderId: order.id,
        price,
      });
      snap = enforceDrawdownAfterSnap(engine, snap, playheadMs);
      replaySessionStore.patch({ virtualTrade: snap });
      syncVirtualLimitLines(snap);
    },
    [enforceDrawdownAfterSnap, ready, syncVirtualLimitLines],
  );

  const onWorkingOrderCancel = useCallback(
    (order: { price: number; side: 'buy' | 'sell' }) => {
      onCancelVirtualOrder(order);
    },
    [onCancelVirtualOrder],
  );

  const pickingRandomDay = useReplaySessionStore((s) => s.pickingRandomDay);

  const onRandomDayClick = useCallback(() => {
    if (pickingRandomDay || loadingDays || daysRef.current.length === 0) return;
    replaySessionStore.patch({ pickingRandomDay: true, error: null });
    try {
      const pool = daysRef.current.filter((item) => item.day !== day);
      const list = pool.length > 0 ? pool : daysRef.current;
      if (list.length === 0) {
        replaySessionStore.patch({ error: 'Нет дней в архиве' });
        return;
      }
      const nextDay = list[Math.floor(Math.random() * list.length)]!.day;
      if (nextDay === day) {
        replaySessionStore.patch({ error: 'Подходит только текущий день' });
        return;
      }
      replaySessionStore.patch({ day: nextDay });
    } finally {
      replaySessionStore.patch({ pickingRandomDay: false });
    }
  }, [day, loadingDays, pickingRandomDay]);

  return (
    <div className="flex h-[calc(100vh-var(--app-chrome-offset,52px))] min-h-0 min-w-0 flex-col gap-1 overflow-hidden p-1">
      <div className="flex shrink-0 flex-wrap items-end gap-3 rounded-[2px] bg-card p-3">
        <div className="flex min-w-[200px] flex-col gap-1">
          <Label htmlFor="replay-day">День</Label>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0"
              title="Предыдущий день"
              aria-label="Предыдущий день"
              disabled={
                !canShiftDayPrev || days.length === 0 || loadingDays || loadingRun
              }
              onClick={() => shiftAvailableDay(-1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <DatePicker
              id="replay-day"
              className="min-w-[220px]"
              value={selectedDayDate}
              defaultMonth={calendarDefaultMonth}
              disabled={days.length === 0 || loadingDays || loadingRun}
              placeholder={
                loadingDays ? 'Загрузка дней…' : days.length === 0 ? 'Нет дней' : 'Выберите день'
              }
              isDateDisabled={(date) => !availableDayKeys.has(formatReplayDayString(date))}
              formatValue={(date) => {
                const weekday = date.toLocaleDateString('ru-RU', { weekday: 'long' });
                return `${date.toLocaleDateString('ru-RU')}, ${weekday}`;
              }}
              onChange={(next) => {
                if (!next) return;
                const nextDay = formatReplayDayString(next);
                if (!availableDayKeys.has(nextDay)) return;
                replaySessionStore.patch({ day: nextDay });
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0"
              title="Следующий день"
              aria-label="Следующий день"
              disabled={
                !canShiftDayNext || days.length === 0 || loadingDays || loadingRun
              }
              onClick={() => shiftAvailableDay(1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <div className="flex min-w-[140px] flex-col gap-1">
          <Label htmlFor="replay-symbol">Инструмент</Label>
          <SearchSelect
            id="replay-symbol"
            value={symbol || undefined}
            disabled={!day || loadingMeta || symbols.length === 0}
            placeholder={
              !day ? 'Сначала день' : loadingMeta ? 'Загрузка…' : symbols.length === 0 ? 'Нет данных' : 'Выберите'
            }
            searchPlaceholder="Поиск…"
            options={symbols.map((item) => ({ value: item.symbol, label: item.symbol }))}
            onValueChange={(next) => replaySessionStore.patch({ symbol: next })}
            className="min-w-[160px]"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-9 w-9 shrink-0"
          title="Случайный день архива"
          onClick={() => onRandomDayClick()}
          disabled={days.length === 0 || loadingDays || pickingRandomDay}
        >
          <Dices className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="md"
          className="h-9 shrink-0 gap-1.5"
          title="Пересчитать ice / TWAP / крупные на сервере и сохранить в ClickHouse"
          onClick={() => void runDetectionsBackfill()}
          disabled={!ready || !symbol || !day || backfillingDetections || loadingRun}
        >
          <Sparkles className="h-4 w-4" />
          {backfillingDetections ? 'Детекции…' : 'Детекции дня'}
        </Button>
        {showTwapTransfersButton ? (
          <Button
            type="button"
            variant={twapTransferCount > 0 ? 'default' : 'outline'}
            size="md"
            className="h-9 shrink-0 gap-1.5"
            title="Сделки соседних юань-инструментов → TWAP → переливы (лонг/шорт одним объёмом около одного времени)"
            onClick={() => void runLoadTwapTransfers()}
            disabled={!ready || !symbol || !day || loadingTwapTransfers || loadingRun}
          >
            <ArrowLeftRight className="h-4 w-4" />
            {loadingTwapTransfers
              ? 'Переливы…'
              : twapTransferCount > 0
                ? `Переливы ✓ ${twapTransferCount}`
                : 'Подгрузить переливы'}
          </Button>
        ) : null}
        <Button
          type="button"
          variant={orderbookDayLoaded ? 'default' : 'outline'}
          size="md"
          className="h-9 shrink-0 gap-1.5"
          title={
            orderbookDayLoaded
              ? 'Стакан за день загружен (ручной fallback). Seek догружает плотное окно.'
              : 'Опционально: полный стакан дня (медленно). Оверлеи ice/TWAP — через «Детекции дня»'
          }
          onClick={() => void loadFullDayOrderbooks()}
          disabled={!ready || loadingRun || loadingTail || loadingOrderbooksDay}
        >
          <Layers className="h-4 w-4" />
          {loadingOrderbooksDay
            ? 'Стакан дня…'
            : orderbookDayLoaded
              ? 'Стакан дня ✓'
              : 'Стакан за день'}
        </Button>
        <ReplaySessionStatusLine
          ready={ready}
          loadingRun={loadingRun}
          loadingTail={loadingTail}
          dayCountsLabel={
            selectedDayHasCounts && selectedDayMeta
              ? `${selectedDayMeta.tradeCount} tr / ${selectedDayMeta.orderbookCount} ob`
              : null
          }
        />
      </div>

      {error ? (
        <div className="shrink-0 rounded-[2px] bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden lg:flex-row">
        <div className="flex h-[360px] w-full shrink-0 flex-col gap-1 overflow-hidden lg:h-auto lg:w-[calc(28rem-140px)] xl:w-[calc(32rem-140px)]">
          <ReplaySessionDetectionsSlot
            className="min-h-0 flex-1"
            detections={detections}
            visibility={detectionVisibility}
            onToggleKind={onToggleDetectionKind}
            twapMode={twapMode}
            onTwapModeChange={(mode) => {
              saveReplayTwapDetectionMode(mode);
              replaySessionStore.patch({ twapMode: mode });
            }}
            priceDecimals={detectionPriceDecimals}
            onSeekMs={onSeekDetectionMs}
            onOpenSettings={() => replaySessionStore.patch({ detectionSettingsOpen: true })}
            symbol={symbol}
            transferByKey={twapTransferByKey}
            loading={loadingRun || loadingTail || detectionsPending || loadingTwapTransfers}
            loadingLabel={
              loadingRun
                ? 'Загрузка дня…'
                : loadingTwapTransfers
                  ? 'Подгрузка переливов…'
                  : detectionsComputeLabel
            }
          />
          <ReplaySessionStrategySlot
            className="h-[280px] shrink-0 lg:h-[320px]"
            onStrategyChange={onStrategyChange}
            priceDecimals={detectionPriceDecimals}
            pnlScale={pnlScale}
            onSeekMs={onSeekDetectionMs}
          />
        </div>
        <div className="flex min-h-[280px] min-w-0 flex-[1.8] flex-col gap-1 overflow-hidden lg:min-h-0">
          <div className="relative flex min-h-0 min-w-0 flex-1 rounded-[2px]">
            {chartMode === 'candles' ? (
              <ReplayChartToolbar
                collapsed={chartToolbarCollapsed}
                onCollapsedChange={(v) => replaySessionStore.patch({ chartToolbarCollapsed: v })}
                drawingTool={drawingTool}
                onDrawingToolChange={(tool) => replaySessionStore.patch({ drawingTool: tool })}
                volumeProfileActive={volumeProfileToolActive}
                onVolumeProfileToggle={() =>
                  replaySessionStore.patch({
                    volumeProfileToolActive: !replaySessionStore.getSnapshot().volumeProfileToolActive,
                  })
                }
                levelsActive={
                  isRoundLevelsSettingActive(roundLevelsSetting) || roundLevelsDialogOpen
                }
                onLevelsClick={() => replaySessionStore.patch({ roundLevelsDialogOpen: true })}
                trendlinesActive={autoTrendlinesEnabled || trendlinesDialogOpen}
                onTrendlinesClick={() => replaySessionStore.patch({ trendlinesDialogOpen: true })}
                atrActive={atrSetting.enabled || atrDialogOpen}
                onAtrClick={() => replaySessionStore.patch({ atrDialogOpen: true })}
                oiActive={openInterestActive}
                onOiToggle={() =>
                  replaySessionStore.patch({
                    openInterestActive: !replaySessionStore.getSnapshot().openInterestActive,
                  })
                }
                symbolToolsDisabled={!symbol}
                oiDisabled={!oiSupported || !oiTokenPresent || !ready}
                oiTitle={
                  !oiSupported
                    ? 'OI недоступен для этого тикера'
                    : !oiTokenPresent
                      ? 'Задайте AlgoPack API key в Настройках'
                      : oiHistoryQuery.isFetching && openInterestActive
                        ? 'OI…'
                        : 'Δ ОИ (4 панели)'
                }
              />
            ) : null}
            <div
              className={`relative min-h-0 min-w-0 flex-1 overflow-hidden bg-card ${
                chartMode === 'candles' ? 'rounded-r-[2px]' : 'rounded-[2px]'
              }`}
            >
              <div
                className="absolute right-1 top-0.5 z-20 flex items-center rounded bg-[rgba(16,16,20,0.88)] px-1 py-0.5"
                role="group"
                aria-label="Режим графика"
              >
                <Button
                  type="button"
                  variant="icon"
                  size="sm"
                  className="h-auto min-w-0 gap-0 rounded-none px-2 py-1.5 text-[11px] font-medium leading-none text-bds-gray-t2 hover:text-bds-static-white aria-pressed:text-bds-brand-700-normal aria-pressed:hover:text-bds-brand-700-normal"
                  aria-pressed={chartMode === 'candles'}
                  onClick={() => {
                    saveReplayChartMode('candles');
                    replaySessionStore.patch({ chartMode: 'candles' });
                  }}
                >
                  Свечи
                </Button>
                <Button
                  type="button"
                  variant="icon"
                  size="sm"
                  className="h-auto min-w-0 gap-0 rounded-none px-2 py-1.5 text-[11px] font-medium leading-none text-bds-gray-t2 hover:text-bds-static-white aria-pressed:text-bds-brand-700-normal aria-pressed:hover:text-bds-brand-700-normal"
                  aria-pressed={chartMode === 'cluster'}
                  onClick={() => {
                    saveReplayChartMode('cluster');
                    replaySessionStore.patch({ chartMode: 'cluster' });
                  }}
                >
                  Кластер
                </Button>
              </div>
              {chartMode === 'candles' ? (
                <>
                  <div
                    className="absolute left-1 top-0.5 z-10 flex items-center rounded bg-[rgba(16,16,20,0.88)] px-1.5 py-1"
                    role="group"
                    aria-label="Таймфрейм"
                  >
                    {REPLAY_CHART_TIMEFRAMES.map((item) => (
                      <Button
                        key={item.stepSec}
                        type="button"
                        variant="icon"
                        size="sm"
                        className="h-auto min-w-0 gap-0 rounded-none p-2 text-[11px] font-medium leading-none text-bds-gray-t2 hover:text-bds-static-white aria-pressed:text-bds-brand-700-normal aria-pressed:hover:text-bds-brand-700-normal"
                        aria-pressed={candleStepSec === item.stepSec}
                        onClick={() => replaySessionStore.patch({ candleStepSec: item.stepSec })}
                      >
                        {item.label}
                      </Button>
                    ))}
                  </div>
                  <ReplaySessionAtrBadge
                    dataService={dataService}
                    symbol={symbol}
                    day={day}
                    dayToMs={dayToMs}
                    ready={ready}
                  />
                  <ReplaySessionAutoTrendlinesBridge
                    chartApiRef={chartApiRef}
                    symbol={symbol}
                    day={day}
                    dayFromMs={dayFromMs}
                    dayToMs={dayToMs}
                    candleStepSec={candleStepSec}
                  />
                  <ReplayTradesChart
                    ref={chartApiRef}
                    key={candleStepSec}
                    className="absolute inset-0 rounded-none"
                    candles={EMPTY_CANDLES}
                    playheadMs={0}
                    algos={EMPTY_ALGOS}
                    largeTrades={EMPTY_LARGE_TRADES}
                    densities={EMPTY_DENSITIES}
                    volumeProfileToolActive={volumeProfileToolActive}
                    drawingTool={drawingTool}
                    onDrawingToolChange={(tool) => replaySessionStore.patch({ drawingTool: tool })}
                    onAltLimitClick={ready ? onChartAltLimitClick : undefined}
                    onCancelLimitOrder={ready ? onCancelVirtualOrder : undefined}
                    onMoveLimitOrder={ready ? onMoveVirtualOrder : undefined}
                    autoTrendlines={[]}
                    roundLevels={roundLevelsSetting}
                    roundLevelsTicker={symbol}
                    drawingsSymbol={symbol}
                    volumeProfileTrades={EMPTY_VP_TRADES}
                    openInterest={openInterestActive ? openInterestSeries : null}
                    priceTick={priceTick}
                    iceZonePoints={iceZonePoints}
                    emptyMessage={
                      ready
                        ? undefined
                        : loadingRun
                          ? 'Загрузка…'
                          : 'Выберите день — данные подгрузятся сами'
                    }
                  />
                  <ReplaySessionTwapBadges
                    symbol={symbol}
                    twapMode={twapMode}
                    algos={detections.algos}
                    visible={detectionVisibility.algo}
                  />
                </>
              ) : (
                <ReplayClusterChart
                  ref={clusterChartApiRef}
                  className="absolute inset-0 rounded-none"
                  symbol={symbol}
                  priceTick={priceTick}
                  ready={ready}
                  loading={loadingRun}
                  resetKey={`${symbol}|${day}`}
                  twapVisible={detectionVisibility.algo}
                  fallbackTwapPatterns={detections.algos}
                  emptyMessage={
                    ready
                      ? undefined
                      : loadingRun
                        ? 'Загрузка…'
                        : 'Выберите день — данные подгрузятся сами'
                  }
                />
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-2 rounded-[2px] bg-card p-2 sm:p-3">
            <ReplayTimelineBar
              ref={timelineApiRef}
              dayFromMs={dayFromMs}
              dayToMs={dayToMs}
              tradesCoverage={EMPTY_COVERAGE}
              orderbooksCoverage={EMPTY_COVERAGE}
              playheadMs={0}
              onSeekMs={onSeekMs}
              disabled={!(dayToMs > dayFromMs)}
            />
            <ReplaySessionTransport
              ready={ready}
              speed={speed}
              day={day}
              onTogglePlay={onTogglePlay}
              onSkip={(deltaMs) => playerRef.current.skip(deltaMs)}
              onSpeedChange={onSpeedChange}
            />
          </div>
        </div>
        <div className="flex min-h-[280px] min-w-0 flex-col gap-1 overflow-hidden lg:min-h-0 lg:w-[500px] lg:shrink-0 lg:grow-0">
          <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
            <ReplayOrderbookCanvas
              ref={orderbookApiRef}
              book={null}
              clusters={EMPTY_OB_CLUSTERS}
              trades={EMPTY_OB_TRADES}
              playheadMs={0}
              replaySpeed={speed}
              resetKey={orderbookSessionKey || `loading-${symbol}`}
              recenterKey={orderbookRecenterKey}
              settingsKey={symbol}
              tickerLabel={symbol}
              priceTick={priceTick}
              onBookTradeClick={ready ? onBookTradeClick : undefined}
              showOrderRail={ready}
              onWorkingOrderCancel={ready ? onWorkingOrderCancel : undefined}
              showQuickVolume={ready}
              onQuickVolumeChange={onQuickVolumeChange}
              onTicksAggregateMsChange={(ms) => {
                playerRef.current.setTicksAggregateMs(ms);
              }}
              emptyMessage={
                ready
                  ? undefined
                  : loadingRun
                    ? 'Загрузка…'
                    : 'Выберите день — данные подгрузятся сами'
              }
            />
          </div>
          <ReplaySessionVirtualTradeSlot
            className="h-[280px] shrink-0 lg:h-[300px]"
            symbol={symbol}
            priceDecimals={detectionPriceDecimals}
            pnlScale={pnlScale}
            ready={ready}
            onResetSession={onResetVirtualTradeSession}
            onCancelOrder={onCancelVirtualOrder}
            onSeekMs={onSeekMs}
          />
        </div>
      </div>

      <MoexDetectionSettingsDialog
        open={detectionSettingsOpen}
        onOpenChange={(open) => replaySessionStore.patch({ detectionSettingsOpen: open })}
        tickerLabel={symbol}
        values={detectionSettings}
        onSave={onSaveDetectionSettings}
      />
      <ReplayRoundLevelsDialog
        open={roundLevelsDialogOpen}
        onOpenChange={(open) => replaySessionStore.patch({ roundLevelsDialogOpen: open })}
        symbol={symbol}
      />
      <ReplayTrendlinesDialog
        open={trendlinesDialogOpen}
        onOpenChange={(open) => replaySessionStore.patch({ trendlinesDialogOpen: open })}
        symbol={symbol}
      />
      <ReplayAtrDialog
        open={atrDialogOpen}
        onOpenChange={(open) => replaySessionStore.patch({ atrDialogOpen: open })}
        symbol={symbol}
      />
    </div>
  );
};

export default BacktestingReplayPage;
