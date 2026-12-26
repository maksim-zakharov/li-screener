// @ts-nocheck
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import {
  loadMoexDetectionSettingsMap,
  type MoexDetectionSettingsMap,
} from '../ScalpingMoex/moex-detection-settings';
import {
  emptyReplayStrategySnapshot,
  loadReplayStrategyId,
  type ReplayMoexPnlScale,
  type ReplayStrategyId,
  type ReplayStrategySnapshot,
} from './replay-strategy-engine';
import type { ReplayIceV2Level } from './replay-ice-v2';
import {
  emptyReplayVirtualTradeSnapshot,
  type ReplayVirtualTradeSnapshot,
} from './replay-virtual-trade';
import type { ReplaySpeed } from './replay-map';
import {
  loadReplayDetectionVisibilityMap,
  type ReplayDetectionVisibilityMap,
  type ReplayDetectionsResult,
} from './replay-detections';
import {
  loadReplayTwapDetectionMode,
  type ReplayTwapDetectionMode,
} from './replay-algo-realtime';
import type { ReplayDayAvailability, ReplaySymbolInfo } from './replay-api';
import {
  REPLAY_CHART_DEFAULT_TIMEFRAME_SEC,
  type ReplayChartTimeframeSec,
} from './replay-trades-candles';
import type { ReplayChartDrawingTool } from './ReplayTradesChart';
import type { ReplayOiChartSeries } from './replay-oi';
import type { TwapTransferPeer } from '../ScalpingMoexTwaps/twap-transfers';
import { loadReplayChartMode, type ReplayChartMode } from './replay-chart-mode';

/** Горячий UI-снимок реплея + состояние страницы (без React). */
export interface ReplaySessionState {
  /** Playhead, ms */
  playheadMs: number;
  /** Идёт воспроизведение */
  playing: boolean;
  /** Число событий в буфере */
  eventCount: number;
  /** Число сделок в буфере */
  tradeEventCount: number;
  /** Число кластеров ленты */
  clusterCount: number;
  /** Число свечей на графике */
  candleCount: number;
  /** Mark price из стакана (для PnL) */
  markPrice: number | null;
  /** Виртуальная торговля */
  virtualTrade: ReplayVirtualTradeSnapshot;
  /** Блок торговли после просадки */
  tradeLocked: boolean;
  /** Снимок стратегии */
  strategy: ReplayStrategySnapshot;
  /** TWAP realtime */
  realtimeAlgos: readonly MoexAlgoPattern[];
  /** Айс V2 realtime */
  realtimeIceV2: readonly ReplayIceV2Level[];

