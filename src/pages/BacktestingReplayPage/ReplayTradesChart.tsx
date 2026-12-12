// @ts-nocheck
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  resolveChartTooltipLayout,
  type ChartTooltipLayout,
} from './replay-chart-tooltip-layout';
import { GripVertical, Trash2, X } from 'lucide-react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  createChart,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type MouseEventParams,
  type Time,
  type TickMarkType,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  formatBacktestingChartTickMark,
} from '../BacktestingPage/backtesting-chart-positions';
import { inferScalpingOrderbookFillTick } from '../Scalping/scalping-orderbook-draw';
import { resolveTwChartThemeColors, withAlpha } from '../../components/tw-chart-theme';
import { formatGroupedAlgoMarksTooltip } from '../../components/TWChart/modules/chart-bar-marks/chart-bar-marks';
import { ChartPinnedMarkTooltip } from '../../components/TWChart/ChartPinnedMarkTooltip';
import type { ChartPinnedMarkTooltipState } from '../../components/TWChart/modules/chart-pinned-mark-tooltip/chart-pinned-mark-tooltip';
import { resolveReplayChartPriceFormat } from './replay-chart-price-format';

export { resolveReplayChartPriceFormat } from './replay-chart-price-format';
import {
  ALGO_LETTER_MARKER_RADIUS_MEDIA,
  AlgoLetterMarkersPrimitive,
  type AlgoLetterMarkerPoint,
} from '../../lwc-plugins/algo-letter-markers';
import {
  DensityLevelSegmentsPrimitive,
  type DensityLevelSegment,
} from '../../lwc-plugins/density-level-segments';
import {
  paintChartDensityZones,
  type ChartDensityZonePaintModel,
} from '../../components/TWChart/modules/chart-density-zone-canvas/chart-density-zone-canvas';
import type { ChartPlotAreaRect } from '../../components/instrument-trade-markers-overlay';
import {
  IceLevelSegmentsPrimitive,
  type IceLevelSegment,
} from '../../lwc-plugins/ice-level-segments';
import { VolumeProfileRegionPrimitive } from '../../lwc-plugins/volume-profile-region';
import { ImbalanceZoneBoxesPrimitive } from '../../lwc-plugins/imbalance-zone-boxes';
import {
  UserDrawingsPrimitive,
  applyUserDrawingLineHandle,
  applyUserDrawingRectHandle,
  cursorForUserDrawingLineHandle,
  cursorForUserDrawingRectHandle,
  normalizeUserDrawingRectBounds,
  rectFromNormalizedBounds,
  type UserDrawingAnchor,
  type UserDrawingCurve,
  type UserDrawingLevel,
  type UserDrawingLineHandle,
  type UserDrawingRectHandle,
  type UserDrawingRectangle,
  type UserDrawingTrendline,
} from '../../lwc-plugins/user-drawings';
import {
  loadReplayUserDrawings,
  saveReplayUserDrawings,
} from './replay-user-drawings-storage';

/** Инструмент ручной разметки на графике реплея. */
export type ReplayChartDrawingTool = 'none' | 'rectangle' | 'curve' | 'level';
import { VertLine } from '../../lwc-plugins/vertical-line';
import { cn } from '../../lib/utils';
import {
  buildRoundLevelOverlays,
  formatRoundLevelLabel,
} from '../../components/round-levels-overlays';
import {
  isRoundLevelsSettingActive,
  type RoundLevelsSetting,
} from '../../components/round-levels-settings';

import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import {
  buildReplayAlgoChartMarkers,
  buildReplayLargeTradeChartMarkers,
  snapMsToCandleTimeSec,
} from './replay-algos';
import {
  buildReplayDensityChartSegments,
  type ReplayDensityHit,
  type ReplayLargeTradeHit,
} from './replay-detections';
import type { ReplayTradeCandle } from './replay-trades-candles';
import {
  REPLAY_CHART_DEFAULT_VISIBLE_BARS,
  REPLAY_CHART_RIGHT_OFFSET_BARS,
} from './replay-trades-candles';
import {
  findReplayCandleIndexAtPlayhead,
  isReplayVisibleRangeFollowingRealtime,
  resolveReplayChartTimeScaleAction,
  resolveReplayVisibleRangeAroundPlayhead,
} from './replay-chart-time-scale';
import {
  buildVolumeProfileBins,
  createVolumeProfileRegionFromLastCandles,
  normalizeVolumeProfileRegion,
  resolveVolumeProfileCandleStepSec,
  volumeProfileLogicalToTimeSec,
  volumeProfileTimeSecToLogical,
  type ReplayVolumeProfileTrade,
  type VolumeProfileRegion,
} from './replay-volume-profile';
import type { ReplayOiChartSeries } from './replay-oi';
import {
  clearReplayChartRulerCanvas,
  computeReplayChartRulerMeasurement,
  drawReplayChartRuler,
  type ReplayChartRulerState,
} from './replay-chart-ruler';

export {
  isReplayVisibleRangeFollowingRealtime,
  resolveReplayChartTimeScaleAction,
} from './replay-chart-time-scale';

/** Стабильные пустые props — маркеры приходят через setDetectionLayers. */
const EMPTY_REPLAY_ALGOS: readonly MoexAlgoPattern[] = [];
const EMPTY_REPLAY_LARGE_TRADES: readonly ReplayLargeTradeHit[] = [];
const EMPTY_REPLAY_DENSITIES: readonly ReplayDensityHit[] = [];

export interface ReplayTradesChartProps {
  /** Свечи по сделкам (структурные: день/ТФ). Тик playhead — через handle.setPlayback. */
  candles: readonly ReplayTradeCandle[];
  /** Playhead, ms (initial / редкий sync; тики — setPlayback) */
  playheadMs: number;
  /** Алгосы для маркеров L/S на графике */
  algos?: readonly MoexAlgoPattern[];
  /** Крупные сделки для маркеров L/S на графике */
  largeTrades?: readonly ReplayLargeTradeHit[];
  /** Плотности для горизонтальных отрезков на графике */
  densities?: readonly ReplayDensityHit[];
  /** Инструмент «Профиль объёма» активен */
  volumeProfileToolActive?: boolean;
  /** Инструмент ручной разметки: прямоугольник / кривая / горизонталь */
  drawingTool?: ReplayChartDrawingTool;
  /** Смена инструмента (после завершения фигуры → none) */
  onDrawingToolChange?: (tool: ReplayChartDrawingTool) => void;
  /**
   * Alt + клик на графике → лимитка: ЛКМ buy, ПКМ sell.
   * Если задан — перехватывает клик (разметка/тултипы не срабатывают).
   */
  onAltLimitClick?: (price: number, side: 'buy' | 'sell') => void;
  /** Отмена лимитки с бейджа в центре графика */
  onCancelLimitOrder?: (order: ReplayVirtualLimitChartOrder) => void;
  /** Перенос лимитки drag за grip слева → новая цена */
  onMoveLimitOrder?: (order: ReplayVirtualLimitChartOrder, price: number) => void;
  /** Авто-наклонки теханализа (Test3 / как на TWChart) */
  autoTrendlines?: readonly UserDrawingTrendline[];
  /** Круглые уровни (шаг / count) — из модалки настроек */
  roundLevels?: RoundLevelsSetting | null;
  /** Тикер для id уровней */
  roundLevelsTicker?: string;
  /**
   * Символ для persist пользовательских рисунков (time/price якоря в localStorage).
   * Без символа рисунки живут только в памяти сессии.
   */
  drawingsSymbol?: string;
  /** Сделки для профиля объёма */
  volumeProfileTrades?: readonly ReplayVolumeProfileTrade[];
  /** Открытый интерес AlgoGoPack (физ/юр); null — скрыть */
  openInterest?: ReplayOiChartSeries | null;
  /**
   * Шаг цены (minstep) с биржи / MD API.
   * Если не задан — выводится из OHLC свечей.
   */
  priceTick?: number | null;
  /**
   * Пунктов от плотности для зоны ice.
   * Нет значения — 10. Своё число хранится в настройках тикера.
   */
  iceZonePoints?: number | null;
  /** Пустое состояние */
  emptyMessage?: string;
  /** className */
  className?: string;
}

/** Маркер сделки стратегии на графике. */
export interface ReplayStrategyChartMarker {
  /** Id сделки (вход+выход связаны пунктиром) */
  tradeId: string;
  /** Unix sec (событие; на графике snap к свече) */
  time: number;
  /** Точное время события, ms (для тултипа) */
  timeMs: number;
  /** Цена сделки */
  price: number;
  /** aboveBar / belowBar / atPrice */
  position: 'aboveBar' | 'belowBar' | 'atPrice';
  /** L / S / X */
  letter: 'L' | 'S' | 'X';
  /** Вход или выход */
  kind: 'entry' | 'exit';
  /** Сторона позиции */
  side: 'long' | 'short';
  /** Почему вход/выход (валидация) */
  reason?: string;
  /** PnL в пунктах (выход) */
  pnl?: number;
}

/** Squeeze SI Ice для маркеров L/S на графике. */
export interface ReplayStrategySqueezeChartHit {
  /** Конец бакета, ms */
  timeMs: number;
  /** Сторона агрессора */
  side: 'buy' | 'sell';
  /** Объём */
  qty: number;
  /** Мин. цена */
  minPrice: number;
  /** Макс. цена */
  maxPrice: number;
  /** Число принтов */
  count: number;
}

/** Рабочая лимитка для горизонтали на графике. */
export interface ReplayVirtualLimitChartOrder {
  /** id размещения */
  id: string;
  /** Цена */
  price: number;
  /** Остаток лотов */
  qty: number;
  /** Сторона */
  side: 'buy' | 'sell';
}

/**
 * Стиль price line лимитки: сплошная линия + метка на оси, цвет как у кнопок buy/sell.
 */
function buildReplayLimitPriceLineOptions(order: ReplayVirtualLimitChartOrder): {
  price: number;
  color: string;
  lineWidth: 1;
  lineStyle: typeof LineStyle.Solid;
  axisLabelVisible: true;
  axisLabelColor: string;
  axisLabelTextColor: string;
  title: string;
} {
  const colors = resolveTwChartThemeColors();
  const color = order.side === 'buy' ? colors.success : colors.destructive;
  return {
    price: order.price,
    color,
    lineWidth: 1,
    lineStyle: LineStyle.Solid,
    axisLabelVisible: true,
    axisLabelColor: color,
    axisLabelTextColor: '#ffffff',
    title: '',
  };
}

/** Imperative API графика — без React на каждом тике плеера / чанке. */
export interface ReplayTradesChartHandle {
  /**
   * Свечи до playhead + линия playhead.
   * `playing: true` — инкремент последней свечи (update); иначе полный setData (seek).
   */
  setPlayback(next: {
    playheadMs: number;
    candles: readonly ReplayTradeCandle[];
    playing?: boolean;
  }): void;
  /** Сделки для профиля объёма (догрузка чанков без React) */
  setVolumeProfileTrades(trades: readonly ReplayVolumeProfileTrade[]): void;
  /** Маркеры входов/выходов стратегии */
  setStrategyMarkers(markers: readonly ReplayStrategyChartMarker[]): void;
  /** Squeeze SI Ice → маркеры L/S на графике */
  setStrategySqueezes(squeezes: readonly ReplayStrategySqueezeChartHit[]): void;
  /** Прямоугольники зон имбаланса */
  setImbalanceZones(
    zones: readonly {
      timeFromSec: number;
      timeToSec: number;
      barSec: number;
      high: number;
      low: number;
      outcome: 'open' | 'long' | 'short' | 'broken';
      reason?: string;
      kind?: 'support' | 'resistance' | 'imbalance';
      id?: string;
    }[],
  ): void;
  /** Рабочие лимитки из стакана — горизонтали на цене */
  setVirtualLimitOrders(orders: readonly ReplayVirtualLimitChartOrder[]): void;
  /** Айс V2 — горизонтали как на TV (sky + подпись B/A) */
  setIceV2Segments(segments: readonly IceLevelSegment[]): void;
  /** Группы плотностей SI — canvas (stair-clip), как на live TWChart */
  setDensityZonePaintModels(models: readonly ChartDensityZonePaintModel[]): void;
  /** Слои детекций (без React на каждом тике realtime) */
  setDetectionLayers(next: {
    algos?: readonly MoexAlgoPattern[];
    largeTrades?: readonly ReplayLargeTradeHit[];
    densities?: readonly ReplayDensityHit[];
    /** Порог «крупной» в лотах для фиолетового фона ≥ 2×. */
    largeTradeBaseline?: number;
  }): void;
  /** Авто-наклонки теханализа */
  setAutoTrendlines(lines: readonly UserDrawingTrendline[]): void;
  /** Очистить пользовательские прямоугольники, кривые и уровни */
  clearUserShapes(): void;
}

/** Режим перетаскивания рамки профиля. */
type VolumeProfileDragMode =
  | 'move'
  | 'n'
  | 's'
  | 'e'
  | 'w'
  | 'ne'
  | 'nw'
  | 'se'
  | 'sw';

/** Пиксельный прямоугольник оверлея. */
interface VolumeProfileOverlayRect {
  /** left, px */
  left: number;
  /** top, px */
  top: number;
  /** width, px */
  width: number;
  /** height, px */
  height: number;
}

/**
 * Зум оси времени на последние N слотов свечей с автоотступом справа.
 * Не сжимает окно до числа уже загруженных свечей — при 1 свече остаётся зум на N баров.
 */
export function zoomReplayChartToRecentBars(
  chart: IChartApi,
  candleCount: number,
  visibleBars: number = REPLAY_CHART_DEFAULT_VISIBLE_BARS,
  rightOffsetBars: number = REPLAY_CHART_RIGHT_OFFSET_BARS,
): void {
  if (!(candleCount > 0)) return;
  const bars = Math.max(1, visibleBars);
  const pad = Math.max(0, rightOffsetBars);
  const to = candleCount - 1 + pad;
  const from = to - bars;
  chart.timeScale().applyOptions({ rightOffset: pad });
  chart.timeScale().setVisibleLogicalRange({ from, to });
}

/** Зум окна к playhead при полном дне свечей. */
export function zoomReplayChartAroundPlayhead(
  chart: IChartApi,
  candles: readonly { time: number }[],
  playheadMs: number,
  visibleBars: number = REPLAY_CHART_DEFAULT_VISIBLE_BARS,
  rightOffsetBars: number = REPLAY_CHART_RIGHT_OFFSET_BARS,
): void {
  if (candles.length === 0) return;
  const range = resolveReplayVisibleRangeAroundPlayhead({
    candleCount: candles.length,
    playheadIndex: findReplayCandleIndexAtPlayhead(
      candles.map((c) => c.time),
      playheadMs,
    ),
    visibleBars,
    rightOffsetBars,
  });
  if (!range) return;
  chart.timeScale().applyOptions({ rightOffset: Math.max(0, rightOffsetBars) });
  chart.timeScale().setVisibleLogicalRange(range);
}

function formatMarkerClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Цена или диапазон для тултипа крупной сделки.
 */
function formatMarkerPriceRange(minPrice: number | undefined, maxPrice: number | undefined): string | null {
  if (!(Number.isFinite(minPrice) && (minPrice as number) > 0)) return null;
  const min = minPrice as number;
  const max = Number.isFinite(maxPrice) && (maxPrice as number) > 0 ? (maxPrice as number) : min;
  if (min === max) return String(min);
  return `${min}–${max}`;
}

interface ChartTooltipState {
  /** X центра якоря относительно wrap, px */
  x: number;
  /** Y центра якоря относительно wrap, px */
  y: number;
  /** Под маркером (лонги) / над маркером (шорты) */
  placement: 'below' | 'above';
  /** Контент тултипа */
  content:
    | { kind: 'letter'; marker: AlgoLetterMarkerPoint }
    | { kind: 'density'; segment: DensityLevelSegment }
    | { kind: 'iceV2'; segment: IceLevelSegment }
    | {
        kind: 'zone';
        box: {
          high: number;
          low: number;
          outcome: 'open' | 'long' | 'short' | 'broken';
          reason?: string;
          kind?: 'support' | 'resistance' | 'imbalance';
          id?: string;
        };
      };
}

/** Отступ тултипа от края маркера/сегмента, px */
const TOOLTIP_MARKER_GAP_PX = 10;

function densityChangeLabel(changeKind: string | undefined): string {
  if (changeKind === 'eaten') return 'проели';
  if (changeKind === 'eating') return 'едят';
  if (changeKind === 'removed') return 'сняли';
  return '';
}

/**
 * X по времени с экстраполяцией за края ряда свечей (logical).
 */