  /** Список инструментов реплея */
  symbols: ReplaySymbolInfo[];
  /** Доступные дни выбранного инструмента */
  days: ReplayDayAvailability[];
  /** Выбранный инструмент */
  symbol: string;
  /** Выбранный день (YYYY-MM-DD) */
  day: string;
  /** Грузим список инструментов */
  loadingMeta: boolean;
  /** Грузим доступность дней */
  loadingDays: boolean;
  /** Первичная загрузка выбранного дня */
  loadingRun: boolean;
  /** Догрузка хвоста сделок дня */
  loadingTail: boolean;
  /** Текст ошибки страницы */
  error: string | null;
  /** Скорость плеера */
  speed: ReplaySpeed;
  /** День загружен и готов к воспроизведению */
  ready: boolean;
  /** Граница таймлайна, ms */
  dayFromMs: number;
  /** Граница таймлайна, ms */
  dayToMs: number;
  /** Таймфрейм свечей графика */
  candleStepSec: ReplayChartTimeframeSec;
  /** Свечи или кластерный график */
  chartMode: ReplayChartMode;
  /** Инструмент «Профиль объёма» */
  volumeProfileToolActive: boolean;
  /** Активный инструмент рисования */
  drawingTool: ReplayChartDrawingTool;
  /** Тулбар графика свёрнут */
  chartToolbarCollapsed: boolean;
  roundLevelsDialogOpen: boolean;
  trendlinesDialogOpen: boolean;
  atrDialogOpen: boolean;
  /** OI AlgoGoPack на графике */
  openInterestActive: boolean;
  openInterestSeries: ReplayOiChartSeries | null;
  /** Ключ сессии стакана (без сброса при догрузке) */
  orderbookSessionKey: string;
  /** Принудительный recenter стакана */
  orderbookRecenterKey: number;
  /** В стакане есть полоса позиции (из applyPlayback, не React props) */
  orderbookHasPositionBar: boolean;
  /** minstep инструмента */
  priceTick: number | null;
  /** minstep/pricestep для PnL в ₽ */
  pnlScale: ReplayMoexPnlScale | null;
  /** Настройки детекций (shared с scalping-moex) */
  detectionSettingsMap: MoexDetectionSettingsMap;
  detectionSettingsOpen: boolean;
  detections: ReplayDetectionsResult;
  detectionsPending: boolean;
  /** Текст «считаем …» в панели детекций; null — не показывать */
  detectionsComputeLabel: string | null;
  twapMode: ReplayTwapDetectionMode;
  /** Версия буфера стакана — пересоздать ice V2 */
  iceV2BookGen: number;
  loadingOrderbooksDay: boolean;
  orderbookDayLoaded: boolean;
  backfillingDetections: boolean;
  detectionsReloadKey: number;
  detectionVisibilityMap: ReplayDetectionVisibilityMap;
  strategyId: ReplayStrategyId;
  pickingRandomDay: boolean;
  /** Идёт подгрузка переливов (соседние CNY + TWAP) */
  loadingTwapTransfers: boolean;
  /** Карта ключ TWAP → парный перелив (после «Подгрузить переливы») */
  twapTransferByKey: ReadonlyMap<string, TwapTransferPeer>;
  /** Сколько TWAP текущего тикера с переливом */
  twapTransferCount: number;
}

/** Колбэк слушателя. */
export type ReplaySessionListener = () => void;

/** Патч снимка (частичное обновление). */
export type ReplaySessionPatch = Partial<ReplaySessionState>;

const EMPTY_ALGOS: readonly MoexAlgoPattern[] = [];
const EMPTY_ICE: readonly ReplayIceV2Level[] = [];
const EMPTY_DETECTIONS: ReplayDetectionsResult = { items: [], algos: [] };
const EMPTY_TWAP_TRANSFER_MAP: ReadonlyMap<string, TwapTransferPeer> = new Map();

/** Создаёт начальный снимок (localStorage / дефолты). */
export function createInitialReplaySessionState(
  overrides?: Partial<Pick<ReplaySessionState, 'symbol' | 'day'>>,
): ReplaySessionState {
  return {
    playheadMs: 0,
    playing: false,
    eventCount: 0,
    tradeEventCount: 0,
    clusterCount: 0,
    candleCount: 0,
    markPrice: null,
    virtualTrade: emptyReplayVirtualTradeSnapshot(),
    tradeLocked: false,
    strategy: emptyReplayStrategySnapshot(loadReplayStrategyId()),
    realtimeAlgos: EMPTY_ALGOS,
    realtimeIceV2: EMPTY_ICE,
    symbols: [],
    days: [],
    symbol: overrides?.symbol ?? '',
    day: overrides?.day ?? '',
    loadingMeta: false,
    loadingDays: false,
    loadingRun: false,
    loadingTail: false,
    error: null,
    speed: 5,
    ready: false,
    dayFromMs: 0,
    dayToMs: 0,
    candleStepSec: REPLAY_CHART_DEFAULT_TIMEFRAME_SEC,
    chartMode: loadReplayChartMode(),
    volumeProfileToolActive: false,
    drawingTool: 'none',
    chartToolbarCollapsed: false,
    roundLevelsDialogOpen: false,
    trendlinesDialogOpen: false,
    atrDialogOpen: false,
    openInterestActive: false,
    openInterestSeries: null,
    orderbookSessionKey: '',
    orderbookRecenterKey: 0,
    orderbookHasPositionBar: false,
    priceTick: null,
    pnlScale: null,
    detectionSettingsMap: loadMoexDetectionSettingsMap(),
    detectionSettingsOpen: false,
    detections: EMPTY_DETECTIONS,
    detectionsPending: false,
    detectionsComputeLabel: null,
    twapMode: loadReplayTwapDetectionMode(),
    iceV2BookGen: 0,
    loadingOrderbooksDay: false,
    orderbookDayLoaded: false,
    backfillingDetections: false,
    detectionsReloadKey: 0,
    detectionVisibilityMap: loadReplayDetectionVisibilityMap(),
    strategyId: loadReplayStrategyId(),
    pickingRandomDay: false,
    loadingTwapTransfers: false,
    twapTransferByKey: EMPTY_TWAP_TRANSFER_MAP,
    twapTransferCount: 0,
  };
}

/** Стабильный пустой снимок (SSR / getServerSnapshot). */
export const EMPTY_REPLAY_SESSION_STATE: ReplaySessionState = createInitialReplaySessionState();

/** Поля плеера при сбросе дня (без метаданных страницы). */
const PLAYBACK_RESET_PATCH: ReplaySessionPatch = {
  playheadMs: 0,
  playing: false,
  eventCount: 0,
  tradeEventCount: 0,
  clusterCount: 0,
  candleCount: 0,
  markPrice: null,
  virtualTrade: emptyReplayVirtualTradeSnapshot(),
  tradeLocked: false,
  strategy: emptyReplayStrategySnapshot(loadReplayStrategyId()),
  realtimeAlgos: EMPTY_ALGOS,
  realtimeIceV2: EMPTY_ICE,
  ready: false,
  loadingTail: false,
  error: null,
  orderbookSessionKey: '',
  orderbookRecenterKey: 0,
  orderbookHasPositionBar: false,
  orderbookDayLoaded: false,
  loadingOrderbooksDay: false,
  detections: EMPTY_DETECTIONS,
  detectionsPending: false,
  detectionsComputeLabel: null,
  openInterestSeries: null,
  loadingTwapTransfers: false,
  twapTransferByKey: EMPTY_TWAP_TRANSFER_MAP,
  twapTransferCount: 0,
};

/**
 * Внешний стор UI реплея (без React/zustand).
 * Горячий путь плеера пишет сюда; компоненты подписываются селекторами.
 */
class ReplaySessionStore {
  private _state: ReplaySessionState = createInitialReplaySessionState();
  private readonly _listeners = new Set<ReplaySessionListener>();

  /** Текущий снимок. */
  getSnapshot = (): ReplaySessionState => this._state;

  /** Подписка на изменения. */
  subscribe = (listener: ReplaySessionListener): (() => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  /**
   * Частично обновляет снимок.
   * Новая ссылка state — только если хотя бы одно поле реально изменилось (Object.is).
   */
  patch(patch: ReplaySessionPatch): void {
    const prev = this._state;
    let changed = false;
    const next: ReplaySessionState = { ...prev };
    for (const key of Object.keys(patch) as Array<keyof ReplaySessionState>) {
      const value = patch[key];
      if (value === undefined) continue;
      if (Object.is(prev[key], value)) continue;
      next[key] = value as never;
      changed = true;
    }
    if (!changed) return;
    this._state = next;
    this._emit();
  }

  /** Сброс плеера и загрузки дня (смена дня; symbol/days/UI сохраняются). */
  resetPlayback(): void {
    const strategyId = this._state.strategyId;
    this.patch({
      ...PLAYBACK_RESET_PATCH,
      strategy: emptyReplayStrategySnapshot(strategyId),
      virtualTrade: emptyReplayVirtualTradeSnapshot(),
    });
  }

  /** Полный сброс страницы (unmount). */
  reset(): void {
    this._state = createInitialReplaySessionState();
    this._emit();
  }

  private _emit(): void {
    for (const listener of this._listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Ошибка слушателя replaySessionStore', error);
      }
    }
  }
}

/** Глобальный стор сессии реплея (одна страница). */
export const replaySessionStore = new ReplaySessionStore();