function volumeProfileTimeToX(
  chart: IChartApi,
  candles: readonly { time: number }[],
  timeSec: number,
): number | null {
  const ts = chart.timeScale();
  const direct = ts.timeToCoordinate(timeSec as UTCTimestamp);
  if (direct != null) return direct;
  if (candles.length === 0) return null;
  const step = resolveVolumeProfileCandleStepSec(candles);
  const logical = volumeProfileTimeSecToLogical(candles, timeSec, step);
  if (logical == null) return null;
  return ts.logicalToCoordinate(logical);
}

/**
 * Время (sec) по X: coordinateToTime или экстраполяция по logical + свечи.
 */
function volumeProfileXToTimeSec(
  chart: IChartApi,
  candles: readonly { time: number }[],
  x: number,
): number | null {
  const ts = chart.timeScale();
  const direct = ts.coordinateToTime(x);
  if (typeof direct === 'number') return direct;
  const logical = ts.coordinateToLogical(x);
  if (logical == null) return null;
  return volumeProfileLogicalToTimeSec(candles, logical, resolveVolumeProfileCandleStepSec(candles));
}

/**
 * Переводит регион профиля в пиксели панели графика.
 */
function volumeProfileRegionToOverlay(
  chart: IChartApi,
  series: ISeriesApi<'Candlestick'>,
  region: VolumeProfileRegion,
  candles: readonly { time: number }[],
): VolumeProfileOverlayRect | null {
  const safe = normalizeVolumeProfileRegion(region);
  const x1 = volumeProfileTimeToX(chart, candles, safe.timeFromSec);
  const x2 = volumeProfileTimeToX(chart, candles, safe.timeToSec);
  const y1 = series.priceToCoordinate(safe.priceTo);
  const y2 = series.priceToCoordinate(safe.priceFrom);
  if (x1 == null || x2 == null || y1 == null || y2 == null) return null;
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const width = Math.max(8, Math.abs(x2 - x1));
  const height = Math.max(8, Math.abs(y2 - y1));
  return { left, top, width, height };
}

/**
 * Переводит пиксельный прямоугольник в регион профиля.
 */
function volumeProfileOverlayToRegion(
  chart: IChartApi,
  series: ISeriesApi<'Candlestick'>,
  rect: VolumeProfileOverlayRect,
  candles: readonly { time: number }[],
): VolumeProfileRegion | null {
  const t1 = volumeProfileXToTimeSec(chart, candles, rect.left);
  const t2 = volumeProfileXToTimeSec(chart, candles, rect.left + rect.width);
  const pTop = series.coordinateToPrice(rect.top);
  const pBot = series.coordinateToPrice(rect.top + rect.height);
  if (t1 == null || t2 == null) return null;
  if (pTop == null || pBot == null) return null;
  return normalizeVolumeProfileRegion({
    timeFromSec: t1,
    timeToSec: t2,
    priceFrom: Number(pBot),
    priceTo: Number(pTop),
  });
}

/**
 * Якорь клика: время (sec) + цена по координатам панели.
 */
function resolveChartClickAnchor(
  chart: IChartApi,
  series: ISeriesApi<'Candlestick'>,
  candles: readonly { time: number }[],
  param: MouseEventParams,
): UserDrawingAnchor | null {
  const point = param.point;
  if (!point) return null;
  const price = series.coordinateToPrice(point.y);
  if (price == null || !Number.isFinite(price)) return null;
  let timeSec: number | null = null;
  if (typeof param.time === 'number') {
    timeSec = param.time;
  } else {
    timeSec = volumeProfileXToTimeSec(chart, candles, point.x);
  }
  if (timeSec == null || !Number.isFinite(timeSec)) return null;
  return { time: timeSec, price: Number(price) };
}

/**
 * Новый id пользовательской фигуры.
 */
function createUserDrawingId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Округление цены к шагу (minstep).
 */
function snapPriceToTick(price: number, tick: number | null | undefined): number {
  if (!(tick != null && tick > 0) || !Number.isFinite(price)) return price;
  const rounded = Math.round(price / tick) * tick;
  return Number.isFinite(rounded) ? rounded : price;
}

/**
 * График цены по сделкам реплея (свечи, объём, playhead, алгосы/крупные/плотности, профиль объёма).
 * Горячий путь playback — {@link ReplayTradesChartHandle.setPlayback}, не props.
 */
export const ReplayTradesChart = forwardRef<ReplayTradesChartHandle, ReplayTradesChartProps>(function ReplayTradesChart(
  {
    candles,
    playheadMs,
    algos = EMPTY_REPLAY_ALGOS,
    largeTrades = EMPTY_REPLAY_LARGE_TRADES,
    densities = EMPTY_REPLAY_DENSITIES,
    volumeProfileToolActive = false,
    drawingTool = 'none',
    onDrawingToolChange,
    onAltLimitClick,
    onCancelLimitOrder,
    onMoveLimitOrder,
    autoTrendlines = [],
    roundLevels = null,
    roundLevelsTicker = '',
    drawingsSymbol = '',
    volumeProfileTrades = [],
    openInterest = null,
    priceTick = null,
    iceZonePoints = null,
    emptyMessage,
    className,
  },
  ref,
) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const priceTickRef = useRef(priceTick);
  priceTickRef.current = priceTick;
  const iceZonePointsRef = useRef(iceZonePoints);
  iceZonePointsRef.current = iceZonePoints;
  const drawingsSymbolRef = useRef(drawingsSymbol);
  drawingsSymbolRef.current = drawingsSymbol;
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const oiFizLongRef = useRef<ISeriesApi<'Line'> | null>(null);
  const oiFizShortRef = useRef<ISeriesApi<'Line'> | null>(null);
  const oiFizLongClientsRef = useRef<ISeriesApi<'Line'> | null>(null);
  const oiFizShortClientsRef = useRef<ISeriesApi<'Line'> | null>(null);
  const oiYurLongRef = useRef<ISeriesApi<'Line'> | null>(null);
  const oiYurShortRef = useRef<ISeriesApi<'Line'> | null>(null);
  const oiYurLongClientsRef = useRef<ISeriesApi<'Line'> | null>(null);
  const oiYurShortClientsRef = useRef<ISeriesApi<'Line'> | null>(null);
  const playheadLineRef = useRef<VertLine | null>(null);
  const algoMarkersRef = useRef<AlgoLetterMarkersPrimitive | null>(null);
  const densitySegmentsRef = useRef<DensityLevelSegmentsPrimitive | null>(null);
  const densityZoneCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const densityZonePaintModelsRef = useRef<readonly ChartDensityZonePaintModel[]>([]);
  const densityZonePaintRafRef = useRef(0);
  /** Overlay линейки (Shift+ЛКМ). */
  const rulerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  /** Левый Shift зажат — старт линейки. */
  const leftShiftRef = useRef(false);
  /** Активная линейка. */
  const rulerStateRef = useRef<ReplayChartRulerState | null>(null);
  const iceV2SegmentsRef = useRef<IceLevelSegmentsPrimitive | null>(null);
  const volumeProfilePrimitiveRef = useRef<VolumeProfileRegionPrimitive | null>(null);
  const imbalanceZonesRef = useRef<ImbalanceZoneBoxesPrimitive | null>(null);
  const userDrawingsRef = useRef<UserDrawingsPrimitive | null>(null);
  const userRectanglesRef = useRef<UserDrawingRectangle[]>([]);
  const userCurvesRef = useRef<UserDrawingCurve[]>([]);
  const userLevelsRef = useRef<UserDrawingLevel[]>([]);
  const drawingsHydratedRef = useRef(false);
  if (!drawingsHydratedRef.current) {
    const loaded = loadReplayUserDrawings(drawingsSymbol);
    userRectanglesRef.current = loaded.rectangles;
    userCurvesRef.current = loaded.curves;
    userLevelsRef.current = loaded.levels;
    drawingsHydratedRef.current = true;
  }
  /** Последняя цена под крестиком (для Alt+H) */
  const lastCrosshairPriceRef = useRef<number | null>(null);
  const drawingDraftRef = useRef<{
    kind: 'rectangle' | 'curve';
    start: UserDrawingAnchor;
  } | null>(null);
  const [selectedShapeTrash, setSelectedShapeTrash] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);
  const selectedShapeIdRef = useRef<string | null>(null);
  /** Редактирование прямоугольника: resize / drag */
  const rectEditRef = useRef<{
    id: string;
    handle: UserDrawingRectHandle;
    originTime: number;
    originPrice: number;
    bounds: { tMin: number; tMax: number; pMin: number; pMax: number };
    color?: string;
    moved: boolean;
    pointerId: number;
  } | null>(null);
  /** Редактирование линии (curve / trend): края или сдвиг */
  const lineEditRef = useRef<{
    id: string;
    kind: 'curve' | 'trendline';
    handle: UserDrawingLineHandle;
    originTime: number;
    originPrice: number;
    time1: number;
    price1: number;
    time2: number;
    price2: number;
    rayTimeSec?: number;
    color?: string;
    moved: boolean;
    pointerId: number;
  } | null>(null);
  /** Перенос бесконечной горизонтали по цене */
  const levelEditRef = useRef<{
    id: string;
    originPrice: number;
    price: number;
    moved: boolean;
    pointerId: number;
  } | null>(null);
  /** Правки авто-наклонок (переживают setAutoTrendlines по id) */
  const trendEditsRef = useRef<Map<string, UserDrawingTrendline>>(new Map());
  /** Подавить click после drag/resize */
  const suppressShapeClickRef = useRef(false);
  const volumeProfileToolActiveRef = useRef(volumeProfileToolActive);
  volumeProfileToolActiveRef.current = volumeProfileToolActive;
  const drawingToolRef = useRef<ReplayChartDrawingTool>(drawingTool);
  drawingToolRef.current = drawingTool;
  const onDrawingToolChangeRef = useRef(onDrawingToolChange);
  onDrawingToolChangeRef.current = onDrawingToolChange;
  const onAltLimitClickRef = useRef(onAltLimitClick);
  onAltLimitClickRef.current = onAltLimitClick;
  const onCancelLimitOrderRef = useRef(onCancelLimitOrder);
  onCancelLimitOrderRef.current = onCancelLimitOrder;
  const onMoveLimitOrderRef = useRef(onMoveLimitOrder);
  onMoveLimitOrderRef.current = onMoveLimitOrder;
  const altLimitClickArmedRef = useRef(false);
  const phantomLimitLineRef = useRef<IPriceLine | null>(null);
  const [limitBadges, setLimitBadges] = useState<
    Array<ReplayVirtualLimitChartOrder & { y: number }>
  >([]);
  /** Фантом будущей лимитки при зажатом Alt */
  const [altPhantom, setAltPhantom] = useState<{ price: number; y: number } | null>(null);
  /** Drag лимитки за grip слева */
  const limitDragRef = useRef<{
    id: string;
    side: 'buy' | 'sell';
    qty: number;
    pointerId: number;
  } | null>(null);
  const limitDragPriceRef = useRef<number | null>(null);
  const limitDragMovedRef = useRef(false);
  const autoTrendlinesRef = useRef<readonly UserDrawingTrendline[]>(autoTrendlines);
  autoTrendlinesRef.current = autoTrendlines;
  const roundLevelLinesRef = useRef<IPriceLine[]>([]);
  const roundLevelsRef = useRef(roundLevels);
  roundLevelsRef.current = roundLevels;
  const roundLevelsTickerRef = useRef(roundLevelsTicker);
  roundLevelsTickerRef.current = roundLevelsTicker;
  const volumeProfileTradesRef = useRef(volumeProfileTrades);
  const candlesRef = useRef(candles);
  /** Imperative setDetectionLayers; пустые props не затирают refs на каждом рендере. */
  const algosRef = useRef(algos);
  const largeTradesRef = useRef(largeTrades);
  /** Порог «крупной» в лотах: объём ≥ 2× рисуется с фиолетовым фоном. */
  const largeTradeBaselineRef = useRef(0);
  const densitiesRef = useRef(densities);
  const strategyMarkersRef = useRef<readonly ReplayStrategyChartMarker[]>([]);
  const strategySqueezesRef = useRef<readonly ReplayStrategySqueezeChartHit[]>([]);
  const virtualLimitOrdersRef = useRef<readonly ReplayVirtualLimitChartOrder[]>([]);
  const virtualLimitLinesRef = useRef<IPriceLine[]>([]);
  const imbalanceZonesDataRef = useRef<
    readonly {
      timeFromSec: number;
      timeToSec: number;
      barSec: number;
      high: number;
      low: number;
      outcome: 'open' | 'long' | 'short' | 'broken';
      reason?: string;
      kind?: 'support' | 'resistance' | 'imbalance';
      id?: string;
    }[]
  >([]);

  // Props → refs только при реальных данных (пустой prop не затирает imperative).
  useEffect(() => {
    if (volumeProfileTrades.length === 0) return;
    volumeProfileTradesRef.current = volumeProfileTrades;
  }, [volumeProfileTrades]);
  useEffect(() => {
    if (candles.length === 0) return;
    candlesRef.current = candles;
  }, [candles]);
  /** Когда minstep с API пришёл после первых свечей — обновить priceFormat и зону ice. */
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    const priceFormat = resolveReplayChartPriceFormat(candlesRef.current, priceTick);
    series.applyOptions({
      priceFormat: {
        type: 'price',
        precision: priceFormat.precision,
        minMove: priceFormat.minMove,
      },
    });
    iceV2SegmentsRef.current?.setPointSize(priceTick);
    densitySegmentsRef.current?.setPointSize(priceTick);
  }, [priceTick]);
  useEffect(() => {
    iceV2SegmentsRef.current?.setZonePoints(iceZonePoints);
    densitySegmentsRef.current?.setZonePoints(iceZonePoints);
  }, [iceZonePoints]);
  const [chartTooltip, setChartTooltip] = useState<ChartTooltipState | null>(null);
  const chartTooltipRef = useRef<HTMLDivElement>(null);
  const [chartTooltipLayout, setChartTooltipLayout] = useState<ChartTooltipLayout | null>(null);
  /** TV pinned-тултип для крупных сделок (тот же, что TWChart / cluster). */
  const [pinnedSizeTooltip, setPinnedSizeTooltip] = useState<ChartPinnedMarkTooltipState | null>(
    null,
  );
  const pinnedSizeTooltipElRef = useRef<HTMLDivElement | null>(null);
  const [overlaySize, setOverlaySize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const wrapEl = wrapRef.current;
    if (!wrapEl) return;
    const sync = () => {
      setOverlaySize({ width: wrapEl.clientWidth, height: wrapEl.clientHeight });
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(wrapEl);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!chartTooltip) {
      setChartTooltipLayout(null);
      return;
    }
    const tipEl = chartTooltipRef.current;
    const wrapEl = wrapRef.current;
    if (!tipEl || !wrapEl) return;
    const gap = ALGO_LETTER_MARKER_RADIUS_MEDIA + TOOLTIP_MARKER_GAP_PX;
    setChartTooltipLayout(
      resolveChartTooltipLayout({
        anchorX: chartTooltip.x,
        anchorY: chartTooltip.y,
        preferred: chartTooltip.placement,
        tipW: tipEl.offsetWidth,
        tipH: tipEl.offsetHeight,
        wrapW: wrapEl.clientWidth,
        wrapH: wrapEl.clientHeight,
        gap,
      }),
    );
  }, [chartTooltip]);
  const [vpRegion, setVpRegion] = useState<VolumeProfileRegion | null>(null);
  const [vpOverlay, setVpOverlay] = useState<VolumeProfileOverlayRect | null>(null);
  /** Пользователь закрыл область крестиком — не создавать снова, пока не выключат инструмент. */
  const vpUserClearedRef = useRef(false);
  const vpRegionRef = useRef<VolumeProfileRegion | null>(null);
  const vpTickRef = useRef(1);
  const vpDraggingRef = useRef(false);
  const vpOverlayElRef = useRef<HTMLDivElement | null>(null);
  const vpDragRef = useRef<{
    mode: VolumeProfileDragMode;
    startX: number;
    startY: number;
    origin: VolumeProfileOverlayRect;
  } | null>(null);

  /**
   * Мгновенно пересчитывает гистограмму из локального буфера сделок (без React/бэка).
   */
  const paintVolumeProfile = (region: VolumeProfileRegion | null, overlayRect?: VolumeProfileOverlayRect | null) => {
    vpRegionRef.current = region;
    const primitive = volumeProfilePrimitiveRef.current;
    if (!primitive) return;
    if (!region) {
      primitive.setProfile(null, []);
      return;
    }
    const bins = buildVolumeProfileBins(volumeProfileTradesRef.current, region, vpTickRef.current);
    const media =
      overlayRect != null
        ? {
            mediaXFrom: overlayRect.left,
            mediaXTo: overlayRect.left + overlayRect.width,
          }
        : {};
    primitive.setProfile(
      {
        timeFromSec: region.timeFromSec,
        timeToSec: region.timeToSec,
        priceFrom: region.priceFrom,
        priceTo: region.priceTo,
        ...media,
      },
      bins,
      vpTickRef.current,
    );
    if (overlayRect && vpOverlayElRef.current) {
      const el = vpOverlayElRef.current;
      el.style.left = `${overlayRect.left}px`;
      el.style.top = `${overlayRect.top}px`;
      el.style.width = `${overlayRect.width}px`;
      el.style.height = `${overlayRect.height}px`;
    }
  };

  /**
   * Canvas групп плотностей (паритет live TWChart): stair-path + гистограмма.
   * X — через LWC timeScale (как VP), не TV barLayout: иначе правый край уезжает в price scale.
   */
  const paintDensityZoneCanvas = () => {
    const canvas = densityZoneCanvasRef.current;
    const wrap = wrapRef.current;
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!canvas || !wrap || !chart || !series) return;
    const width = Math.max(1, wrap.clientWidth);
    const height = Math.max(1, wrap.clientHeight);
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const models = densityZonePaintModelsRef.current;
    if (!models.length) return;
    const ts = chart.timeScale();
    const visible = ts.getVisibleRange();
    if (!visible || typeof visible.from !== 'number' || typeof visible.to !== 'number') return;
    if (!(visible.to > visible.from)) return;
    const paneWidth = Math.max(1, Math.min(width, Math.floor(ts.width()) || width));
    const plot: ChartPlotAreaRect = { left: 0, top: 0, width: paneWidth, height };
    const candles = candlesRef.current;
    paintChartDensityZones({
      ctx,
      plot,
      visibleFrom: visible.from,
      visibleTo: visible.to,
      timeToX: (timeSec) => volumeProfileTimeToX(chart, candles, timeSec),
      priceToY: (price) => series.priceToCoordinate(price),
      models,
    });
  };

  const scheduleDensityZonePaint = () => {
    if (densityZonePaintRafRef.current) return;
    densityZonePaintRafRef.current = requestAnimationFrame(() => {
      densityZonePaintRafRef.current = 0;
      paintDensityZoneCanvas();
    });
  };

  const clearRulerCanvas = () => {
    const canvas = rulerCanvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const cssWidth = Math.max(1, wrap.clientWidth);
    const cssHeight = Math.max(1, wrap.clientHeight);
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.floor(cssWidth * dpr) || canvas.height !== Math.floor(cssHeight * dpr)) {
      canvas.width = Math.floor(cssWidth * dpr);
      canvas.height = Math.floor(cssHeight * dpr);
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearReplayChartRulerCanvas(ctx, cssWidth, cssHeight);
  };

  const paintRulerCanvas = () => {
    const ruler = rulerStateRef.current;
    if (!ruler) {
      clearRulerCanvas();
      return;
    }
    const canvas = rulerCanvasRef.current;
    const wrap = wrapRef.current;
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!canvas || !wrap || !chart || !series) return;
    const cssWidth = Math.max(1, wrap.clientWidth);
    const cssHeight = Math.max(1, wrap.clientHeight);
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.floor(cssWidth * dpr) || canvas.height !== Math.floor(cssHeight * dpr)) {
      canvas.width = Math.floor(cssWidth * dpr);
      canvas.height = Math.floor(cssHeight * dpr);
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const candles = candlesRef.current;
    const barSec = resolveVolumeProfileCandleStepSec(candles);
    const measurement = computeReplayChartRulerMeasurement(
      ruler.start,
      ruler.end,
      candles,
      barSec,
    );
    const startX = volumeProfileTimeToX(chart, candles, ruler.start.time);
    const startY = series.priceToCoordinate(ruler.start.price);
    if (startX == null || startY == null) {
      clearReplayChartRulerCanvas(ctx, cssWidth, cssHeight);
      return;
    }
    const colors = resolveTwChartThemeColors();
    drawReplayChartRuler(ctx, {
      ruler,
      cssWidth,
      cssHeight,
      startX,
      startY,
      measurement,
      upColor: colors.success,
      downColor: colors.destructive,
      neutralColor: colors.crosshair,
    });
  };

  const clearRuler = () => {
    rulerStateRef.current = null;
    clearRulerCanvas();
  };

  const applyChartMarkers = (nextCandles: readonly ReplayTradeCandle[]) => {
    const letterPrimitive = algoMarkersRef.current;
    const densityPrimitive = densitySegmentsRef.current;
    const colors = resolveTwChartThemeColors();
    if (letterPrimitive) {
      const algoMarkers = buildReplayAlgoChartMarkers(algosRef.current, nextCandles, {
        buy: colors.success,
        sell: colors.destructive,
      });
      const largeMarkers = buildReplayLargeTradeChartMarkers(
        largeTradesRef.current,
        nextCandles,
        {
          buy: colors.success,
          sell: colors.destructive,
          buyFill: withAlpha(colors.success, 0.35),
          sellFill: withAlpha(colors.destructive, 0.35),
        },
        { baselineVolume: largeTradeBaselineRef.current },
      );
      const squeezeMarkers = buildReplayLargeTradeChartMarkers(
        strategySqueezesRef.current.map((s) => ({
          timeMs: s.timeMs,
          side: s.side,
          qty: s.qty,
          minPrice: s.minPrice,
          maxPrice: s.maxPrice,
          printCount: s.count,
        })),
        nextCandles,
        {
          buy: colors.success,
          sell: colors.destructive,
          buyFill: withAlpha(colors.success, 0.4),
          sellFill: withAlpha(colors.destructive, 0.4),
        },
      ).map((m) => ({
        ...m,
        source: 'squeeze' as const,
        hits: m.hits.map((hit) => ({
          ...hit,
          label: hit.side === 'buy' ? 'BUY SQUEEZE' : 'SELL SQUEEZE',
        })),
      }));
      const sortedCandleTimes = [...nextCandles.map((c) => c.time)].sort((a, b) => a - b);
      const strategyMapped = strategyMarkersRef.current.flatMap((m) => {
        const snapped =
          sortedCandleTimes.length > 0
            ? snapMsToCandleTimeSec(m.timeMs > 0 ? m.timeMs : m.time * 1000, sortedCandleTimes)
            : m.time;
        if (snapped == null) return [];
        const isExit = m.kind === 'exit';
        const isLong = m.side === 'long';
        const textColor = isExit
          ? colors.primary
          : isLong
            ? colors.success
            : colors.destructive;
        // Вход long / выход short → стрелка вверх; вход short / выход long → вниз
        const shape = isExit
          ? isLong
            ? ('arrowDown' as const)
            : ('arrowUp' as const)
          : isLong
            ? ('arrowUp' as const)
            : ('arrowDown' as const);
        return [
          {
            time: snapped as UTCTimestamp,
            price: m.price,
            position: 'atPrice' as const,
            letter: m.letter,
            shape,
            fillColor: withAlpha(textColor, isExit ? 0.55 : 0.65),
            textColor,
            source: 'strategy' as const,
            strategyKind: m.kind,
            tradeId: m.tradeId,
            hits: [
              {
                timeMs: m.timeMs > 0 ? m.timeMs : m.time * 1000,
                volume: 0,
                side: (isLong ? 'buy' : 'sell') as 'buy' | 'sell',
                minPrice: m.price,
                maxPrice: m.price,
                label: m.reason,
                ...(m.pnl != null ? { pnl: m.pnl } : {}),
              },
            ],
          },
        ];
      });
      const markers = [...algoMarkers, ...largeMarkers, ...squeezeMarkers, ...strategyMapped].sort(
        (a, b) => a.time - b.time,
      );
      letterPrimitive.setMarkers(
        markers.map((m) => ({
          time: m.time as UTCTimestamp,
          price: m.price,
          position: m.position,
          letter: m.letter,
          shape:
            'shape' in m && m.shape
              ? m.shape
              : m.source === 'algo'
                ? ('dot' as const)
                : undefined,
          fillColor: m.fillColor,
          textColor: m.textColor,
          source: m.source,
          strategyKind: 'strategyKind' in m ? m.strategyKind : undefined,
          tradeId: 'tradeId' in m ? m.tradeId : undefined,
          active: 'active' in m ? m.active : undefined,
          hits: [...m.hits],
        })),
      );
    }
    if (densityPrimitive) {
      const segments = buildReplayDensityChartSegments(densitiesRef.current, nextCandles, {
        bid: withAlpha('rgb(139, 92, 246)', 0.85),
        ask: withAlpha('rgb(192, 132, 252)', 0.9),
      });
      densityPrimitive.setSegments(
        segments.map((s) => ({
          timeFrom: s.timeFrom as UTCTimestamp,
          timeTo: s.timeTo as UTCTimestamp,
          price: s.price,
          side: s.side,
          color: s.color,
          initialVolume: s.initialVolume,
          volume: s.volume,
          startTimeMs: s.startTimeMs,
          lastTimeMs: s.lastTimeMs,
          changeKind: s.changeKind,
        })),
      );
    }
  };

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;

    const colors = resolveTwChartThemeColors();

    const timeFormatter = (time: Time): string => {
      if (typeof time !== 'number') return '';
      const d = new Date(time * 1000);
      const pad = (n: number) => String(n).padStart(2, '0');
      const base = `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      // Субсекундные бары (0.5с) — показываем десятые.
      const frac = Math.round((time - Math.floor(time)) * 10);
      return frac > 0 ? `${base}.${frac}` : base;
    };
    const tickMarkFormatter = (time: Time, tickMarkType: TickMarkType, locale: string): string | null =>
      formatBacktestingChartTickMark(time, tickMarkType, locale);

    const chart = createChart(wrap, {
      width: Math.max(1, wrap.clientWidth),
      height: Math.max(1, wrap.clientHeight),
      layout: {
        background: { type: ColorType.Solid, color: colors.background },
        textColor: colors.scaleText,
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: colors.grid },
        horzLines: { color: colors.grid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: colors.crosshair },
        horzLine: { color: colors.crosshair },
      },
      rightPriceScale: {
        borderVisible: false,
        borderColor: colors.separator,
        scaleMargins: { top: 0.08, bottom: 0.28 },
      },
      leftPriceScale: {
        visible: false,
        borderVisible: false,
        borderColor: colors.separator,
        scaleMargins: { top: 0.72, bottom: 0.14 },
      },
      localization: {
        locale: typeof navigator !== 'undefined' ? navigator.language : 'ru-RU',
        timeFormatter,
      },
      timeScale: {
        borderVisible: false,
        borderColor: colors.separator,
        timeVisible: true,
        secondsVisible: true,
        rightOffset: REPLAY_CHART_RIGHT_OFFSET_BARS,
        tickMarkFormatter,
      },
    });

    // LWC v5: addSeries(Definition, options) вместо addCandlestickSeries / addLineSeries.
    const series = chart.addSeries(CandlestickSeries, {
      upColor: colors.success,
      downColor: colors.destructive,
      borderUpColor: colors.success,
      borderDownColor: colors.destructive,
      wickUpColor: colors.success,
      wickDownColor: colors.destructive,
      priceFormat: {
        type: 'price',
        precision: 0,
        minMove: 1,
      },
    });

    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.78, bottom: 0 },
      borderVisible: false,
    });

    const oiFizLong = chart.addSeries(LineSeries, {
      color: 'var(--tmp-22c55e)',
      lineWidth: 2,
      priceScaleId: 'oi',
      lastValueVisible: true,
      priceLineVisible: false,
      title: 'OI физ Long',
      visible: false,
    });
    const oiFizShort = chart.addSeries(LineSeries, {
      color: 'var(--tmp-ef4444)',
      lineWidth: 2,
      priceScaleId: 'oi',
      lastValueVisible: true,
      priceLineVisible: false,
      title: 'OI физ Short',
      visible: false,
    });
    const oiYurLong = chart.addSeries(LineSeries, {
      color: 'var(--tmp-3b82f6)',
      lineWidth: 2,
      priceScaleId: 'oi',
      lastValueVisible: true,
      priceLineVisible: false,
      title: 'OI юр Long',
      visible: false,
    });
    const oiYurShort = chart.addSeries(LineSeries, {
      color: 'var(--tmp-f97316)',
      lineWidth: 2,
      priceScaleId: 'oi',
      lastValueVisible: true,
      priceLineVisible: false,
      title: 'OI юр Short',
      visible: false,
    });
    const oiFizLongClients = chart.addSeries(LineSeries, {
      color: 'var(--tmp-86efac)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceScaleId: 'left',
      lastValueVisible: true,
      priceLineVisible: false,
      title: 'Участн. физ Long',
      visible: false,
    });
    const oiFizShortClients = chart.addSeries(LineSeries, {
      color: 'var(--tmp-fca5a5)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceScaleId: 'left',
      lastValueVisible: true,
      priceLineVisible: false,
      title: 'Участн. физ Short',
      visible: false,
    });
    const oiYurLongClients = chart.addSeries(LineSeries, {
      color: 'var(--tmp-93c5fd)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceScaleId: 'left',
      lastValueVisible: true,
      priceLineVisible: false,
      title: 'Участн. юр Long',
      visible: false,
    });
    const oiYurShortClients = chart.addSeries(LineSeries, {
      color: 'var(--tmp-fdba74)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceScaleId: 'left',
      lastValueVisible: true,
      priceLineVisible: false,
      title: 'Участн. юр Short',
      visible: false,
    });
    chart.priceScale('oi').applyOptions({
      scaleMargins: { top: 0.72, bottom: 0.14 },
      borderVisible: false,
      visible: false,
    });
    chart.priceScale('left').applyOptions({
      scaleMargins: { top: 0.72, bottom: 0.14 },
      borderVisible: false,
      visible: false,
    });

    const algoMarkers = new AlgoLetterMarkersPrimitive();
    series.attachPrimitive(algoMarkers);
    algoMarkersRef.current = algoMarkers;

    const densitySegments = new DensityLevelSegmentsPrimitive();
    densitySegments.setPointSize(priceTickRef.current);
    densitySegments.setZonePoints(iceZonePointsRef.current);
    series.attachPrimitive(densitySegments);
    densitySegmentsRef.current = densitySegments;

    const iceV2Segments = new IceLevelSegmentsPrimitive();
    iceV2Segments.setPointSize(priceTickRef.current);
    iceV2Segments.setZonePoints(iceZonePointsRef.current);
    series.attachPrimitive(iceV2Segments);
    iceV2SegmentsRef.current = iceV2Segments;

    const colorsTheme = resolveTwChartThemeColors();
    const volumeProfile = new VolumeProfileRegionPrimitive({
      fillColor: withAlpha('rgb(139, 92, 246)', 0.08),
      borderColor: withAlpha('rgb(139, 92, 246)', 0.55),
      buyColor: withAlpha(colorsTheme.success, 0.55),
      sellColor: withAlpha(colorsTheme.destructive, 0.55),
      pocColor: withAlpha(colorsTheme.primary, 0.95),
    });
    series.attachPrimitive(volumeProfile);
    volumeProfilePrimitiveRef.current = volumeProfile;

    const imbalanceZones = new ImbalanceZoneBoxesPrimitive();
    series.attachPrimitive(imbalanceZones);
    imbalanceZonesRef.current = imbalanceZones;

    const userDrawings = new UserDrawingsPrimitive({
      color: withAlpha(colorsTheme.primary, 0.95),
      previewColor: withAlpha(colorsTheme.primary, 0.5),
    });
    series.attachPrimitive(userDrawings);
    userDrawingsRef.current = userDrawings;
    userDrawings.setTrendlines([...autoTrendlinesRef.current]);
    userDrawings.setRectangles(userRectanglesRef.current);
    userDrawings.setCurves(userCurvesRef.current);
    userDrawings.setLevels(userLevelsRef.current);

    chartRef.current = chart;
    seriesRef.current = series;
    volumeRef.current = volume;
    oiFizLongRef.current = oiFizLong;
    oiFizShortRef.current = oiFizShort;
    oiFizLongClientsRef.current = oiFizLongClients;
    oiFizShortClientsRef.current = oiFizShortClients;
    oiYurLongRef.current = oiYurLong;
    oiYurShortRef.current = oiYurShort;
    oiYurLongClientsRef.current = oiYurLongClients;
    oiYurShortClientsRef.current = oiYurShortClients;

    const persistUserShapes = () => {
      saveReplayUserDrawings(drawingsSymbolRef.current, {
        rectangles: userRectanglesRef.current,
        curves: userCurvesRef.current,
        levels: userLevelsRef.current,
      });
    };

    const syncUserShapes = () => {
      const drawings = userDrawingsRef.current;
      if (!drawings) return;
      drawings.setRectangles(userRectanglesRef.current);
      drawings.setCurves(userCurvesRef.current);
      drawings.setLevels(userLevelsRef.current);
      persistUserShapes();
    };

    const placeUserLevelAtPrice = (price: number) => {
      const drawings = userDrawingsRef.current;
      if (!drawings || !(price > 0)) return;
      const level: UserDrawingLevel = {
        id: createUserDrawingId('level'),
        price,
      };
      userLevelsRef.current = [...userLevelsRef.current, level];
      drawings.setLevels(userLevelsRef.current);
      persistUserShapes();
      drawings.setPreview(null);
      drawings.setSelectedShapeId(level.id);
      selectedShapeIdRef.current = level.id;
      drawings.updateAllViews();
      const trash = drawings.getTrashAnchor(level.id);
      if (trash) {
        setSelectedShapeTrash({ id: level.id, x: trash.x, y: trash.y });
      }
      onDrawingToolChangeRef.current?.('none');
    };

    const clearAltPhantom = () => {
      const seriesApi = seriesRef.current;
      if (phantomLimitLineRef.current && seriesApi) {
        try {
          seriesApi.removePriceLine(phantomLimitLineRef.current);
        } catch {
          /* ignore */
        }
      }
      phantomLimitLineRef.current = null;
      setAltPhantom(null);
    };

    const updateAltPhantomAtClientY = (clientY: number) => {
      if (!onAltLimitClickRef.current) {
        clearAltPhantom();
        return;
      }
      const seriesApi = seriesRef.current;
      if (!seriesApi) return;
      const yMedia = clientY - wrap.getBoundingClientRect().top;
      const raw = seriesApi.coordinateToPrice(yMedia);
      if (raw == null || !Number.isFinite(raw) || !(Number(raw) > 0)) {
        clearAltPhantom();
        return;
      }
      const price = snapPriceToTick(Number(raw), priceTickRef.current);
      if (!(price > 0)) {
        clearAltPhantom();
        return;
      }
      const y = seriesApi.priceToCoordinate(price);
      if (y == null) {
        clearAltPhantom();
        return;
      }
      const colors = resolveTwChartThemeColors();
      if (phantomLimitLineRef.current) {
        phantomLimitLineRef.current.applyOptions({ price });
      } else {
        phantomLimitLineRef.current = seriesApi.createPriceLine({
          price,
          color: withAlpha(colors.primary, 0.55),
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
          title: '',
        });
      }
      setAltPhantom({ price, y });
    };

    const resolvePointerAnchor = (
      clientX: number,
      clientY: number,
    ): UserDrawingAnchor | null => {
      const chartApi = chartRef.current;
      const seriesApi = seriesRef.current;
      if (!chartApi || !seriesApi) return null;
      const box = wrap.getBoundingClientRect();
      const x = clientX - box.left;
      const y = clientY - box.top;
      const raw = seriesApi.coordinateToPrice(y);
      if (raw == null || !Number.isFinite(raw)) return null;
      const timeSec = volumeProfileXToTimeSec(chartApi, candlesRef.current, x);
      if (timeSec == null || !Number.isFinite(timeSec)) return null;
      return {
        time: timeSec,
        price: snapPriceToTick(Number(raw), priceTickRef.current),
      };
    };

    const applyRectEditAt = (clientX: number, clientY: number) => {
      const session = rectEditRef.current;
      const drawings = userDrawingsRef.current;
      if (!session || !drawings) return;
      const anchor = resolvePointerAnchor(clientX, clientY);
      if (!anchor) return;
      const nextBounds = applyUserDrawingRectHandle(
        session.bounds,
        session.handle,
        anchor.time,
        anchor.price,
        session.handle === 'body'
          ? {
              time: session.originTime,
              price: session.originPrice,
              tMin: session.bounds.tMin,
              tMax: session.bounds.tMax,
              pMin: session.bounds.pMin,
              pMax: session.bounds.pMax,
            }
          : undefined,
      );
      if (
        Math.abs(anchor.time - session.originTime) > 1e-9 ||
        Math.abs(anchor.price - session.originPrice) > 1e-12
      ) {
        session.moved = true;
      }
      const nextRect = rectFromNormalizedBounds(session.id, nextBounds, session.color);
      userRectanglesRef.current = userRectanglesRef.current.map((item) =>
        item.id === session.id ? nextRect : item,
      );
      drawings.setRectangles(userRectanglesRef.current);
      drawings.setSelectedShapeId(session.id);
      const trash = drawings.getTrashAnchor(session.id);
      if (trash) {
        setSelectedShapeTrash({ id: session.id, x: trash.x, y: trash.y });
      }
    };

    const endRectEdit = (event: PointerEvent) => {
      const session = rectEditRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      if (session.moved) {
        suppressShapeClickRef.current = true;
        persistUserShapes();
      }
      rectEditRef.current = null;
      try {
        wrap.releasePointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
    };

    const applyLineEditAt = (clientX: number, clientY: number) => {
      const session = lineEditRef.current;
      const drawings = userDrawingsRef.current;
      if (!session || !drawings) return;
      const anchor = resolvePointerAnchor(clientX, clientY);
      if (!anchor) return;
      const nextGeom = applyUserDrawingLineHandle(
        {
          time1: session.time1,
          price1: session.price1,
          time2: session.time2,
          price2: session.price2,
        },
        session.handle,
        anchor.time,
        anchor.price,
        session.handle === 'body'
          ? {
              time1: session.time1,
              price1: session.price1,
              time2: session.time2,
              price2: session.price2,
              pointerTime: session.originTime,
              pointerPrice: session.originPrice,
            }
          : undefined,
      );
      if (
        Math.abs(anchor.time - session.originTime) > 1e-9 ||
        Math.abs(anchor.price - session.originPrice) > 1e-12
      ) {
        session.moved = true;
      }
      if (session.kind === 'curve') {
        const nextCurve: UserDrawingCurve = {
          id: session.id,
          time1: nextGeom.time1,
          price1: nextGeom.price1,
          time2: nextGeom.time2,
          price2: nextGeom.price2,
          ...(session.color ? { color: session.color } : {}),
        };
        userCurvesRef.current = userCurvesRef.current.map((item) =>
          item.id === session.id ? nextCurve : item,
        );
        drawings.setCurves(userCurvesRef.current);
        drawings.setSelectedShapeId(session.id);
        const trash = drawings.getTrashAnchor(session.id);
        if (trash) {
          setSelectedShapeTrash({ id: session.id, x: trash.x, y: trash.y });
        }
        return;
      }
      const dT =
        session.handle === 'body' ? nextGeom.time1 - session.time1 : 0;
      const nextTrend: UserDrawingTrendline = {
        id: session.id,
        time1: nextGeom.time1,
        price1: nextGeom.price1,
        time2: nextGeom.time2,
        price2: nextGeom.price2,
        ...(session.color ? { color: session.color } : {}),
        ...(session.rayTimeSec != null
          ? {
              rayTimeSec:
                session.handle === 'body'
                  ? session.rayTimeSec + dT
                  : session.rayTimeSec,
            }
          : {}),
      };
      trendEditsRef.current.set(session.id, nextTrend);
      const merged = autoTrendlinesRef.current.map((item) =>
        item.id === session.id ? nextTrend : item,
      );
      autoTrendlinesRef.current = merged;
      drawings.setTrendlines(merged);
      drawings.setSelectedShapeId(session.id);
    };

    const endLineEdit = (event: PointerEvent) => {
      const session = lineEditRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      if (session.moved) {
        suppressShapeClickRef.current = true;
        if (session.kind === 'curve') {
          persistUserShapes();
        }
      }
      lineEditRef.current = null;
      try {
        wrap.releasePointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
    };

    const applyLevelEditAt = (clientY: number) => {
      const session = levelEditRef.current;
      const drawings = userDrawingsRef.current;
      const seriesApi = seriesRef.current;
      if (!session || !drawings || !seriesApi) return;
      const y = clientY - wrap.getBoundingClientRect().top;
      const raw = seriesApi.coordinateToPrice(y);
      if (raw == null || !Number.isFinite(raw)) return;
      const price = snapPriceToTick(Number(raw), priceTickRef.current);
      if (!(price > 0)) return;
      if (Math.abs(price - session.originPrice) > 1e-12) {
        session.moved = true;
      }
      session.price = price;
      userLevelsRef.current = userLevelsRef.current.map((item) =>
        item.id === session.id ? { ...item, price } : item,
      );
      drawings.setLevels(userLevelsRef.current);
      drawings.setSelectedShapeId(session.id);
      drawings.updateAllViews();
      const trash = drawings.getTrashAnchor(session.id);
      if (trash) {
        setSelectedShapeTrash({ id: session.id, x: trash.x, y: trash.y });
      }
    };

    const endLevelEdit = (event: PointerEvent) => {
      const session = levelEditRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      if (session.moved) {
        suppressShapeClickRef.current = true;
        persistUserShapes();
      }
      levelEditRef.current = null;
      try {
        wrap.releasePointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
    };

    const onChartPointerDown = (event: PointerEvent) => {
      if (event.altKey && (event.button === 0 || event.button === 2)) {
        if (!onAltLimitClickRef.current) return;
        const seriesApi = seriesRef.current;
        if (!seriesApi) return;
        const y = event.clientY - wrap.getBoundingClientRect().top;
        const raw = seriesApi.coordinateToPrice(y);
        if (raw == null || !Number.isFinite(raw) || !(Number(raw) > 0)) return;
        const price = snapPriceToTick(Number(raw), priceTickRef.current);
        if (!(price > 0)) return;
        const side: 'buy' | 'sell' = event.button === 0 ? 'buy' : 'sell';
        altLimitClickArmedRef.current = true;
        event.preventDefault();
        event.stopPropagation();
        onAltLimitClickRef.current(price, side);
        return;
      }

      if (event.button !== 0) return;

      // Линейка: повторный клик снимает; Shift+ЛКМ — старт (как canvas-скринер).
      if (rulerStateRef.current) {
        event.preventDefault();
        event.stopPropagation();
        clearRuler();
        return;
      }
      if (leftShiftRef.current) {
        if (drawingToolRef.current !== 'none') return;
        if (volumeProfileToolActiveRef.current) return;
        const box = wrap.getBoundingClientRect();
        const x = event.clientX - box.left;
        const y = event.clientY - box.top;
        const anchor = resolvePointerAnchor(event.clientX, event.clientY);
        if (!anchor) return;
        event.preventDefault();
        event.stopPropagation();
        rulerStateRef.current = {
          start: anchor,
          end: anchor,
          cursor: { x, y },
        };
        setChartTooltip(null);
        paintRulerCanvas();
        return;
      }

      if (drawingToolRef.current !== 'none') return;
      if (volumeProfileToolActiveRef.current) return;
      const drawings = userDrawingsRef.current;
      if (!drawings) return;
      const box = wrap.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      const anchor = resolvePointerAnchor(event.clientX, event.clientY);
      if (!anchor) return;

      const levelHit = drawings.hitTestLevelHandle(x, y);
      if (levelHit) {
        const source = userLevelsRef.current.find((item) => item.id === levelHit.id);
        if (!source) return;
        event.preventDefault();
        event.stopPropagation();
        levelEditRef.current = {
          id: levelHit.id,
          originPrice: anchor.price,
          price: source.price,
          moved: false,
          pointerId: event.pointerId,
        };
        drawings.setSelectedShapeId(levelHit.id);
        selectedShapeIdRef.current = levelHit.id;
        drawings.updateAllViews();
        const trash = drawings.getTrashAnchor(levelHit.id);
        if (trash) {
          setSelectedShapeTrash({ id: levelHit.id, x: trash.x, y: trash.y });
        }
        setChartTooltip(null);
        try {
          wrap.setPointerCapture(event.pointerId);
        } catch {
          /* ignore */
        }
        wrap.style.cursor = 'ns-resize';
        return;
      }

      const rectHit = drawings.hitTestRectHandle(x, y);
      if (rectHit) {
        const source = userRectanglesRef.current.find((item) => item.id === rectHit.id);
        if (!source) return;
        event.preventDefault();
        event.stopPropagation();
        const bounds = normalizeUserDrawingRectBounds(source);
        rectEditRef.current = {
          id: rectHit.id,
          handle: rectHit.handle,
          originTime: anchor.time,
          originPrice: anchor.price,
          bounds,
          color: source.color,
          moved: false,
          pointerId: event.pointerId,
        };
        drawings.setSelectedShapeId(rectHit.id);
        selectedShapeIdRef.current = rectHit.id;
        const trash = drawings.getTrashAnchor(rectHit.id);
        if (trash) {
          setSelectedShapeTrash({ id: rectHit.id, x: trash.x, y: trash.y });
        }
        setChartTooltip(null);
        try {
          wrap.setPointerCapture(event.pointerId);
        } catch {
          /* ignore */
        }
        wrap.style.cursor = cursorForUserDrawingRectHandle(rectHit.handle);
        return;
      }

      const lineHit = drawings.hitTestLineHandle(x, y);
      if (!lineHit) return;
      if (lineHit.kind === 'curve') {
        const source = userCurvesRef.current.find((item) => item.id === lineHit.id);
        if (!source) return;
        event.preventDefault();
        event.stopPropagation();
        lineEditRef.current = {
          id: lineHit.id,
          kind: 'curve',
          handle: lineHit.handle,
          originTime: anchor.time,
          originPrice: anchor.price,
          time1: source.time1,
          price1: source.price1,
          time2: source.time2,
          price2: source.price2,
          color: source.color,
          moved: false,
          pointerId: event.pointerId,
        };
        drawings.setSelectedShapeId(lineHit.id);
        selectedShapeIdRef.current = lineHit.id;
        const trash = drawings.getTrashAnchor(lineHit.id);
        if (trash) {
          setSelectedShapeTrash({ id: lineHit.id, x: trash.x, y: trash.y });
        }
        setChartTooltip(null);
        try {
          wrap.setPointerCapture(event.pointerId);
        } catch {
          /* ignore */
        }
        wrap.style.cursor = cursorForUserDrawingLineHandle(lineHit.handle);
        return;
      }
      const trendSource =
        trendEditsRef.current.get(lineHit.id) ??
        autoTrendlinesRef.current.find((item) => item.id === lineHit.id);
      if (!trendSource) return;
      event.preventDefault();
      event.stopPropagation();
      lineEditRef.current = {
        id: lineHit.id,
        kind: 'trendline',
        handle: lineHit.handle,
        originTime: anchor.time,
        originPrice: anchor.price,
        time1: trendSource.time1,
        price1: trendSource.price1,
        time2: trendSource.time2,
        price2: trendSource.price2,
        rayTimeSec: trendSource.rayTimeSec,
        color: trendSource.color,
        moved: false,
        pointerId: event.pointerId,
      };
      drawings.setSelectedShapeId(lineHit.id);
      selectedShapeIdRef.current = lineHit.id;
      setSelectedShapeTrash(null);
      setChartTooltip(null);
      try {
        wrap.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      wrap.style.cursor = cursorForUserDrawingLineHandle(lineHit.handle);
    };
    const onChartPointerMove = (event: PointerEvent) => {
      if (levelEditRef.current && levelEditRef.current.pointerId === event.pointerId) {
        applyLevelEditAt(event.clientY);
        wrap.style.cursor = 'ns-resize';
        return;
      }
      if (rectEditRef.current && rectEditRef.current.pointerId === event.pointerId) {
        applyRectEditAt(event.clientX, event.clientY);
        wrap.style.cursor = cursorForUserDrawingRectHandle(rectEditRef.current.handle);
        return;
      }
      if (lineEditRef.current && lineEditRef.current.pointerId === event.pointerId) {
        applyLineEditAt(event.clientX, event.clientY);
        wrap.style.cursor = cursorForUserDrawingLineHandle(lineEditRef.current.handle);
        return;
      }
      if (rulerStateRef.current) {
        const box = wrap.getBoundingClientRect();
        const x = event.clientX - box.left;
        const y = event.clientY - box.top;
        const end = resolvePointerAnchor(event.clientX, event.clientY);
        const current = rulerStateRef.current;
        rulerStateRef.current = {
          start: current.start,
          end: end ?? current.end,
          cursor: { x, y },
        };
        paintRulerCanvas();
        return;
      }
      if (!event.altKey || !onAltLimitClickRef.current) {
        if (phantomLimitLineRef.current) clearAltPhantom();
        return;
      }
      updateAltPhantomAtClientY(event.clientY);
    };
    const onChartPointerUp = (event: PointerEvent) => {
      endLevelEdit(event);
      endRectEdit(event);
      endLineEdit(event);
    };
    const onChartPointerLeave = () => {
      if (rectEditRef.current || lineEditRef.current || levelEditRef.current) return;
      clearAltPhantom();
    };
    const onChartContextMenu = (event: MouseEvent) => {
      if (!event.altKey || !onAltLimitClickRef.current) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const onWindowKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Alt') clearAltPhantom();
      if (event.code === 'ShiftLeft') leftShiftRef.current = false;
    };
    const onWindowKeyDownShift = (event: KeyboardEvent) => {
      if (event.code === 'ShiftLeft') leftShiftRef.current = true;
    };
    const onWindowBlur = () => {
      clearAltPhantom();
      leftShiftRef.current = false;
      rectEditRef.current = null;
      lineEditRef.current = null;
      levelEditRef.current = null;
    };
    wrap.addEventListener('pointerdown', onChartPointerDown, true);
    wrap.addEventListener('pointermove', onChartPointerMove, true);
    wrap.addEventListener('pointerup', onChartPointerUp, true);
    wrap.addEventListener('pointercancel', onChartPointerUp, true);
    wrap.addEventListener('pointerleave', onChartPointerLeave);
    wrap.addEventListener('contextmenu', onChartContextMenu, true);
    window.addEventListener('keydown', onWindowKeyDownShift);
    window.addEventListener('keyup', onWindowKeyUp);
    window.addEventListener('blur', onWindowBlur);

    const onClick = (param: MouseEventParams) => {
      if (suppressShapeClickRef.current) {
        suppressShapeClickRef.current = false;
        setChartTooltip(null);
        return;
      }
      if (altLimitClickArmedRef.current) {
        altLimitClickArmedRef.current = false;
        setChartTooltip(null);
        return;
      }
      const point = param.point;
      // В режиме профиля клик не ставит область (она появляется при включении инструмента).
      if (volumeProfileToolActiveRef.current) {
        setChartTooltip(null);
        return;
      }

      const tool = drawingToolRef.current;
      if (tool === 'level') {
        setChartTooltip(null);
        const chartApi = chartRef.current;
        const seriesApi = seriesRef.current;
        if (!chartApi || !seriesApi) return;
        const anchor = resolveChartClickAnchor(chartApi, seriesApi, candlesRef.current, param);
        if (!anchor) return;
        placeUserLevelAtPrice(anchor.price);
        return;
      }
      if (tool === 'rectangle' || tool === 'curve') {
        setChartTooltip(null);
        const chartApi = chartRef.current;
        const seriesApi = seriesRef.current;
        const drawings = userDrawingsRef.current;
        if (!chartApi || !seriesApi || !drawings) return;
        const anchor = resolveChartClickAnchor(chartApi, seriesApi, candlesRef.current, param);
        if (!anchor) return;
        const draft = drawingDraftRef.current;
        if (!draft || draft.kind !== tool) {
          drawingDraftRef.current = { kind: tool, start: anchor };
          drawings.setPreview({
            kind: tool,
            time: anchor.time,
            price: anchor.price,
            start: anchor,
          });
          return;
        }
        if (tool === 'rectangle') {
          const rect: UserDrawingRectangle = {
            id: createUserDrawingId('rect'),
            time1: draft.start.time,
            price1: draft.start.price,
            time2: anchor.time,
            price2: anchor.price,
          };
          userRectanglesRef.current = [...userRectanglesRef.current, rect];
        } else {
          const curve: UserDrawingCurve = {
            id: createUserDrawingId('curve'),
            time1: draft.start.time,
            price1: draft.start.price,
            time2: anchor.time,
            price2: anchor.price,
          };
          userCurvesRef.current = [...userCurvesRef.current, curve];
        }
        drawingDraftRef.current = null;
        drawings.setPreview(null);
        syncUserShapes();
        onDrawingToolChangeRef.current?.('none');
        return;
      }

      // Выбор пользовательской фигуры → trash рядом.
      if (point && userDrawingsRef.current) {
        const drawings = userDrawingsRef.current;
        const hitLevel = drawings.hitTestLevelId(point.y);
        const hitCurve = hitLevel ? null : drawings.hitTestCurveId(point.x, point.y);
        const hitRect =
          hitLevel || hitCurve ? null : drawings.hitTestRectId(point.x, point.y);
        const shapeId = hitLevel ?? hitCurve ?? hitRect;
        if (shapeId) {
          const isUser =
            userLevelsRef.current.some((item) => item.id === shapeId) ||
            userRectanglesRef.current.some((item) => item.id === shapeId) ||
            userCurvesRef.current.some((item) => item.id === shapeId);
          if (isUser) {
            drawings.setSelectedShapeId(shapeId);
            selectedShapeIdRef.current = shapeId;
            drawings.updateAllViews();
            const trashAnchor =
              drawings.getTrashAnchor(shapeId) ?? { x: point.x, y: point.y };
            setSelectedShapeTrash({
              id: shapeId,
              x: trashAnchor.x,
              y: trashAnchor.y,
            });
            setChartTooltip(null);
            return;
          }
        }
        if (selectedShapeIdRef.current) {
          drawings.setSelectedShapeId(null);
          selectedShapeIdRef.current = null;
          setSelectedShapeTrash(null);
        }
      }

      if (point) {
        const zonePrimitive = imbalanceZonesRef.current;
        const zoneIndex = zonePrimitive?.hitTestIndex(point.x, point.y) ?? -1;
        if (zoneIndex >= 0 && zonePrimitive) {
          const zoneHit = zonePrimitive.hitTest(point.x, point.y);
          if (zoneHit?.reason) {
            const anchor = zonePrimitive.getHitCoordinates(zoneIndex) ?? {
              x: point.x,
              y: point.y,
            };
            setPinnedSizeTooltip(null);
            setChartTooltip({
              content: { kind: 'zone', box: zoneHit },
              x: anchor.x,
              y: anchor.y,
              placement: zoneHit.kind === 'support' || zoneHit.outcome === 'long' ? 'below' : 'above',
            });
            return;
          }
        }
        const letterPrimitive = algoMarkersRef.current;
        const letterIndex = letterPrimitive?.hitTestIndex(point.x, point.y) ?? -1;
        if (letterIndex >= 0 && letterPrimitive) {
          const letterHit = letterPrimitive.hitTest(point.x, point.y);
          if (letterHit && (letterHit.hits.length > 0 || letterHit.source === 'strategy')) {
            const anchor = letterPrimitive.getHitCoordinates(letterIndex) ?? { x: point.x, y: point.y };
            // Крупные сделки — тот же ChartPinnedMarkTooltip, что в TradingView / cluster.
            if (letterHit.source === 'largeTrade' && (letterHit.letter === 'L' || letterHit.letter === 'S')) {
              setChartTooltip(null);
              setPinnedSizeTooltip({
                id: `size:${String(letterHit.time)}:${letterHit.letter}:${anchor.x}`,
                text: formatGroupedAlgoMarksTooltip([
                  {
                    time: Number(letterHit.time),
                    price: letterHit.price,
                    position: letterHit.position === 'atPrice' ? 'aboveBar' : letterHit.position,
                    letter: letterHit.letter,
                    shape: letterHit.shape === 'circle' || letterHit.shape === 'dot' ? letterHit.shape : 'circle',
                    fillColor: letterHit.fillColor,
                    textColor: letterHit.textColor,
                    source: 'largeTrade',
                    hits: letterHit.hits.map((hit) => ({
                      timeMs: hit.timeMs,
                      volume: hit.volume,
                      side: hit.side,
                      ...(hit.minPrice != null ? { minPrice: hit.minPrice } : {}),
                      ...(hit.maxPrice != null ? { maxPrice: hit.maxPrice } : {}),
                      ...(hit.printCount != null ? { printCount: hit.printCount } : {}),
                    })),
                  },
                ]),
                x: anchor.x,
                y: anchor.y,
              });
              return;
            }
            setPinnedSizeTooltip(null);
            const placement: 'below' | 'above' =
              letterHit.source === 'strategy'
                ? letterHit.position === 'belowBar'
                  ? 'below'
                  : 'above'
                : letterHit.letter === 'L'
                  ? 'below'
                  : 'above';
            setChartTooltip({
              content: { kind: 'letter', marker: letterHit },
              x: anchor.x,
              y: anchor.y,
              placement,
            });
            return;
          }
        }
        const iceV2Primitive = iceV2SegmentsRef.current;
        const iceV2Index = iceV2Primitive?.hitTestIndex(point.x, point.y) ?? -1;
        if (iceV2Index >= 0 && iceV2Primitive) {
          const iceHit = iceV2Primitive.hitTest(point.x, point.y);
          if (iceHit) {
            const anchor = iceV2Primitive.getHitCoordinates(iceV2Index) ?? {
              x: point.x,
              y: point.y,
            };
            setPinnedSizeTooltip(null);
            setChartTooltip({
              content: { kind: 'iceV2', segment: iceHit },
              x: anchor.x,
              y: anchor.y,
              placement: iceHit.side === 'bid' ? 'below' : 'above',
            });
            return;
          }
        }
        const densityPrimitive = densitySegmentsRef.current;
        const densityIndex = densityPrimitive?.hitTestIndex(point.x, point.y) ?? -1;
        if (densityIndex >= 0 && densityPrimitive) {
          const densityHit = densityPrimitive.hitTest(point.x, point.y);
          if (densityHit) {
            const anchor = densityPrimitive.getHitCoordinates(densityIndex) ?? {
              x: point.x,
              y: point.y,
            };
            setPinnedSizeTooltip(null);
            setChartTooltip({
              content: { kind: 'density', segment: densityHit },
              x: anchor.x,
              y: anchor.y,
              placement: densityHit.side === 'bid' ? 'below' : 'above',
            });
            return;
          }
        }
      }
      setPinnedSizeTooltip(null);
      setChartTooltip(null);
    };
    chart.subscribeClick(onClick);

    const onCrosshairMove = (param: MouseEventParams) => {
      const letterPrimitive = algoMarkersRef.current;
      const densityPrimitive = densitySegmentsRef.current;
      const iceV2Primitive = iceV2SegmentsRef.current;
      const drawings = userDrawingsRef.current;
      const point = param.point;
      const tool = drawingToolRef.current;
      const draft = drawingDraftRef.current;
      const seriesApi = seriesRef.current;

      if (point && seriesApi) {
        const raw = seriesApi.coordinateToPrice(point.y);
        if (raw != null && Number.isFinite(raw)) {
          const snapped = snapPriceToTick(Number(raw), priceTickRef.current);
          if (snapped > 0) lastCrosshairPriceRef.current = snapped;
        }
      }

      if (tool === 'level' && drawings && point) {
        const chartApi = chartRef.current;
        if (chartApi && seriesApi) {
          const anchor = resolveChartClickAnchor(
            chartApi,
            seriesApi,
            candlesRef.current,
            param,
          );
          if (anchor) {
            drawings.setPreview({ kind: 'level', price: anchor.price });
          }
        }
        letterPrimitive?.setHoveredIndex(-1);
        densityPrimitive?.setHoveredIndex(-1);
        iceV2Primitive?.setHoveredIndex(-1);
        drawings.setHovered(null, null, null, null);
        wrap.style.cursor = 'crosshair';
        return;
      }

      if (
        (tool === 'rectangle' || tool === 'curve') &&
        draft &&
        draft.kind === tool &&
        drawings &&
        point
      ) {
        const chartApi = chartRef.current;
        if (chartApi && seriesApi) {
          const anchor = resolveChartClickAnchor(chartApi, seriesApi, candlesRef.current, param);
          if (anchor) {
            drawings.setPreview({
              kind: tool,
              time: anchor.time,
              price: anchor.price,
              start: draft.start,
            });
          }
        }
        letterPrimitive?.setHoveredIndex(-1);
        densityPrimitive?.setHoveredIndex(-1);
        iceV2Primitive?.setHoveredIndex(-1);
        drawings.setHovered(null, null, null, null);
        wrap.style.cursor = 'crosshair';
        return;
      }

      if (!point) {
        letterPrimitive?.setHoveredIndex(-1);
        densityPrimitive?.setHoveredIndex(-1);
        iceV2Primitive?.setHoveredIndex(-1);
        drawings?.setHovered(null, null, null, null);
        wrap.style.cursor =
          tool === 'rectangle' || tool === 'curve' || tool === 'level'
            ? 'crosshair'
            : '';
        return;
      }

      if (tool === 'rectangle' || tool === 'curve' || tool === 'level') {
        letterPrimitive?.setHoveredIndex(-1);
        densityPrimitive?.setHoveredIndex(-1);
        iceV2Primitive?.setHoveredIndex(-1);
        drawings?.setHovered(null, null, null, null);
        wrap.style.cursor = 'crosshair';
        return;
      }

      const hitLevelHandle = drawings?.hitTestLevelHandle(point.x, point.y) ?? null;
      const hitRectHandle =
        hitLevelHandle != null
          ? null
          : drawings?.hitTestRectHandle(point.x, point.y) ?? null;
      const hitLine =
        hitLevelHandle != null || hitRectHandle != null
          ? null
          : drawings?.hitTestLineHandle(point.x, point.y) ?? null;
      const hitCurve = hitLine?.kind === 'curve' ? hitLine.id : null;
      const hitTrend = hitLine?.kind === 'trendline' ? hitLine.id : null;
      const hitRect = hitRectHandle?.id ?? null;
      const hitLevel = hitLevelHandle?.id ?? null;
      drawings?.setHovered(hitLevel, hitTrend, hitRect, hitCurve);
      if (hitLevelHandle || hitRectHandle || hitLine) {
        letterPrimitive?.setHoveredIndex(-1);
        densityPrimitive?.setHoveredIndex(-1);
        iceV2Primitive?.setHoveredIndex(-1);
        wrap.style.cursor = hitLevelHandle
          ? 'ns-resize'
          : hitRectHandle
            ? cursorForUserDrawingRectHandle(hitRectHandle.handle)
            : hitLine
              ? cursorForUserDrawingLineHandle(hitLine.handle)
              : 'pointer';
        return;
      }

      const letterIndex = letterPrimitive?.hitTestIndex(point.x, point.y) ?? -1;
      if (letterIndex >= 0) {
        letterPrimitive?.setHoveredIndex(letterIndex);
        densityPrimitive?.setHoveredIndex(-1);
        iceV2Primitive?.setHoveredIndex(-1);
        wrap.style.cursor = 'pointer';
        return;
      }
      letterPrimitive?.setHoveredIndex(-1);
      const iceV2Index = iceV2Primitive?.hitTestIndex(point.x, point.y) ?? -1;
      if (iceV2Index >= 0) {
        iceV2Primitive?.setHoveredIndex(iceV2Index);
        densityPrimitive?.setHoveredIndex(-1);
        wrap.style.cursor = 'pointer';
        return;
      }
      iceV2Primitive?.setHoveredIndex(-1);
      const densityIndex = densityPrimitive?.hitTestIndex(point.x, point.y) ?? -1;
      densityPrimitive?.setHoveredIndex(densityIndex);
      wrap.style.cursor = densityIndex >= 0 ? 'pointer' : '';
    };
    chart.subscribeCrosshairMove(onCrosshairMove);

    const refreshSelectedTrash = () => {
      const id = selectedShapeIdRef.current;
      const drawings = userDrawingsRef.current;
      if (!id || !drawings) return;
      drawings.updateAllViews();
      const anchor = drawings.getTrashAnchor(id);
      if (!anchor) {
        setSelectedShapeTrash(null);
        return;
      }
      setSelectedShapeTrash({ id, x: anchor.x, y: anchor.y });
    };

    const onVisibleRangeChange = () => {
      refreshSelectedTrash();
      refreshLimitBadgesRef.current();
      scheduleDensityZonePaint();
      if (rulerStateRef.current) paintRulerCanvas();
      if (!suppressFollowSyncRef.current) {
        followRealtimeRef.current = isReplayVisibleRangeFollowingRealtime(
          chart.timeScale().getVisibleLogicalRange(),
          candlesLenRef.current,
        );
      }
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onVisibleRangeChange);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && rulerStateRef.current) {
        clearRuler();
        event.preventDefault();
        return;
      }
      const drawings = userDrawingsRef.current;
      if (!drawings) return;
      const keyTarget = event.target as HTMLElement | null;
      const typingInField =
        keyTarget &&
        (keyTarget.tagName === 'INPUT' ||
          keyTarget.tagName === 'TEXTAREA' ||
          keyTarget.isContentEditable);

      if (
        !typingInField &&
        event.altKey &&
        (event.key === 'h' || event.key === 'H' || event.code === 'KeyH')
      ) {
        const price = lastCrosshairPriceRef.current;
        if (price != null && price > 0) {
          event.preventDefault();
          placeUserLevelAtPrice(price);
        }
        return;
      }

      if (event.key === 'Escape') {
        if (drawingDraftRef.current) {
          drawingDraftRef.current = null;
          drawings.setPreview(null);
          event.preventDefault();
          return;
        }
        if (selectedShapeIdRef.current) {
          drawings.setSelectedShapeId(null);
          selectedShapeIdRef.current = null;
          setSelectedShapeTrash(null);
          event.preventDefault();
        }
        return;
      }
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      if (typingInField) {
        return;
      }
      const id =
        selectedShapeIdRef.current ??
        drawings._hoveredLevelId ??
        drawings._hoveredCurveId ??
        drawings._hoveredRectId;
      if (!id) return;
      // Авто-наклонки не удаляем — только user shapes.
      const isUserLevel = userLevelsRef.current.some((item) => item.id === id);
      const isUserRect = userRectanglesRef.current.some((item) => item.id === id);
      const isUserCurve = userCurvesRef.current.some((item) => item.id === id);
      if (!isUserLevel && !isUserRect && !isUserCurve) return;
      if (isUserLevel) {
        userLevelsRef.current = userLevelsRef.current.filter((item) => item.id !== id);
      }
      if (isUserRect) {
        userRectanglesRef.current = userRectanglesRef.current.filter((item) => item.id !== id);
      }
      if (isUserCurve) {
        userCurvesRef.current = userCurvesRef.current.filter((item) => item.id !== id);
      }
      drawings.removeById(id);
      persistUserShapes();
      selectedShapeIdRef.current = null;
      setSelectedShapeTrash(null);
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            chart.applyOptions({
              width: Math.max(1, wrap.clientWidth),
              height: Math.max(1, wrap.clientHeight),
            });
            refreshLimitBadgesRef.current();
            scheduleDensityZonePaint();
            if (rulerStateRef.current) paintRulerCanvas();
          })
        : null;
    ro?.observe(wrap);

    // Восстановить лимитки после recreate графика (смена ТФ).
    if (virtualLimitOrdersRef.current.length > 0) {
      for (const order of virtualLimitOrdersRef.current) {
        if (!(order.price > 0) || !(order.qty > 0)) continue;
        virtualLimitLinesRef.current.push(series.createPriceLine(buildReplayLimitPriceLineOptions(order)));
      }
      refreshLimitBadgesRef.current();
    }

    return () => {
      persistUserShapes();
      wrap.removeEventListener('pointerdown', onChartPointerDown, true);
      wrap.removeEventListener('pointermove', onChartPointerMove, true);
      wrap.removeEventListener('pointerup', onChartPointerUp, true);
      wrap.removeEventListener('pointercancel', onChartPointerUp, true);
      wrap.removeEventListener('pointerleave', onChartPointerLeave);
      wrap.removeEventListener('contextmenu', onChartContextMenu, true);
      window.removeEventListener('keydown', onWindowKeyDownShift);
      window.removeEventListener('keyup', onWindowKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      clearRuler();
      if (phantomLimitLineRef.current && seriesRef.current) {
        try {
          seriesRef.current.removePriceLine(phantomLimitLineRef.current);
        } catch {
          /* ignore */
        }
      }
      phantomLimitLineRef.current = null;
      chart.unsubscribeClick(onClick);
      chart.unsubscribeCrosshairMove(onCrosshairMove);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onVisibleRangeChange);
      window.removeEventListener('keydown', onKeyDown);
      wrap.style.cursor = '';
      ro?.disconnect();
      if (playheadLineRef.current && seriesRef.current) {
        try {
          seriesRef.current.detachPrimitive(playheadLineRef.current);
        } catch {
          /* ignore */
        }
      }
      playheadLineRef.current = null;
      if (algoMarkersRef.current) {
        try {
          series.detachPrimitive(algoMarkersRef.current);
        } catch {
          /* ignore */
        }
      }
      algoMarkersRef.current = null;
      if (densitySegmentsRef.current) {
        try {
          series.detachPrimitive(densitySegmentsRef.current);
        } catch {
          /* ignore */
        }
      }
      densitySegmentsRef.current = null;
      if (densityZonePaintRafRef.current) {
        cancelAnimationFrame(densityZonePaintRafRef.current);
        densityZonePaintRafRef.current = 0;
      }
      densityZonePaintModelsRef.current = [];
      if (iceV2SegmentsRef.current) {
        try {
          series.detachPrimitive(iceV2SegmentsRef.current);
        } catch {
          /* ignore */
        }
      }
      iceV2SegmentsRef.current = null;
      if (imbalanceZonesRef.current) {
        try {
          series.detachPrimitive(imbalanceZonesRef.current);
        } catch {
          /* ignore */
        }
      }
      imbalanceZonesRef.current = null;
      if (volumeProfilePrimitiveRef.current) {
        try {
          series.detachPrimitive(volumeProfilePrimitiveRef.current);
        } catch {
          /* ignore */
        }
      }
      volumeProfilePrimitiveRef.current = null;
      if (userDrawingsRef.current) {
        try {
          series.detachPrimitive(userDrawingsRef.current);
        } catch {
          /* ignore */
        }
      }
      userDrawingsRef.current = null;
      for (const line of roundLevelLinesRef.current) {
        try {
          series.removePriceLine(line);
        } catch {
          /* ignore */
        }
      }
      roundLevelLinesRef.current = [];
      virtualLimitLinesRef.current = [];
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      volumeRef.current = null;
      oiFizLongRef.current = null;
      oiFizShortRef.current = null;
      oiFizLongClientsRef.current = null;
      oiFizShortClientsRef.current = null;
      oiYurLongRef.current = null;
      oiYurShortRef.current = null;
      oiYurLongClientsRef.current = null;
      oiYurShortClientsRef.current = null;
    };
  }, []);

  /**
   * Линии OI: физ/юр × long/short (AlgoGoPack) на отдельной шкале.
   */
  useEffect(() => {
    const chart = chartRef.current;
    const oiFizLong = oiFizLongRef.current;
    const oiFizShort = oiFizShortRef.current;
    const oiFizLongClients = oiFizLongClientsRef.current;
    const oiFizShortClients = oiFizShortClientsRef.current;
    const oiYurLong = oiYurLongRef.current;
    const oiYurShort = oiYurShortRef.current;
    const oiYurLongClients = oiYurLongClientsRef.current;
    const oiYurShortClients = oiYurShortClientsRef.current;
    const series = seriesRef.current;
    if (
      !chart ||
      !oiFizLong ||
      !oiFizShort ||
      !oiFizLongClients ||
      !oiFizShortClients ||
      !oiYurLong ||
      !oiYurShort ||
      !oiYurLongClients ||
      !oiYurShortClients ||
      !series
    ) {
      return;
    }

    const hasOi =
      openInterest != null &&
      (openInterest.fizLong.length > 0 ||
        openInterest.fizShort.length > 0 ||
        openInterest.fizLongClients.length > 0 ||
        openInterest.fizShortClients.length > 0 ||
        openInterest.yurLong.length > 0 ||
        openInterest.yurShort.length > 0 ||
        openInterest.yurLongClients.length > 0 ||
        openInterest.yurShortClients.length > 0 ||
        openInterest.fiz.length > 0 ||
        openInterest.yur.length > 0);

    const applyLine = (
      line: ISeriesApi<'Line'>,
      points: readonly { time: number; value: number }[],
    ) => {
      line.setData(
        points.map((point) => ({
          time: point.time as UTCTimestamp,
          value: point.value,
        })),
      );
      line.applyOptions({ visible: points.length > 0 });
    };

    if (!hasOi || !openInterest) {
      applyLine(oiFizLong, []);
      applyLine(oiFizShort, []);
      applyLine(oiFizLongClients, []);
      applyLine(oiFizShortClients, []);
      applyLine(oiYurLong, []);
      applyLine(oiYurShort, []);
      applyLine(oiYurLongClients, []);
      applyLine(oiYurShortClients, []);
      chart.priceScale('oi').applyOptions({ visible: false });
      chart.priceScale('left').applyOptions({ visible: false });
      series.priceScale().applyOptions({
        scaleMargins: { top: 0.08, bottom: 0.28 },
      });
      chart.priceScale('volume').applyOptions({
        scaleMargins: { top: 0.78, bottom: 0 },
      });
      return;
    }

    applyLine(oiFizLong, openInterest.fizLong.length ? openInterest.fizLong : openInterest.fiz);
    applyLine(oiFizShort, openInterest.fizShort);
    applyLine(oiFizLongClients, openInterest.fizLongClients);
    applyLine(oiFizShortClients, openInterest.fizShortClients);
    applyLine(oiYurLong, openInterest.yurLong.length ? openInterest.yurLong : openInterest.yur);
    applyLine(oiYurShort, openInterest.yurShort);
    applyLine(oiYurLongClients, openInterest.yurLongClients);
    applyLine(oiYurShortClients, openInterest.yurShortClients);
    const hasClients =
      openInterest.fizLongClients.length > 0 ||
      openInterest.fizShortClients.length > 0 ||
      openInterest.yurLongClients.length > 0 ||
      openInterest.yurShortClients.length > 0;
    chart.priceScale('oi').applyOptions({
      visible: true,
      scaleMargins: { top: 0.7, bottom: 0.14 },
    });
    chart.priceScale('left').applyOptions({
      visible: hasClients,
      scaleMargins: { top: 0.7, bottom: 0.14 },
    });
    series.priceScale().applyOptions({
      scaleMargins: { top: 0.05, bottom: 0.36 },
    });
    chart.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.88, bottom: 0 },
    });
  }, [openInterest]);

  const candlesSigRef = useRef('');
  const candlesLenRef = useRef(0);
  /** Автоскролл к playhead, пока пользователь не уехал влево по шкале. */
  const followRealtimeRef = useRef(true);
  /** Игнор range-change от собственного zoom/scroll. */
  const suppressFollowSyncRef = useRef(false);
  const playheadSecRef = useRef(0);

  const paintImbalanceZones = (candles: readonly ReplayTradeCandle[]) => {
    const primitive = imbalanceZonesRef.current;
    if (!primitive) return;
    const step = resolveVolumeProfileCandleStepSec(candles);
    primitive.setBoxes(
      imbalanceZonesDataRef.current,
      step > 0 ? step : 5,
      candles.map((c) => c.time),
    );
  };

  /**
   * Круглые уровни: nearest(close) ± count.
   */
  const applyRoundLevelLines = (candles: readonly ReplayTradeCandle[]) => {
    const series = seriesRef.current;
    if (!series) return;
    for (const line of roundLevelLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        /* ignore */
      }
    }
    roundLevelLinesRef.current = [];
    const setting = roundLevelsRef.current;
    if (!setting || !isRoundLevelsSettingActive(setting) || candles.length === 0) return;
    const anchor = candles[candles.length - 1]?.close;
    if (!(anchor > 0)) return;
    const overlays = buildRoundLevelOverlays({
      setting,
      anchorPrice: anchor,
      chartTicker: roundLevelsTickerRef.current || undefined,
    });
    const style =
      setting.lineStyle === 1
        ? LineStyle.Dotted
        : setting.lineStyle === 2
          ? LineStyle.Dashed
          : LineStyle.Solid;
    for (const overlay of overlays) {
      if (!(overlay.price > 0)) continue;
      roundLevelLinesRef.current.push(
        series.createPriceLine({
          price: overlay.price,
          color: setting.color,
          lineWidth: setting.lineWidth,
          lineStyle: style,
          axisLabelVisible: true,
          title: formatRoundLevelLabel(overlay.price, setting.step),
        }),
      );
    }
  };

  /**
   * Заказы с учётом preview-цены при drag grip.
   */
  const resolveLimitOrdersForPaint = (): readonly ReplayVirtualLimitChartOrder[] => {
    const orders = virtualLimitOrdersRef.current;
    const drag = limitDragRef.current;
    const previewPrice = limitDragPriceRef.current;
    if (!drag || previewPrice == null || !(previewPrice > 0)) return orders;
    return orders.map((order) =>
      order.id === drag.id ? { ...order, price: previewPrice } : order,
    );
  };

  /**
   * Пересчёт Y бейджей лимиток (центр графика).
   */
  const refreshLimitBadges = () => {
    const series = seriesRef.current;
    const orders = resolveLimitOrdersForPaint();
    if (!series || orders.length === 0) {
      setLimitBadges([]);
      return;
    }
    const next: Array<ReplayVirtualLimitChartOrder & { y: number }> = [];
    for (const order of orders) {
      if (!(order.price > 0) || !(order.qty > 0)) continue;
      const y = series.priceToCoordinate(order.price);
      if (y == null) continue;
      next.push({ ...order, y });
    }
    setLimitBadges(next);
  };
  const refreshLimitBadgesRef = useRef(refreshLimitBadges);
  refreshLimitBadgesRef.current = refreshLimitBadges;

  /** Перерисовать горизонтали лимиток (без смены committed ref). */
  const paintVirtualLimitLines = (orders: readonly ReplayVirtualLimitChartOrder[]) => {
    const series = seriesRef.current;
    if (!series) {
      setLimitBadges([]);
      return;
    }
    for (const line of virtualLimitLinesRef.current) {
      series.removePriceLine(line);
    }
    virtualLimitLinesRef.current = [];
    if (orders.length === 0) {
      setLimitBadges([]);
      return;
    }
    for (const order of orders) {
      if (!(order.price > 0) || !(order.qty > 0)) continue;
      virtualLimitLinesRef.current.push(series.createPriceLine(buildReplayLimitPriceLineOptions(order)));
    }
    refreshLimitBadges();
  };

  /** Горизонтали рабочих лимиток (buy/sell) — линия без подписи на оси. */
  const applyVirtualLimitLines = (orders: readonly ReplayVirtualLimitChartOrder[]) => {
    virtualLimitOrdersRef.current = orders;
    if (limitDragRef.current) return;
    paintVirtualLimitLines(orders);
  };

  /**
   * Drag лимитки за grip: двигает цену по Y, commit на pointerup.
   */
  const onLimitGripPointerDown = (
    e: React.PointerEvent,
    badge: ReplayVirtualLimitChartOrder & { y: number },
  ) => {
    if (!onMoveLimitOrderRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    limitDragRef.current = {
      id: badge.id,
      side: badge.side,
      qty: badge.qty,
      pointerId: e.pointerId,
    };
    limitDragPriceRef.current = badge.price;
    limitDragMovedRef.current = false;

    const onMove = (ev: PointerEvent) => {
      const drag = limitDragRef.current;
      if (!drag || ev.pointerId !== drag.pointerId) return;
      const series = seriesRef.current;
      const wrap = wrapRef.current;
      if (!series || !wrap) return;
      const rect = wrap.getBoundingClientRect();
      const y = ev.clientY - rect.top;
      const raw = series.coordinateToPrice(y);
      if (raw == null || !Number.isFinite(Number(raw))) return;
      const price = snapPriceToTick(Number(raw), priceTickRef.current);
      if (!(price > 0)) return;
      if (limitDragPriceRef.current != null && Math.abs(limitDragPriceRef.current - price) < 1e-12) {
        return;
      }
      limitDragMovedRef.current = true;
      limitDragPriceRef.current = price;
      paintVirtualLimitLines(resolveLimitOrdersForPaint());
    };

    const onUp = (ev: PointerEvent) => {
      const drag = limitDragRef.current;
      if (!drag || ev.pointerId !== drag.pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const price = limitDragPriceRef.current;
      const moved = limitDragMovedRef.current;
      limitDragRef.current = null;
      limitDragPriceRef.current = null;
      limitDragMovedRef.current = false;
      if (moved && price != null && price > 0) {
        onMoveLimitOrderRef.current?.(
          { id: drag.id, price, qty: drag.qty, side: drag.side },
          price,
        );
      } else {
        paintVirtualLimitLines(virtualLimitOrdersRef.current);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const applyCandlesData = (
    nextCandles: readonly ReplayTradeCandle[],
    opts?: { playing?: boolean; playheadMs?: number },
  ) => {
    const series = seriesRef.current;
    const volume = volumeRef.current;
    const chart = chartRef.current;
    if (!series || !volume || !chart) return;

    candlesRef.current = nextCandles;
    const colors = resolveTwChartThemeColors();
    const volumeUp = withAlpha(colors.success, 0.35);
    const volumeDown = withAlpha(colors.destructive, 0.35);
    const lastCandle = nextCandles.length > 0 ? nextCandles[nextCandles.length - 1] : null;
    /** Дешёвая подпись: длина + последняя свеча (без map+join всего дня). */
    const sig =
      lastCandle == null
        ? '0'
        : `${nextCandles.length}:${lastCandle.time}:${lastCandle.open}:${lastCandle.high}:${lastCandle.low}:${lastCandle.close}:${lastCandle.volume}`;
    if (sig === candlesSigRef.current) return;

    const prevLen = candlesLenRef.current;
    const wasEmpty = prevLen === 0;
    const shrunk = nextCandles.length < prevLen;
    const grew = nextCandles.length > prevLen;
    const playing = opts?.playing === true;
    const lenDelta = nextCandles.length - prevLen;
    // Seek вперёд / play: одна новая или та же свеча — series.update, без setData всего дня.
    const canIncremental =
      !wasEmpty &&
      !shrunk &&
      lenDelta <= 1 &&
      lastCandle != null &&
      nextCandles.length > 0;
    void playing;

    if (canIncremental && lastCandle) {
      candlesSigRef.current = sig;
      candlesLenRef.current = nextCandles.length;
      const bar = {
        time: lastCandle.time as UTCTimestamp,
        open: lastCandle.open,
        high: lastCandle.high,
        low: lastCandle.low,
        close: lastCandle.close,
      };
      series.update(bar);
      volume.update({
        time: lastCandle.time as UTCTimestamp,
        value: lastCandle.volume,
        color: lastCandle.close >= lastCandle.open ? volumeUp : volumeDown,
      });
      applyChartMarkers(nextCandles);
      // Не зумить при play: окно шкалы пользователя не сбрасывать (как resolveReplayChartTimeScaleAction → none).
      void grew;
      return;
    }

    const priceFormat = resolveReplayChartPriceFormat(nextCandles, priceTickRef.current);
    series.applyOptions({
      priceFormat: {
        type: 'price',
        precision: priceFormat.precision,
        minMove: priceFormat.minMove,
      },
    });
    userDrawingsRef.current?.setPriceLabelFormatter((price) =>
      price.toFixed(priceFormat.precision),
    );

    candlesSigRef.current = sig;
    candlesLenRef.current = nextCandles.length;

    if (nextCandles.length === 0) {
      series.setData([]);
      volume.setData([]);
      applyChartMarkers([]);
      paintImbalanceZones([]);
      return;
    }

    series.setData(
      nextCandles.map((candle) => ({
        time: candle.time as UTCTimestamp,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
      })),
    );
    volume.setData(
      nextCandles.map((candle) => ({
        time: candle.time as UTCTimestamp,
        value: candle.volume,
        color: candle.close >= candle.open ? volumeUp : volumeDown,
      })),
    );
    applyChartMarkers(nextCandles);
    paintImbalanceZones(nextCandles);
    if (
      volumeProfileToolActiveRef.current &&
      !vpUserClearedRef.current &&
      vpRegionRef.current == null &&
      nextCandles.length > 0
    ) {
      const prices: number[] = [];
      for (const candle of nextCandles) {
        prices.push(candle.high, candle.low);
      }
      for (const trade of volumeProfileTradesRef.current) {
        if (trade.price > 0) prices.push(trade.price);
      }
      const tick = inferScalpingOrderbookFillTick(prices);
      vpTickRef.current = tick > 0 ? tick : 1;
      const region = createVolumeProfileRegionFromLastCandles(nextCandles, {
        barCount: 4,
        tick: vpTickRef.current,
        pricePadTicks: 2,
      });
      if (region) setVpRegion(region);
    }
    const timeScaleAction = resolveReplayChartTimeScaleAction({
      wasEmpty,
      shrunk,
      grew,
      followRealtime: followRealtimeRef.current,
    });
    if (timeScaleAction !== 'zoom') return;
    suppressFollowSyncRef.current = true;
    followRealtimeRef.current = true;
    zoomReplayChartToRecentBars(chart, nextCandles.length);
    requestAnimationFrame(() => {
      suppressFollowSyncRef.current = false;
    });
  };

  const applyPlayheadLine = (nextPlayheadMs: number) => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    const nextCandles = candlesRef.current;
    if (!series || !chart || !nextCandles.length) return;
    const playheadSec =
      Number.isFinite(nextPlayheadMs) && nextPlayheadMs > 0 ? Math.floor(nextPlayheadMs / 1000) : 0;
    if (!(playheadSec > 0)) return;
    if (playheadSecRef.current === playheadSec) return;
    playheadSecRef.current = playheadSec;

    const colors = resolveTwChartThemeColors();
    const timeSec = playheadSec as UTCTimestamp;
    const prev = playheadLineRef.current;
    if (prev) {
      try {
        series.detachPrimitive(prev);
      } catch {
        /* ignore */
      }
      playheadLineRef.current = null;
    }

    const line = new VertLine(chart, series, timeSec, {
      color: withAlpha(colors.primary, 0.85),
      width: 2,
      showLabel: true,
      labelText: 'play',
      labelBackgroundColor: colors.primary,
      labelTextColor: colors.background,
    });
    series.attachPrimitive(line);
    playheadLineRef.current = line;
  };

  useImperativeHandle(ref, () => ({
    setPlayback({ playheadMs: nextPlayheadMs, candles: nextCandles, playing }) {
      applyCandlesData(nextCandles, {
        playing: playing === true,
        playheadMs: nextPlayheadMs,
      });
      applyPlayheadLine(nextPlayheadMs);
      applyRoundLevelLines(nextCandles);
      refreshLimitBadges();
      scheduleDensityZonePaint();
    },
    setVolumeProfileTrades(trades) {
      volumeProfileTradesRef.current = trades;
      const region = vpRegionRef.current;
      if (region && volumeProfileToolActiveRef.current) {
        paintVolumeProfile(region);
      }
    },
    setStrategyMarkers(markers) {
      strategyMarkersRef.current = markers;
      const liveCandles = candlesRef.current;
      if (liveCandles.length) {
        applyChartMarkers(liveCandles);
      }
    },
    setStrategySqueezes(squeezes) {
      strategySqueezesRef.current = squeezes;
      const liveCandles = candlesRef.current;
      if (liveCandles.length) {
        applyChartMarkers(liveCandles);
      }
    },
    setImbalanceZones(zones) {
      imbalanceZonesDataRef.current = zones;
      paintImbalanceZones(candlesRef.current);
    },
    setVirtualLimitOrders(orders) {
      applyVirtualLimitLines(orders);
    },
    setIceV2Segments(segments) {
      iceV2SegmentsRef.current?.setSegments(segments);
    },
    setDensityZonePaintModels(models) {
      densityZonePaintModelsRef.current = models;
      scheduleDensityZonePaint();
    },
    setDetectionLayers(next) {
      if (next.algos !== undefined) algosRef.current = next.algos;
      if (next.largeTrades !== undefined) largeTradesRef.current = next.largeTrades;
      if (next.densities !== undefined) densitiesRef.current = next.densities;
      if (next.largeTradeBaseline != null && next.largeTradeBaseline > 0) {
        largeTradeBaselineRef.current = next.largeTradeBaseline;
      }
      const liveCandles = candlesRef.current;
      if (liveCandles.length) {
        applyChartMarkers(liveCandles);
      }
    },
    setAutoTrendlines(lines) {
      const present = new Set(lines.map((line) => line.id));
      for (const id of [...trendEditsRef.current.keys()]) {
        if (!present.has(id)) trendEditsRef.current.delete(id);
      }
      const merged = lines.map((line) => trendEditsRef.current.get(line.id) ?? line);
      autoTrendlinesRef.current = merged;
      userDrawingsRef.current?.setTrendlines([...merged]);
    },
    clearUserShapes() {
      userRectanglesRef.current = [];
      userCurvesRef.current = [];
      userLevelsRef.current = [];
      drawingDraftRef.current = null;
      selectedShapeIdRef.current = null;
      setSelectedShapeTrash(null);
      const drawings = userDrawingsRef.current;
      drawings?.clearShapes();
      drawings?.setPreview(null);
      saveReplayUserDrawings(drawingsSymbolRef.current, {
        rectangles: [],
        curves: [],
        levels: [],
      });
    },
  }));

  const deleteSelectedShape = useCallback(() => {
    const id = selectedShapeIdRef.current;
    const drawings = userDrawingsRef.current;
    if (!id || !drawings) return;
    userRectanglesRef.current = userRectanglesRef.current.filter((item) => item.id !== id);
    userCurvesRef.current = userCurvesRef.current.filter((item) => item.id !== id);
    userLevelsRef.current = userLevelsRef.current.filter((item) => item.id !== id);
    drawings.removeById(id);
    selectedShapeIdRef.current = null;
    setSelectedShapeTrash(null);
    saveReplayUserDrawings(drawingsSymbolRef.current, {
      rectangles: userRectanglesRef.current,
      curves: userCurvesRef.current,
      levels: userLevelsRef.current,
    });
  }, []);

  const prevDrawingsSymbolRef = useRef(drawingsSymbol);
  // Смена тикера — сохранить текущие (time/price) и подгрузить набор нового символа.
  useEffect(() => {
    const prev = prevDrawingsSymbolRef.current;
    if (prev === drawingsSymbol) return;
    saveReplayUserDrawings(prev, {
      rectangles: userRectanglesRef.current,
      curves: userCurvesRef.current,
      levels: userLevelsRef.current,
    });
    prevDrawingsSymbolRef.current = drawingsSymbol;
    const loaded = loadReplayUserDrawings(drawingsSymbol);
    userRectanglesRef.current = loaded.rectangles;
    userCurvesRef.current = loaded.curves;
    userLevelsRef.current = loaded.levels;
    drawingDraftRef.current = null;
    selectedShapeIdRef.current = null;
    setSelectedShapeTrash(null);
    const drawings = userDrawingsRef.current;
    if (!drawings) return;
    drawings.setRectangles(loaded.rectangles);
    drawings.setCurves(loaded.curves);
    drawings.setLevels(loaded.levels);
    drawings.setPreview(null);
    drawings.setSelectedShapeId(null);
  }, [drawingsSymbol]);

  useEffect(() => {
    // Пустой prop — данные идут через setPlayback; не сбрасывать LWC.
    if (candles.length === 0) return;
    applyCandlesData(candles);
    applyRoundLevelLines(candles);
  }, [candles]);

  // Перерисовать круглые уровни при смене настроек модалки.
  useEffect(() => {
    applyRoundLevelLines(candlesRef.current);
  }, [roundLevels, roundLevelsTicker]);

  // Маркеры L/S и плотности: controlled props с данными.
  // Пустые props (реплей) — только setDetectionLayers; иначе каждый рендер `[]` сбрасывал кружки на паузе.
  useEffect(() => {
    if (algos.length === 0 && largeTrades.length === 0 && densities.length === 0) {
      return;
    }
    if (algos.length > 0) algosRef.current = algos;
    if (largeTrades.length > 0) largeTradesRef.current = largeTrades;
    if (densities.length > 0) densitiesRef.current = densities;
    const liveCandles = candlesRef.current;
    if (!liveCandles.length) return;
    applyChartMarkers(liveCandles);
  }, [algos, largeTrades, densities]);

  /** Закрытие pinned/chart тултипа только кликом вне (как TWChart). */
  useEffect(() => {
    if (!pinnedSizeTooltip && !chartTooltip) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const sizeEl = pinnedSizeTooltipElRef.current;
      if (sizeEl && sizeEl.contains(target)) return;
      const tipEl = chartTooltipRef.current;
      if (tipEl && tipEl.contains(target)) return;
      setPinnedSizeTooltip(null);
      setChartTooltip(null);
    };
    const timerId = window.setTimeout(() => {
      document.addEventListener('pointerdown', onPointerDown, true);
    }, 0);
    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [pinnedSizeTooltip, chartTooltip]);

  useEffect(() => {
    applyPlayheadLine(playheadMs);
  }, [playheadMs]);

  // Сброс при выключении; при включении — область на последних 4 свечах.
  useEffect(() => {
    if (!volumeProfileToolActive) {
      vpUserClearedRef.current = false;
      vpDraggingRef.current = false;
      vpRegionRef.current = null;
      setVpRegion(null);
      setVpOverlay(null);
      volumeProfilePrimitiveRef.current?.setProfile(null, []);
    }
  }, [volumeProfileToolActive]);

  // Авто-наклонки теханализа (пользовательские фигуры не сбрасываем; правки по id сохраняем).
  useEffect(() => {
    const present = new Set(autoTrendlines.map((line) => line.id));
    for (const id of [...trendEditsRef.current.keys()]) {
      if (!present.has(id)) trendEditsRef.current.delete(id);
    }
    const merged = autoTrendlines.map((line) => trendEditsRef.current.get(line.id) ?? line);
    autoTrendlinesRef.current = merged;
    userDrawingsRef.current?.setTrendlines([...merged]);
  }, [autoTrendlines]);

  // Смена инструмента разметки — сброс незавершённого превью и выделения.
  useEffect(() => {
    drawingDraftRef.current = null;
    userDrawingsRef.current?.setPreview(null);
    selectedShapeIdRef.current = null;
    setSelectedShapeTrash(null);
    userDrawingsRef.current?.setSelectedShapeId(null);
    const wrap = wrapRef.current;
    if (wrap) {
      wrap.style.cursor =
        drawingTool === 'rectangle' ||
        drawingTool === 'curve' ||
        drawingTool === 'level'
          ? 'crosshair'
          : '';
    }
  }, [drawingTool]);

  useEffect(() => {
    if (!volumeProfileToolActive || vpUserClearedRef.current) return;
    if (vpRegion != null || vpRegionRef.current != null) return;
    const liveCandles = candlesRef.current;
    if (liveCandles.length === 0) return;
    const prices: number[] = [];
    for (const candle of liveCandles) {
      prices.push(candle.high, candle.low);
    }
    for (const trade of volumeProfileTradesRef.current) {
      if (trade.price > 0) prices.push(trade.price);
    }
    const tick = inferScalpingOrderbookFillTick(prices);
    vpTickRef.current = tick > 0 ? tick : 1;
    const region = createVolumeProfileRegionFromLastCandles(liveCandles, {
      barCount: 4,
      tick: vpTickRef.current,
      pricePadTicks: 2,
    });
    if (region) setVpRegion(region);
  }, [volumeProfileToolActive, vpRegion]);

  // Тик цены при смене региона / включении инструмента.
  useEffect(() => {
    if (!volumeProfileToolActive) return;
    const prices: number[] = [];
    for (const trade of volumeProfileTradesRef.current) {
      if (trade.price > 0) prices.push(trade.price);
    }
    for (const candle of candlesRef.current) {
      prices.push(candle.high, candle.low);
    }
    const tick = inferScalpingOrderbookFillTick(prices);
    vpTickRef.current = tick > 0 ? tick : 1;
  }, [volumeProfileToolActive, vpRegion]);

  // Пересчёт бинов + оверлей при смене региона (сделки — через setVolumeProfileTrades).
  useEffect(() => {
    if (vpDraggingRef.current) return;
    const chart = chartRef.current;
    const series = seriesRef.current;
    const primitive = volumeProfilePrimitiveRef.current;
    if (!chart || !series || !primitive) return;

    if (!vpRegion || !volumeProfileToolActive) {
      vpRegionRef.current = null;
      primitive.setProfile(null, []);
      setVpOverlay(null);
      return;
    }

    vpRegionRef.current = vpRegion;
    const applyOverlay = () => {
      if (vpDraggingRef.current) return;
      const next = volumeProfileRegionToOverlay(chart, series, vpRegion, candlesRef.current);
      setVpOverlay(next);
      if (next) {
        paintVolumeProfile(vpRegion, next);
      } else {
        const bins = buildVolumeProfileBins(volumeProfileTradesRef.current, vpRegion, vpTickRef.current);
        primitive.setProfile(vpRegion, bins, vpTickRef.current);
      }
    };
    applyOverlay();
    const raf = window.requestAnimationFrame(applyOverlay);

    const syncOverlay = () => {
      if (vpDraggingRef.current) return;
      const region = vpRegionRef.current;
      if (!region) return;
      const next = volumeProfileRegionToOverlay(chart, series, region, candlesRef.current);
      setVpOverlay(next);
      if (next) {
        paintVolumeProfile(region, next);
      } else {
        const binsNow = buildVolumeProfileBins(volumeProfileTradesRef.current, region, vpTickRef.current);
        primitive.setProfile(region, binsNow, vpTickRef.current);
      }
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(syncOverlay);
    return () => {
      window.cancelAnimationFrame(raf);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(syncOverlay);
    };
  }, [vpRegion, volumeProfileToolActive]);

  const onVpPointerDown = (mode: VolumeProfileDragMode, event: React.PointerEvent) => {
    if (!vpOverlay) return;
    event.preventDefault();
    event.stopPropagation();
    const origin = { ...vpOverlay };
    const startX = event.clientX;
    const startY = event.clientY;
    vpDraggingRef.current = true;
    vpDragRef.current = { mode, startX, startY, origin };

    const onMove = (ev: PointerEvent) => {
      const drag = vpDragRef.current;
      const chart = chartRef.current;
      const series = seriesRef.current;
      if (!drag || !chart || !series) return;
      const dx = ev.clientX - drag.startX;
      const dy = ev.clientY - drag.startY;
      let { left, top, width, height } = drag.origin;
      const dragMode = drag.mode;
      if (dragMode === 'move') {
        left += dx;
        top += dy;
      } else {
        if (dragMode.includes('e')) width = Math.max(24, drag.origin.width + dx);
        if (dragMode.includes('w')) {
          const nextW = Math.max(24, drag.origin.width - dx);
          left = drag.origin.left + (drag.origin.width - nextW);
          width = nextW;
        }
        if (dragMode.includes('s')) height = Math.max(24, drag.origin.height + dy);
        if (dragMode.includes('n')) {
          const nextH = Math.max(24, drag.origin.height - dy);
          top = drag.origin.top + (drag.origin.height - nextH);
          height = nextH;
        }
      }
      const nextRect = { left, top, width, height };
      const region = volumeProfileOverlayToRegion(chart, series, nextRect, candlesRef.current);
      // Синхронно: DOM-оверлей + гистограмма из локального буфера, без setState.
      // Даже если region=null — двигаем рамку (правее последней свечи и т.п.).
      if (region) {
        paintVolumeProfile(region, nextRect);
      } else if (vpOverlayElRef.current) {
        const el = vpOverlayElRef.current;
        el.style.left = `${nextRect.left}px`;
        el.style.top = `${nextRect.top}px`;
        el.style.width = `${nextRect.width}px`;
        el.style.height = `${nextRect.height}px`;
      }
    };

    const onUp = () => {
      vpDraggingRef.current = false;
      vpDragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const region = vpRegionRef.current;
      const chart = chartRef.current;
      const series = seriesRef.current;
      if (region && chart && series) {
        setVpRegion(region);
        setVpOverlay(volumeProfileRegionToOverlay(chart, series, region, candlesRef.current));
      } else {
        setVpRegion(null);
        setVpOverlay(null);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div
      className={cn('relative min-h-0 min-w-0 overflow-hidden rounded-[2px] bg-card', className)}
      title="Shift+ЛКМ — линейка; повторный клик или Esc — снять"
    >
      <div ref={wrapRef} className="absolute inset-0" />
      <canvas
        ref={densityZoneCanvasRef}
        className="pointer-events-none absolute inset-0 z-[4]"
        aria-hidden
      />
      <canvas
        ref={rulerCanvasRef}
        className="pointer-events-none absolute inset-0 z-[5]"
        aria-hidden
      />
      {candles.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center text-xs text-muted-foreground">
          {emptyMessage ?? 'Нет сделок для графика в выбранном периоде'}
        </div>
      ) : null}
      {altPhantom ? (
        <div
          className="pointer-events-none absolute z-[19] flex -translate-x-1/2 -translate-y-1/2 items-center rounded-sm border border-primary/40 bg-background/90 px-1.5 py-0.5 text-[10px] font-medium text-primary tabular-nums shadow-md"
          style={{ left: '50%', top: altPhantom.y }}
        >
          {altPhantom.price}
        </div>
      ) : null}
      {limitBadges.map((badge) => {
        const isBuy = badge.side === 'buy';
        return (
          <div
            key={badge.id}
            className={cn(
              'pointer-events-auto absolute z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-white shadow-md tabular-nums',
              isBuy ? 'bg-success' : 'bg-destructive',
            )}
            style={{ left: '50%', top: badge.y }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {onMoveLimitOrder ? (
              <button
                type="button"
                className="flex h-4 w-3.5 shrink-0 cursor-grab items-center justify-center text-white/80 active:cursor-grabbing hover:text-white"
                title="Перетащить лимитку"
                aria-label="Перетащить лимитку"
                onPointerDown={(e) => onLimitGripPointerDown(e, badge)}
              >
                <GripVertical className="size-3.5" aria-hidden />
              </button>
            ) : null}
            <span>
              {badge.qty} {isBuy ? 'Покупка' : 'Продажа'} Лимит
            </span>
            {onCancelLimitOrder ? (
              <button
                type="button"
                className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-sm text-white/80 hover:bg-black/20 hover:text-white"
                title="Снять лимитку"
                onClick={(e) => {
                  e.stopPropagation();
                  onCancelLimitOrderRef.current?.(badge);
                }}
              >
                <X className="h-3 w-3" />
              </button>
            ) : null}
          </div>
        );
      })}
      {selectedShapeTrash ? (
        <button
          type="button"
          className="absolute z-20 flex h-7 w-7 -translate-y-full items-center justify-center rounded-full border bg-background text-destructive shadow-md hover:bg-destructive hover:text-destructive-foreground"
          style={{
            left: Math.max(4, selectedShapeTrash.x - 14),
            top: Math.max(4, selectedShapeTrash.y - 6),
          }}
          title="Удалить фигуру"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            deleteSelectedShape();
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      ) : null}
      {volumeProfileToolActive && vpOverlay ? (
        <div
          ref={vpOverlayElRef}
          className="absolute z-[15] cursor-move border-2 border-violet-500 bg-violet-500/10"
          style={{
            left: vpOverlay.left,
            top: vpOverlay.top,
            width: vpOverlay.width,
            height: vpOverlay.height,
          }}
          onPointerDown={(e) => onVpPointerDown('move', e)}
        >
          <button
            type="button"
            className="absolute -right-1 -top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full border bg-background text-[10px] text-muted-foreground shadow hover:text-foreground"
            title="Убрать профиль"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              vpUserClearedRef.current = true;
              vpRegionRef.current = null;
              setVpRegion(null);
              setVpOverlay(null);
              volumeProfilePrimitiveRef.current?.setProfile(null, []);
            }}
          >
            ✕
          </button>
          {(
            [
              { mode: 'nw' as const, style: { left: -6, top: -6 }, cursor: 'nwse-resize', size: 'corner' },
              { mode: 'n' as const, style: { left: 8, right: 8, top: -6, height: 12, width: 'auto' }, cursor: 'ns-resize', size: 'edge' },
              { mode: 'ne' as const, style: { right: -6, top: -6 }, cursor: 'nesw-resize', size: 'corner' },
              { mode: 'e' as const, style: { right: -6, top: 8, bottom: 8, width: 12, height: 'auto' }, cursor: 'ew-resize', size: 'edge' },
              { mode: 'se' as const, style: { right: -6, bottom: -6 }, cursor: 'nwse-resize', size: 'corner' },
              { mode: 's' as const, style: { left: 8, right: 8, bottom: -6, height: 12, width: 'auto' }, cursor: 'ns-resize', size: 'edge' },
              { mode: 'sw' as const, style: { left: -6, bottom: -6 }, cursor: 'nesw-resize', size: 'corner' },
              { mode: 'w' as const, style: { left: -6, top: 8, bottom: 8, width: 12, height: 'auto' }, cursor: 'ew-resize', size: 'edge' },
            ]
          ).map((handle) => (
            <div
              key={handle.mode}
              className={cn(
                'absolute z-[1]',
                handle.size === 'corner'
                  ? 'h-3 w-3 rounded-sm border border-violet-500 bg-background'
                  : 'border-0 bg-transparent',
              )}
              style={{ ...handle.style, cursor: handle.cursor }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onVpPointerDown(handle.mode, e);
              }}
            />
          ))}
        </div>
      ) : null}
      {pinnedSizeTooltip && overlaySize.width > 0 && overlaySize.height > 0 ? (
        <div data-slot="replay-chart-size-tooltip" className="pointer-events-none absolute inset-0 z-20">
          <ChartPinnedMarkTooltip
            state={pinnedSizeTooltip}
            rootWidth={overlaySize.width}
            rootHeight={overlaySize.height}
            elRef={pinnedSizeTooltipElRef}
          />
        </div>
      ) : null}
      {chartTooltip ? (
        <div
          ref={chartTooltipRef}
          className="absolute z-20 max-h-56 min-w-[160px] max-w-[240px] overflow-auto rounded border bg-popover p-2 text-[11px] shadow-md"
          style={{
            left: chartTooltipLayout?.left ?? chartTooltip.x,
            top: chartTooltipLayout?.top ?? chartTooltip.y,
            transform: chartTooltipLayout?.transform ?? 'none',
            visibility: chartTooltipLayout ? 'visible' : 'hidden',
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {chartTooltip.content.kind === 'letter' ? (
            <>
              <div className="mb-1.5 flex items-center justify-between gap-2 border-b pb-1">
                <span
                  className={cn(
                    'font-semibold',
                    chartTooltip.content.marker.source === 'strategy'
                      ? chartTooltip.content.marker.strategyKind === 'exit'
                        ? 'text-primary'
                        : chartTooltip.content.marker.hits[0]?.side === 'buy'
                          ? 'text-success'
                          : 'text-destructive'
                      : chartTooltip.content.marker.letter === 'L'
                        ? 'text-success'
                        : 'text-destructive',
                  )}
                >
                  {chartTooltip.content.marker.source === 'strategy'
                    ? `Стратегия · ${
                        chartTooltip.content.marker.strategyKind === 'exit' ? 'Выход' : 'Вход'
                      } ${
                        chartTooltip.content.marker.hits[0]?.side === 'buy' ? 'Long' : 'Short'
                      }`
                    : chartTooltip.content.marker.source === 'squeeze'
                      ? 'SQUEEZE · '
                      : chartTooltip.content.marker.source === 'largeTrade'
                        ? 'Крупная · '
                        : 'TWAP · '}
                  {chartTooltip.content.marker.source !== 'strategy'
                    ? `${chartTooltip.content.marker.letter === 'L' ? 'Покупка' : 'Продажа'} ×${chartTooltip.content.marker.hits.length}`
                    : ''}
                </span>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setChartTooltip(null)}
                >
                  ✕
                </button>
              </div>
              <ul className="flex flex-col gap-0.5 font-mono tabular-nums">
                {(() => {
                  const marker = chartTooltip.content.marker;
                  if (marker.source === 'strategy') {
                    return marker.hits.map((hit) => {
                      const priceLabel = formatMarkerPriceRange(hit.minPrice, hit.maxPrice);
                      const pnl = hit.pnl;
                      const pnlLabel =
                        pnl != null && Number.isFinite(pnl)
                          ? `${pnl > 0 ? '+' : ''}${pnl.toFixed(1)}`
                          : null;
                      return (
                        <li key={`${hit.timeMs}-${hit.minPrice}`} className="flex flex-col gap-1">
                          <div className="flex justify-between gap-3">
                            <span className="text-muted-foreground">{formatMarkerClock(hit.timeMs)}</span>
                            <span className={hit.side === 'buy' ? 'text-success' : 'text-destructive'}>
                              {priceLabel ?? '—'}
                              {pnlLabel != null ? (
                                <span
                                  className={
                                    pnl! >= 0 ? ' text-success' : ' text-destructive'
                                  }
                                >
                                  {' · '}
                                  {pnlLabel}
                                </span>
                              ) : null}
                            </span>
                          </div>
                          {hit.label ? (
                            <div className="max-w-[280px] whitespace-pre-line text-[11px] leading-snug text-muted-foreground">
                              {hit.label}
                            </div>
                          ) : null}
                        </li>
                      );
                    });
                  }
                  const showPrice =
                    marker.source === 'largeTrade' || marker.source === 'squeeze';
                  return marker.hits.map((hit) => {
                    const priceLabel = showPrice
                      ? formatMarkerPriceRange(hit.minPrice, hit.maxPrice)
                      : null;
                    return (
                      <li
                        key={`${hit.timeMs}-${hit.volume}`}
                        className="flex flex-col gap-0.5"
                      >
                        <div className="flex justify-between gap-3">
                          <span className="text-muted-foreground">{formatMarkerClock(hit.timeMs)}</span>
                          <span className={hit.side === 'buy' ? 'text-success' : 'text-destructive'}>
                            {hit.side === 'buy' ? 'Покупка' : 'Продажа'} {hit.volume}
                            {priceLabel ? ` · ${priceLabel}` : ''}
                          </span>
                        </div>
                        {hit.label ? (
                          <div className="text-[11px] text-muted-foreground">{hit.label}</div>
                        ) : null}
                      </li>
                    );
                  });
                })()}
              </ul>
            </>
          ) : chartTooltip.content.kind === 'zone' ? (
            <>
              <div className="mb-1.5 flex items-center justify-between gap-2 border-b pb-1">
                <span
                  className={cn(
                    'font-semibold',
                    chartTooltip.content.box.kind === 'support' ||
                      chartTooltip.content.box.outcome === 'long'
                      ? 'text-success'
                      : chartTooltip.content.box.kind === 'resistance' ||
                          chartTooltip.content.box.outcome === 'short'
                        ? 'text-destructive'
                        : 'text-amber-600 dark:text-amber-400',
                  )}
                >
                  Зона ·{' '}
                  {chartTooltip.content.box.kind === 'support'
                    ? 'поддержка'
                    : chartTooltip.content.box.kind === 'resistance'
                      ? 'сопротивление'
                      : chartTooltip.content.box.outcome}
                  {chartTooltip.content.box.outcome === 'broken' ? ' · пробита' : ''}
                </span>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setChartTooltip(null)}
                >
                  ✕
                </button>
              </div>
              <div className="mb-1 font-mono tabular-nums text-muted-foreground">
                {chartTooltip.content.box.low} – {chartTooltip.content.box.high}
              </div>
              <p className="max-w-[320px] whitespace-pre-line text-[12px] leading-snug">
                {chartTooltip.content.box.reason}
              </p>
            </>
          ) : chartTooltip.content.kind === 'iceV2' ? (
            <>
              <div className="mb-1.5 flex items-center justify-between gap-2 border-b pb-1">
                <span className="font-semibold text-sky-500 dark:text-sky-400">
                  Айс V2 · {chartTooltip.content.segment.side === 'bid' ? 'BID' : 'ASK'}
                  {chartTooltip.content.segment.active ? ' · live' : ''}
                </span>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setChartTooltip(null)}
                >
                  ✕
                </button>
              </div>
              <ul className="flex flex-col gap-0.5 font-mono tabular-nums">
                <li className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Цена</span>
                  <span>{chartTooltip.content.segment.price}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Время</span>
                  <span>
                    {formatMarkerClock(chartTooltip.content.segment.appearedAtMs)}
                    {chartTooltip.content.segment.endMs !==
                    chartTooltip.content.segment.appearedAtMs
                      ? `→${formatMarkerClock(chartTooltip.content.segment.endMs)}`
                      : ''}
                  </span>
                </li>
                <li className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Объём</span>
                  <span>{chartTooltip.content.segment.label}</span>
                </li>
              </ul>
            </>
          ) : (
            <>
              <div className="mb-1.5 flex items-center justify-between gap-2 border-b pb-1">
                <span className="font-semibold text-violet-600 dark:text-violet-300">
                  Плотность · {chartTooltip.content.segment.side === 'bid' ? 'bid' : 'ask'}
                  {densityChangeLabel(chartTooltip.content.segment.changeKind)
                    ? ` · ${densityChangeLabel(chartTooltip.content.segment.changeKind)}`
                    : ''}
                </span>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setChartTooltip(null)}
                >
                  ✕
                </button>
              </div>
              <ul className="flex flex-col gap-0.5 font-mono tabular-nums">
                <li className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Цена</span>
                  <span>{chartTooltip.content.segment.price}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Время</span>
                  <span>
                    {formatMarkerClock(chartTooltip.content.segment.startTimeMs)}
                    {chartTooltip.content.segment.lastTimeMs !==
                    chartTooltip.content.segment.startTimeMs
                      ? `→${formatMarkerClock(chartTooltip.content.segment.lastTimeMs)}`
                      : ''}
                  </span>
                </li>
                <li className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Объём</span>
                  <span>
                    {chartTooltip.content.segment.volume}/
                    {chartTooltip.content.segment.initialVolume}
                  </span>
                </li>
              </ul>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
});
