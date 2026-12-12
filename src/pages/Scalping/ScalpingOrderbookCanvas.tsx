// @ts-nocheck
import React, {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Spinner } from '../../components/ui/spinner';
import {
  isScalpingOrderbookAnimDisabled,
  isScalpingOrderbookPerfEnabled,
  recordScalpingOrderbookPaint,
} from './scalping-orderbook-perf';
import {
  buildScalpingOrderbookClusterColumns,
  findLastScalpingTradeIndexAtOrBefore,
  normalizeScalpingOrderbookClusterBucketMs,
  normalizeScalpingOrderbookClusterVisibleColumns,
  resolveScalpingOrderbookClusterSectionColumnsFromWidth,
  SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS,
  SCALPING_ORDERBOOK_CLUSTER_DEFAULT_COLUMNS,
  SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
  SCALPING_ORDERBOOK_CLUSTER_FOOTER_H,
  SCALPING_ORDERBOOK_CLUSTER_TF_OPTIONS,
  stepScalpingOrderbookClusterVisibleColumns,
  type ScalpingOrderbookClusterColumn,
} from './scalping-orderbook-clusters';
import {
  createScalpingOrderbookBookAnimState,
  createScalpingOrderbookBookDrawCache,
  createScalpingOrderbookTapeAnimState,
  drawScalpingOrderbookWidget,
  prepareScalpingOrderbookCanvasContext,
  resetScalpingOrderbookBookAnimState,
  resetScalpingOrderbookBookDrawCache,
  resetScalpingOrderbookTapeAnimState,
  resolveScalpingOrderbookAutoCenter,
  resolveScalpingOrderbookChartControlHit,
  resolveScalpingOrderbookCumulativeControlHit,
  resolveScalpingOrderbookClusterPaneHit,
  resolveScalpingOrderbookClusterResizeHit,
  resolveScalpingOrderbookCompressedTick,
  resolveScalpingOrderbookCompressionControlHit,
  resolveScalpingOrderbookPaneLayout,
  resolveScalpingOrderbookOrderCancelAtPoint,
  resolveScalpingOrderbookPositionQtyHit,
  resolveScalpingOrderbookPriceAtPoint,
  resolveScalpingOrderbookTheme,
  resolveTradingViewOrderbookTheme,
  roundScalpingOrderbookPriceToTick,
  SCALPING_ORDERBOOK_DEFAULT_COMPRESSION,
  SCALPING_ORDERBOOK_POSITION_BAR_H,
  normalizeScalpingOrderbookCompression,
  stepScalpingOrderbookCompression,
  syncScalpingOrderbookCanvasSize,
  type ScalpingOrderbookLadderSide,
  type ScalpingOrderbookLevelMark,
  type ScalpingOrderbookPositionBar,
  type ScalpingOrderbookPriceHit,
  type ScalpingOrderbookQtyFormat,
  type ScalpingOrderbookVolumeUnit,
  type ScalpingOrderbookWorkingOrderMarker,
} from './scalping-orderbook-draw';
import type {
  ScalpingOrderbookBook,
  ScalpingOrderbookTrade,
  ScalpingOrderbookTradeCluster,
} from './scalping-orderbook-types';
import {
  createScalpingOrderbookGeometrySink,
  createScalpingOrderbookWebGlRenderer,
  parseScalpingOrderbookCssColor,
  type ScalpingOrderbookWebGlCircle,
  type ScalpingOrderbookWebGlClipRect,
  type ScalpingOrderbookWebGlQuad,
  type ScalpingOrderbookWebGlRenderer,
} from './scalping-orderbook-webgl';
import {
  cancelScalpingOrderbookSharedPaint,
  isScalpingOrderbookSharedPaintEnabled,
  scheduleScalpingOrderbookSharedPaint,
  subscribeScalpingOrderbookSharedPaint,
} from './scalping-orderbook-shared-paint';
import { cn } from '../../lib/utils';

const EMPTY_CLUSTERS: readonly ScalpingOrderbookTradeCluster[] = [];
const EMPTY_TRADES: readonly ScalpingOrderbookTrade[] = [];
const EMPTY_PRICES: readonly number[] = [];
const EMPTY_LEVELS: readonly ScalpingOrderbookLevelMark[] = [];

/** Состояние оболочки canvas-стакана (кнопка настроек / раскладка панелей). */
export interface ScalpingOrderbookShellState {
  /** Есть снимок книги */
  hasBook: boolean;
  /** Столбики кластеров слева (как у draw) */
  showClusterColumns: boolean;
  /** Зум колёсиком: сколько свечей внутри секции */
  clusterVisibleColumns: number;
  /** Ширина секции кластеров в колонках (drag) */
  clusterSectionColumns: number;
  /** Рельс лимиток справа — влияет на ширину ленты/стакана */
  showOrderRail: boolean;
}

/** Контекст оболочки стакана: есть ли снимок книги (для кнопки настроек и т.п.). */
export const ScalpingOrderbookShellContext = createContext<ScalpingOrderbookShellState | null>(null);

/**
 * Есть ли данные стакана для UI (кнопка настроек и т.п.).
 */
export function scalpingOrderbookHasBookData(
  book: ScalpingOrderbookBook | null | undefined,
  emptyMessage?: string | null,
): boolean {
  if (emptyMessage) return false;
  if (!book) return false;
  return book.bids.length > 0 || book.asks.length > 0;
}

/**
 * Хук оболочки canvas-стакана (null вне {@link ScalpingOrderbookCanvas}).
 */
export function useScalpingOrderbookShell(): ScalpingOrderbookShellState | null {
  return useContext(ScalpingOrderbookShellContext);
}

/** Длительность плавного возврата к mid после ухода мыши. */
const RECENTER_TO_MID_MS = 250;

/**
 * Автоскролл к mid без hover: только если цена ушла на столько тиков от центра окна.
 * Иначе лестница дёргается каждый тик.
 */
const AUTO_RECENTER_DRIFT_TICKS = 10;

/** Анимация viewCenter → mid BBO. */
interface RecenterAnim {
  /** Старт цены */
  from: number;
  /** Цель (mid) */
  to: number;
  /** performance.now() старта */
  startMs: number;
  /** Длительность, ms */
  durationMs: number;
}

/** easeOutCubic — мягкое торможение к mid. */
function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - (1 - x) ** 3;
}

/** Режим темы: CSS-переменные контейнера или палитра TradingView. */
export type ScalpingOrderbookCanvasThemeMode = 'css' | 'tradingview';

/** Диапазон PnL позиции на лестнице. */
export interface ScalpingOrderbookCanvasPositionPnlBand {
  /** Нижняя граница */
  lowPrice: number;
  /** Верхняя граница */
  highPrice: number;
  /** Тон: profit / loss */
  tone: 'profit' | 'loss';
}

/** Снимок данных для imperative-обновления (WS / реплей). */
export interface ScalpingOrderbookCanvasSnapshot {
  /** Стакан */
  book?: ScalpingOrderbookBook | null;
  /** Кластеры ленты */
  clusters?: readonly ScalpingOrderbookTradeCluster[];
  /** Сделки для столбиков кластеров */
  trades?: readonly ScalpingOrderbookTrade[];
  /** Playhead / «сейчас» для ленты и кластеров */
  playheadMs?: number;
  /** Рабочие лимитки (без React) */
  workingOrders?: readonly ScalpingOrderbookWorkingOrderMarker[];
  /** Диапазон PnL позиции */
  positionPnlBand?: ScalpingOrderbookCanvasPositionPnlBand | null;
  /** Нижняя полоса позиции */
  positionBar?: ScalpingOrderbookPositionBar | null;
  /**
   * Цены активных айсбергов для подсветки строк (реплей — каждый кадр без React).
   * `undefined` — не трогать ref; массив (в т.ч. пустой) — заменить.
   */
  icebergPrices?: readonly number[];
  /**
   * Цены плотностей для подсветки (без React на hot path).
   * `undefined` — не трогать ref; массив (в т.ч. пустой) — заменить.
   */
  densityPrices?: readonly number[];
}

/** Imperative API canvas-стакана. */
export interface ScalpingOrderbookCanvasHandle {
  /** Обновить данные без React-рендера */
  applySnapshot(next: ScalpingOrderbookCanvasSnapshot): void;
  /** Центр к mid BBO */
  recenterToBbo(): void;
}

export interface ScalpingOrderbookCanvasProps {
  /** Начальный стакан (тики — через applySnapshot) */
  book?: ScalpingOrderbookBook | null;
  /** Начальные кластеры */
  clusters?: readonly ScalpingOrderbookTradeCluster[];
  /** Сделки для столбиков кластеров */
  trades?: readonly ScalpingOrderbookTrade[];
  /** Playhead (реплей); 0 / undefined → Date.now() */
  playheadMs?: number;
  /** Сообщение пустого состояния (поверх стакана) */
  emptyMessage?: string;
  /** Иконка над текстом пустого состояния (как Spinner у loading) */
  emptyIcon?: ReactNode;
  /** Сообщение, если нет снимка книги при отсутствии emptyMessage */
  noBookMessage?: string;
  /**
   * Идёт загрузка стакана: спиннер + текст вместо «Нет данных».
   * Игнорируется при emptyMessage или когда книга уже есть.
   */
  loadingMessage?: string | null;
  /** Сброс центра при смене сессии/тикера */
  resetKey?: string | number;
  /** Принудительный recenter на mid BBO */
  recenterKey?: string | number;
  /** Тема: css-переменные или TradingView */
  theme?: ScalpingOrderbookCanvasThemeMode;
  /** Единица объёма стакана */
  bookVolumeUnit?: ScalpingOrderbookVolumeUnit;
  /** Единица объёма ленты */
  tapeVolumeUnit?: ScalpingOrderbookVolumeUnit;
  /** Формат объёма в стакане */
  bookQtyFormat?: ScalpingOrderbookQtyFormat;
  /** Формат объёма на ленте */
  tapeQtyFormat?: ScalpingOrderbookQtyFormat;
  /** Порог полной золотой полосы */
  volumeGoldMax?: number;
  /** Порог крупного объёма 1 (0 — выкл.) */
  largeVolume1?: number;
  /** Порог крупного объёма 2 (0 — выкл.) */
  largeVolume2?: number;
  /** Мин. лоты для шариков ленты */
  ticksMinLots?: number;
  /** Скрывать тики ниже порога на ленте */
  ticksHideFiltered?: boolean;
  /** Период среднего объёма/с над лентой, сек */
  avgVolumeWindowSec?: number;
  /** Скорость реплея (1 = live); окна метрик × speed */
  replaySpeed?: number;
  /** Явный шаг цены */
  priceTick?: number | null;
  /**
   * Сжатие лестницы ×1…×10 (шаг = tick × compression).
   * Бейдж справа от «Ср. объём/с»: ЛКМ +1, ПКМ −1.
   */
  bookCompression?: number;
  /**
   * WebGL-геометрия (фоны/полосы/шарики) + Canvas 2D overlay для текста.
   * По умолчанию выкл. — чистый Canvas 2D.
   */
  useWebGl?: boolean;
  /** Смена сжатия (после клика по бейджу) */
  onBookCompressionChange?: (next: number) => void;
  /** Встроенный график под стаканом открыт (подсветка TV) */
  embeddedChartOpen?: boolean;
  /** Клик по кнопке TV — показать/скрыть график */
  onEmbeddedChartOpenChange?: (open: boolean) => void;
  /** Аккумулятивные объёмы (подсветка Σ) */
  bookCumulativeVolumes?: boolean;
  /** Клик по кнопке Σ — вкл/выкл аккумулятивные объёмы */
  onBookCumulativeVolumesChange?: (enabled: boolean) => void;
  /**
   * Шапка ленты: ср. объём/с, объём/с, сжатие ×N (и место под кнопку настроек).
   * По умолчанию true; на мобилке выкл.
   */
  showTapeMetrics?: boolean;
  /** Столбики кластеров слева от ленты */
  showClusterColumns?: boolean;
  /**
   * ТФ бакета кластеров, мс (15с / 1м / 5м / 15м / 30м).
   * ПКМ по зоне кластеров открывает меню выбора.
   */
  clusterBucketMs?: number;
  /** Смена ТФ кластеров (после ПКМ-меню) */
  onClusterBucketMsChange?: (bucketMs: number) => void;
  /** Цены айсбергов */
  icebergPrices?: readonly number[];
  /** Цены плотностей */
  densityPrices?: readonly number[];
  /** Диапазон PnL (если нет resolvePositionPnlBand) */
  positionPnlBand?: ScalpingOrderbookCanvasPositionPnlBand | null;
  /** Динамический диапазон PnL от текущего book */
  resolvePositionPnlBand?: (
    book: ScalpingOrderbookBook | null,
  ) => ScalpingOrderbookCanvasPositionPnlBand | null;
  /** Клик ЛКМ по цене → callback (включает hover); для Cifra и т.п. */
  onPricePick?: (price: number) => void;
  /**
   * Клик ЛКМ/ПКМ по ячейке цены стакана (виртуальная торговля).
   * Включает hover + cursor pointer. При наличии перекрывает onPricePick для ЛКМ.
   */
  onBookTradeClick?: (hit: {
    /** Цена */
    price: number;
    /** Сторона строки лестницы */
    side: ScalpingOrderbookLadderSide;
    /** Кнопка мыши */
    button: 'left' | 'right';
    /** Alt зажат — reduce-only на размер позиции */
    altKey: boolean;
    /** V зажат — стоп-заявка вместо лимитки */
    vKey: boolean;
  }) => void;
  /**
   * Рабочие лимитки (таблетка + qty + ✕).
   * Передача массива (даже пустого) включает рельс справа от цены.
   */
  workingOrders?: readonly ScalpingOrderbookWorkingOrderMarker[];
  /**
   * Рельс лимиток без синхронизации массива из React (реплей — applySnapshot).
   */
  showOrderRail?: boolean;
  /** Клик по ✕ отмены лимитки */
  onWorkingOrderCancel?: (order: ScalpingOrderbookWorkingOrderMarker) => void;
  /**
   * Пробел при наведении на стакан — отменить все лимитки по инструменту.
   */
  onCancelAllWorkingOrders?: () => void;
  /**
   * Наведение + зажатая V — режим стоп-заявки (подсказка над полосой позиции).
   */
  onStopOrderHintChange?: (show: boolean) => void;
  /**
   * Наведение + зажатый Alt — reduce-only / закрытие позиции (подсказка над полосой).
   */
  onClosePositionHintChange?: (show: boolean) => void;
  /**
   * Режим L/K: `level` | `signal` | null (плашка «Уровень» / «Сигнальный уровень»).
   */
  onPriceLevelModeChange?: (mode: 'level' | 'signal' | null) => void;
  /**
   * Клик по цене при зажатой L/K — поставить/снять уровень (без лимитки).
   */
  onPlacePriceLevel?: (hit: {
    /** Цена */
    price: number;
    /** Обычный или сигнальный */
    kind: 'level' | 'signal';
  }) => void;
  /** Визуальные уровни (L) — подсветка + дата в ленте */
  visualLevels?: readonly ScalpingOrderbookLevelMark[];
  /** Сигнальные уровни / alerts (K) — подсветка + дата в ленте */
  signalLevels?: readonly ScalpingOrderbookLevelMark[];
  /**
   * @deprecated используй `visualLevels`
   * Цены визуальных уровней (L) — подсветка строк
   */
  visualLevelPrices?: readonly number[];
  /**
   * @deprecated используй `signalLevels`
   * Цены сигнальных уровней / alerts (K) — подсветка строк
   */
  signalLevelPrices?: readonly number[];
  /**
   * Нижняя полоса открытой позиции (средняя / лоты / PnL).
   * `null` / отсутствие — полоса скрыта.
   */
  positionBar?: ScalpingOrderbookPositionBar | null;
  /**
   * Динамическая полоса позиции (PnL от текущей книги).
   * Если задана — перекрывает статичный `positionBar` при отрисовке.
   */
  resolvePositionBar?: (
    book: ScalpingOrderbookBook | null,
  ) => ScalpingOrderbookPositionBar | null;
  /** stopPropagation на wheel */
  stopWheelPropagation?: boolean;
  /** className обёртки */
  className?: string;
  /**
   * Id для оверлея perf (обычно тикер).
   * Замеры только при `scalping-orderbook-perf=1` / `?obPerf=1`.
   */
  perfId?: string;
  /** Оверлеи (settings, футер) */
  children?: ReactNode;
}

/**
 * Не перехватывать Space/Shift, если фокус в поле ввода (модалка объёма и т.п.).
 */
function isScalpingOrderbookEditableKeyTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

/**
 * Общий canvas-стакан: лестница, лента, скролл, Shift→BBO, Space→отмена лимиток,
 * V+клик → стоп (флаг `vKey` в onBookTradeClick).
 * Источник данных — снаружи (WS / реплей) через props и {@link ScalpingOrderbookCanvasHandle.applySnapshot}.
 */
export const ScalpingOrderbookCanvas = forwardRef<
  ScalpingOrderbookCanvasHandle,
  ScalpingOrderbookCanvasProps
>(function ScalpingOrderbookCanvas(
  {
    book,
    clusters,
    trades,
    playheadMs,
    emptyMessage,
    emptyIcon,
    noBookMessage = 'Нет данных стакана',
    loadingMessage = null,
    resetKey,
    recenterKey,
    theme: themeMode = 'css',
    bookVolumeUnit = 'lots',
    tapeVolumeUnit = 'lots',
    bookQtyFormat = 'compact',
    tapeQtyFormat = 'compact',
    volumeGoldMax,
    largeVolume1 = 0,
    largeVolume2 = 0,
    ticksMinLots = 0,
    ticksHideFiltered = false,
    avgVolumeWindowSec = 10,
    replaySpeed = 1,
    priceTick = null,
    bookCompression = SCALPING_ORDERBOOK_DEFAULT_COMPRESSION,
    useWebGl = false,
    onBookCompressionChange,
    embeddedChartOpen = false,
    onEmbeddedChartOpenChange,
    bookCumulativeVolumes = false,
    onBookCumulativeVolumesChange,
    showTapeMetrics = true,
    showClusterColumns = false,
    clusterBucketMs: clusterBucketMsProp = SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS,
    onClusterBucketMsChange,
    icebergPrices = EMPTY_PRICES,
    densityPrices = EMPTY_PRICES,
    positionPnlBand,
    resolvePositionPnlBand,
    onPricePick,
    onBookTradeClick,
    workingOrders,
    showOrderRail = false,
    onWorkingOrderCancel,
    onCancelAllWorkingOrders,
    onStopOrderHintChange,
    onClosePositionHintChange,
    onPriceLevelModeChange,
    onPlacePriceLevel,
    visualLevels = EMPTY_LEVELS,
    signalLevels = EMPTY_LEVELS,
    visualLevelPrices = EMPTY_PRICES,
    signalLevelPrices = EMPTY_PRICES,
    positionBar,
    resolvePositionBar,
    stopWheelPropagation = false,
    className,
    perfId,
    children,
  },
  ref,
) {
  const wrapRef = useRef<HTMLDivElement>(null);
  /** Всегда Canvas 2D: full или overlay поверх WebGL. */
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** Нижний слой WebGL (только при useWebGl). */
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const webGlRendererRef = useRef<ScalpingOrderbookWebGlRenderer | null>(null);
  const useWebGlRef = useRef(useWebGl);
  const webGlFailedRef = useRef(false);
  const perfIdRef = useRef(perfId);
  perfIdRef.current = perfId;
  const bookRef = useRef<ScalpingOrderbookBook | null>(book ?? null);
  const [hasBook, setHasBook] = useState(() => scalpingOrderbookHasBookData(book ?? null, emptyMessage));
  const hasBookRef = useRef(hasBook);
  hasBookRef.current = hasBook;
  const [clusterVisibleColumns, setClusterVisibleColumns] = useState(
    () => normalizeScalpingOrderbookClusterVisibleColumns(SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS),
  );
  const [clusterSectionColumns, setClusterSectionColumns] = useState(
    () => normalizeScalpingOrderbookClusterVisibleColumns(SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS),
  );
  const [clusterTfMenu, setClusterTfMenu] = useState<{ x: number; y: number } | null>(null);
  const clusterTfMenuRef = useRef<HTMLDivElement | null>(null);

  const syncHasBook = () => {
    const next = scalpingOrderbookHasBookData(bookRef.current, emptyMessageRef.current);
    if (next === hasBookRef.current) return;
    hasBookRef.current = next;
    setHasBook(next);
  };
  const clustersRef = useRef<readonly ScalpingOrderbookTradeCluster[]>(clusters ?? EMPTY_CLUSTERS);
  const tradesRef = useRef<readonly ScalpingOrderbookTrade[]>(trades ?? EMPTY_TRADES);
  const playheadRef = useRef(playheadMs ?? 0);
  const viewCenterRef = useRef<number | null>(null);
  const pendingRecenterRef = useRef(false);
  const pointerOverRef = useRef(false);
  const hoverPriceRef = useRef<number | null>(null);
  /** Курсор над кнопкой сжатия ×N */
  const hoverCompressionRef = useRef(false);
  /** Курсор над кнопкой TV */
  const hoverChartRef = useRef(false);
  /** Курсор над кнопкой Σ */
  const hoverCumulativeRef = useRef(false);
  const embeddedChartOpenRef = useRef(embeddedChartOpen);
  const onEmbeddedChartOpenChangeRef = useRef(onEmbeddedChartOpenChange);
  const bookCumulativeVolumesRef = useRef(bookCumulativeVolumes);
  const onBookCumulativeVolumesChangeRef = useRef(onBookCumulativeVolumesChange);
  /** Плавный возврат к mid при mouseleave (null = нет анимации). */
  const recenterAnimRef = useRef<RecenterAnim | null>(null);
  const rafRef = useRef(0);
  /** Id для общего page paint-scheduler. */
  const sharedPaintIdRef = useRef<object>({});
  const tapeAnimRef = useRef(createScalpingOrderbookTapeAnimState());
  const bookAnimRef = useRef(createScalpingOrderbookBookAnimState());
  const bookDrawCacheRef = useRef(createScalpingOrderbookBookDrawCache());
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });
  const clusterCacheRef = useRef<{ key: string; columns: ScalpingOrderbookClusterColumn[] } | null>(
    null,
  );

  const emptyMessageRef = useRef(emptyMessage);
  const noBookMessageRef = useRef(noBookMessage);
  const loadingMessageRef = useRef(loadingMessage);
  const themeModeRef = useRef(themeMode);
  const bookVolumeUnitRef = useRef(bookVolumeUnit);
  const tapeVolumeUnitRef = useRef(tapeVolumeUnit);
  const bookQtyFormatRef = useRef(bookQtyFormat);
  const tapeQtyFormatRef = useRef(tapeQtyFormat);
  const volumeGoldMaxRef = useRef(volumeGoldMax);
  const largeVolume1Ref = useRef(largeVolume1);
  const largeVolume2Ref = useRef(largeVolume2);
  const ticksMinLotsRef = useRef(ticksMinLots);
  const ticksHideFilteredRef = useRef(ticksHideFiltered);
  const avgVolumeWindowSecRef = useRef(avgVolumeWindowSec);
  const replaySpeedRef = useRef(replaySpeed);
  const priceTickRef = useRef(priceTick);
  const bookCompressionRef = useRef(bookCompression);
  const onBookCompressionChangeRef = useRef(onBookCompressionChange);
  const showTapeMetricsRef = useRef(showTapeMetrics);
  const showClustersRef = useRef(showClusterColumns);
  /** Горизонтальный зум кластеров: сколько последних свечей видно (1…MAX). */
  const clusterVisibleColumnsRef = useRef(clusterVisibleColumns);
  clusterVisibleColumnsRef.current = clusterVisibleColumns;
  /** Ширина секции кластеров в колонках (drag, 1…MAX). */
  const clusterSectionColumnsRef = useRef(clusterSectionColumns);
  clusterSectionColumnsRef.current = clusterSectionColumns;
  /** Активный drag ресайза границы кластеров. */
  const clusterResizeDragRef = useRef(false);
  const clusterBucketMsRef = useRef(normalizeScalpingOrderbookClusterBucketMs(clusterBucketMsProp));
  const onClusterBucketMsChangeRef = useRef(onClusterBucketMsChange);
  const icebergPricesRef = useRef(icebergPrices);
  const densityPricesRef = useRef(densityPrices);
  const positionPnlBandRef = useRef(positionPnlBand);
  const resolvePositionPnlBandRef = useRef(resolvePositionPnlBand);
  const onPricePickRef = useRef(onPricePick);
  const onBookTradeClickRef = useRef(onBookTradeClick);
  const workingOrdersRef = useRef(workingOrders);
  const showOrderRailRef = useRef(showOrderRail);
  const onWorkingOrderCancelRef = useRef(onWorkingOrderCancel);
  const onCancelAllWorkingOrdersRef = useRef(onCancelAllWorkingOrders);
  const onStopOrderHintChangeRef = useRef(onStopOrderHintChange);
  const onClosePositionHintChangeRef = useRef(onClosePositionHintChange);
  const onPriceLevelModeChangeRef = useRef(onPriceLevelModeChange);
  const onPlacePriceLevelRef = useRef(onPlacePriceLevel);
  const positionBarRef = useRef(positionBar);
  const resolvePositionBarRef = useRef(resolvePositionBar);
  /** Лоты ↔ деньги в ячейке объёма позиции (клик по ячейке). */
  const positionQtyUnitRef = useRef<ScalpingOrderbookVolumeUnit>('lots');
  const hoverPositionQtyRef = useRef(false);
  const stopWheelPropagationRef = useRef(stopWheelPropagation);
  /** V зажат — стоп вместо лимитки при клике по цене. */
  const vKeyHeldRef = useRef(false);
  /** Alt зажат — reduce-only / закрытие позиции. */
  const altKeyHeldRef = useRef(false);
  /** L зажата — обычный уровень. */
  const lKeyHeldRef = useRef(false);
  /** K зажата — сигнальный уровень. */
  const kKeyHeldRef = useRef(false);
  /** Последнее значение подсказки «Стоп-заявка» (чтобы не дёргать setState зря). */
  const stopOrderHintShownRef = useRef(false);
  /** Последнее значение подсказки «Закрытие позиции». */
  const closePositionHintShownRef = useRef(false);
  /** Последний режим L/K для плашки. */
  const priceLevelModeShownRef = useRef<'level' | 'signal' | null>(null);
  const visualLevelsRef = useRef(visualLevels);
  const signalLevelsRef = useRef(signalLevels);
  const visualLevelPricesRef = useRef(visualLevelPrices);
  const signalLevelPricesRef = useRef(signalLevelPrices);

  const resolvePaintPositionBar = (): ScalpingOrderbookPositionBar | null => {
    const fromResolver = resolvePositionBarRef.current?.(bookRef.current) ?? null;
    if (fromResolver != null && Number.isFinite(fromResolver.qty) && fromResolver.qty !== 0) {
      return fromResolver;
    }
    const bar = positionBarRef.current;
    if (bar != null && Number.isFinite(bar.qty) && bar.qty !== 0) return bar;
    return null;
  };

  const hasPositionBar = () => resolvePaintPositionBar() != null;

  const layoutShowsOrderRail = () =>
    showOrderRailRef.current || workingOrdersRef.current !== undefined;

  emptyMessageRef.current = emptyMessage;
  noBookMessageRef.current = noBookMessage;
  loadingMessageRef.current = loadingMessage;
  themeModeRef.current = themeMode;
  bookVolumeUnitRef.current = bookVolumeUnit;
  tapeVolumeUnitRef.current = tapeVolumeUnit;
  bookQtyFormatRef.current = bookQtyFormat;
  tapeQtyFormatRef.current = tapeQtyFormat;
  volumeGoldMaxRef.current = volumeGoldMax;
  largeVolume1Ref.current = largeVolume1;
  largeVolume2Ref.current = largeVolume2;
  ticksMinLotsRef.current = ticksMinLots;
  ticksHideFilteredRef.current = ticksHideFiltered;
  avgVolumeWindowSecRef.current = avgVolumeWindowSec;
  replaySpeedRef.current = replaySpeed;
  priceTickRef.current = priceTick;
  bookCompressionRef.current = bookCompression;
  useWebGlRef.current = useWebGl;
  onBookCompressionChangeRef.current = onBookCompressionChange;
  embeddedChartOpenRef.current = embeddedChartOpen;
  onEmbeddedChartOpenChangeRef.current = onEmbeddedChartOpenChange;
  bookCumulativeVolumesRef.current = bookCumulativeVolumes;
  onBookCumulativeVolumesChangeRef.current = onBookCumulativeVolumesChange;
  showTapeMetricsRef.current = showTapeMetrics;
  showClustersRef.current = showClusterColumns;
  clusterBucketMsRef.current = normalizeScalpingOrderbookClusterBucketMs(clusterBucketMsProp);
  onClusterBucketMsChangeRef.current = onClusterBucketMsChange;
  // icebergPrices / densityPrices — только useEffect / applySnapshot:
  // иначе React-рендер затирает imperative-обновления до paint.
  resolvePositionPnlBandRef.current = resolvePositionPnlBand;
  onPricePickRef.current = onPricePick;
  onBookTradeClickRef.current = onBookTradeClick;
  onWorkingOrderCancelRef.current = onWorkingOrderCancel;
  onCancelAllWorkingOrdersRef.current = onCancelAllWorkingOrders;
  onStopOrderHintChangeRef.current = onStopOrderHintChange;
  onClosePositionHintChangeRef.current = onClosePositionHintChange;
  onPriceLevelModeChangeRef.current = onPriceLevelModeChange;
  onPlacePriceLevelRef.current = onPlacePriceLevel;
  resolvePositionBarRef.current = resolvePositionBar;
  stopWheelPropagationRef.current = stopWheelPropagation;
  visualLevelsRef.current = visualLevels;
  signalLevelsRef.current = signalLevels;
  visualLevelPricesRef.current = visualLevelPrices;
  signalLevelPricesRef.current = signalLevelPrices;

  /** Hover/клик по цене включены, если есть любой trade/pick/cancel/level callback. */
  const priceInteractEnabled = () =>
    Boolean(
      onPricePickRef.current ||
        onBookTradeClickRef.current ||
        onWorkingOrderCancelRef.current ||
        onPlacePriceLevelRef.current ||
        layoutShowsOrderRail(),
    );

  const resolveEffectiveTick = (): number | null =>
    resolveScalpingOrderbookCompressedTick(
      bookRef.current,
      priceTickRef.current,
      bookCompressionRef.current,
    );

  const resolveClusterColumns = (
    nowMs: number,
    width: number,
    height: number,
  ): ScalpingOrderbookClusterColumn[] => {
    if (!showClustersRef.current) return [];
    const tick = resolveEffectiveTick();
    if (tick == null || !(tick > 0)) return [];
    const pane = resolveScalpingOrderbookPaneLayout({
      width,
      height,
      showClusterColumns: true,
      clusterColumnCount: clusterSectionColumnsRef.current,
      showOrderRail: layoutShowsOrderRail(),
      showPositionBar: hasPositionBar(),
    });
    if (!(pane.clusterW > 0)) return [];
    /** Всегда храним последние MAX свечей; зум только обрезает отображение. */
    const maxColumns = SCALPING_ORDERBOOK_CLUSTER_DEFAULT_COLUMNS;
    const bucketMs = clusterBucketMsRef.current;
    const list = tradesRef.current;
    const lastIdx = findLastScalpingTradeIndexAtOrBefore(list, nowMs);
    const orderRailKey = layoutShowsOrderRail() ? 1 : 0;
    const posKey = hasPositionBar() ? 1 : 0;
    /** first/last time — чтобы скользящее окно реплея (фиксированная длина) не било кэш. */
    const firstMs = lastIdx >= 0 ? list[0]?.timeMs ?? 0 : 0;
    const lastMs = lastIdx >= 0 ? list[lastIdx]?.timeMs ?? 0 : 0;
    const key = `${lastIdx}|${list.length}|${firstMs}|${lastMs}|${tick}|${maxColumns}|${bucketMs}|${orderRailKey}|${posKey}`;
    const cached = clusterCacheRef.current;
    if (cached && cached.key === key) return cached.columns;
    const slice = lastIdx >= 0 ? list.slice(0, lastIdx + 1) : [];
    const columns = buildScalpingOrderbookClusterColumns(slice, {
      tick,
      bucketMs,
      maxColumns,
    });
    clusterCacheRef.current = { key, columns };
    return columns;
  };

  /**
   * Фиксирует текущий центр (или mid BBO), чтобы при наведении лестница не «ехала» за рынком.
   * Нужно когда viewCenter ещё null — иначе draw каждый кадр берёт свежий spreadMid.
   */
  const lockViewCenterIfNeeded = () => {
    if (viewCenterRef.current != null && viewCenterRef.current > 0) return;
    const bookNow = bookRef.current;
    if (!bookNow) return;
    const auto = resolveScalpingOrderbookAutoCenter(bookNow, clustersRef.current);
    if (auto != null && auto > 0) {
      viewCenterRef.current = auto;
    }
  };

  /** Останавливает анимацию возврата к mid. */
  const cancelRecenterAnim = () => {
    recenterAnimRef.current = null;
  };

  /**
   * Шаг анимации mid: обновляет viewCenter.
   * @returns true — ещё идёт (нужен следующий кадр).
   */
  const stepRecenterAnim = (): boolean => {
    const anim = recenterAnimRef.current;
    if (!anim) return false;
    const t = (performance.now() - anim.startMs) / anim.durationMs;
    if (t >= 1) {
      /** Фиксируем mid — дальше автоскролл только при drift ≥ AUTO_RECENTER_DRIFT_TICKS. */
      viewCenterRef.current = anim.to;
      recenterAnimRef.current = null;
      return false;
    }
    const eased = easeOutCubic(t);
    viewCenterRef.current = anim.from + (anim.to - anim.from) * eased;
    return true;
  };

  /**
   * Старт плавного скролла к mid (mouseleave или drift ≥ N тиков).
   * Если уже на mid — просто зафиксировать.
   */
  const startRecenterToMid = () => {
    pendingRecenterRef.current = false;
    const auto = resolveScalpingOrderbookAutoCenter(bookRef.current, clustersRef.current);
    if (auto == null || !(auto > 0)) {
      cancelRecenterAnim();
      return;
    }
    const from =
      viewCenterRef.current != null && viewCenterRef.current > 0 ? viewCenterRef.current : auto;
    const tick = resolveEffectiveTick() ?? 0;
    const eps = tick > 0 ? tick * 0.25 : auto * 1e-6;
    if (Math.abs(from - auto) <= eps || isScalpingOrderbookAnimDisabled()) {
      viewCenterRef.current = auto;
      cancelRecenterAnim();
      return;
    }
    recenterAnimRef.current = {
      from,
      to: auto,
      startMs: performance.now(),
      durationMs: RECENTER_TO_MID_MS,
    };
  };

  /**
   * Без hover: держим зафиксированный центр; к mid — только если ушли на ≥10 тиков.
   * Hover / анимация mid — не трогаем.
   */
  const keepBboVisible = () => {
    if (pointerOverRef.current) {
      lockViewCenterIfNeeded();
      return;
    }
    if (recenterAnimRef.current) return;
    const bookNow = bookRef.current;
    if (!bookNow) return;
    if (pendingRecenterRef.current) {
      const auto = resolveScalpingOrderbookAutoCenter(bookNow, clustersRef.current);
      if (auto != null && auto > 0) {
        viewCenterRef.current = auto;
        pendingRecenterRef.current = false;
        return;
      }
    }
    const auto = resolveScalpingOrderbookAutoCenter(bookNow, clustersRef.current);
    if (auto == null || !(auto > 0)) return;
    const center = viewCenterRef.current;
    if (center == null || !(center > 0)) {
      viewCenterRef.current = auto;
      return;
    }
    const tick = resolveEffectiveTick();
    if (tick == null || !(tick > 0)) return;
    if (Math.abs(auto - center) >= AUTO_RECENTER_DRIFT_TICKS * tick) {
      startRecenterToMid();
    }
  };

  const ensureWebGlRenderer = (): ScalpingOrderbookWebGlRenderer | null => {
    if (webGlFailedRef.current) return null;
    const canvas = glCanvasRef.current;
    /** Canvas ещё не смонтирован (первый кадр после включения свитча). */
    if (!canvas) return null;
    const existing = webGlRendererRef.current;
    if (existing?.isAlive()) return existing;
    webGlRendererRef.current?.destroy();
    webGlRendererRef.current = null;
    const next = createScalpingOrderbookWebGlRenderer(canvas);
    if (!next) {
      webGlFailedRef.current = true;
      return null;
    }
    webGlRendererRef.current = next;
    return next;
  };

  const destroyWebGlRenderer = () => {
    webGlRendererRef.current?.destroy();
    webGlRendererRef.current = null;
  };

  const paint = () => {
    const perfOn = isScalpingOrderbookPerfEnabled();
    const paintStartedAt = perfOn ? performance.now() : 0;
    try {
      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      if (!canvas) return;
      const { w, h, dpr } = sizeRef.current;
      if (!(w > 0 && h > 0)) return;
      const theme =
        themeModeRef.current === 'tradingview'
          ? resolveTradingViewOrderbookTheme()
          : resolveScalpingOrderbookTheme(wrap);
      const nowMs = playheadRef.current > 0 ? playheadRef.current : Date.now();
      const showClusters = showClustersRef.current;
      const empty = emptyMessageRef.current;
      const wantWebGl = useWebGlRef.current && !webGlFailedRef.current;
      const gl = wantWebGl ? ensureWebGlRenderer() : null;
      if (!wantWebGl) {
        destroyWebGlRenderer();
      }
      /** GPU только когда контекст жив; иначе полный Canvas 2D. */
      const useGl = Boolean(gl);

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      prepareScalpingOrderbookCanvasContext(ctx, dpr);

      const quads: ScalpingOrderbookWebGlQuad[] = [];
      const circles: ScalpingOrderbookWebGlCircle[] = [];
      const circleClipRef = { current: null as ScalpingOrderbookWebGlClipRect | null };
      const geometrySink = useGl
        ? createScalpingOrderbookGeometrySink(quads, circles, circleClipRef)
        : undefined;
      const presentGl = () => {
        if (!gl) return;
        gl.draw({
          width: w,
          height: h,
          dpr,
          clearColor: parseScalpingOrderbookCssColor(theme.bg),
          quads,
          circles,
          circleClip: circleClipRef.current,
        });
      };

      if (empty) {
        drawScalpingOrderbookWidget(ctx, {
          width: w,
          height: h,
          book: null,
          clusters: [],
          trades: [],
          showClusterColumns: showClusters,
          nowMs,
          theme,
          emptyMessage: empty,
          renderLayer: useGl ? 'overlay' : 'full',
        });
        presentGl();
        return;
      }
      if (!bookRef.current) {
        const loading = Boolean(loadingMessageRef.current);
        drawScalpingOrderbookWidget(ctx, {
          width: w,
          height: h,
          book: null,
          clusters: [],
          trades: [],
          showClusterColumns: showClusters,
          nowMs,
          theme,
          loading,
          emptyMessage: loading ? undefined : noBookMessageRef.current,
          renderLayer: useGl ? 'overlay' : 'full',
        });
        presentGl();
        return;
      }
      const animDisabled = isScalpingOrderbookAnimDisabled();
      if (animDisabled) cancelRecenterAnim();
      let recenterAnimating = animDisabled ? false : stepRecenterAnim();
      keepBboVisible();
      if (!animDisabled && recenterAnimRef.current) recenterAnimating = true;
      const clusterColumns = showClusters ? resolveClusterColumns(nowMs, w, h) : [];
      const band =
        resolvePositionPnlBandRef.current?.(bookRef.current) ?? positionPnlBandRef.current ?? null;
      const goldMax = volumeGoldMaxRef.current;
      const tapeAnimating = drawScalpingOrderbookWidget(ctx, {
        width: w,
        height: h,
        book: bookRef.current,
        clusters: [...clustersRef.current],
        trades: tradesRef.current,
        clusterColumns,
        showClusterColumns: showClusters,
        clusterVisibleColumns: clusterVisibleColumnsRef.current,
        clusterSectionColumns: clusterSectionColumnsRef.current,
        clusterBucketMs: clusterBucketMsRef.current,
        nowMs,
        theme,
        centerPrice: viewCenterRef.current,
        bookVolumeUnit: bookVolumeUnitRef.current,
        tapeVolumeUnit: tapeVolumeUnitRef.current,
        bookQtyFormat: bookQtyFormatRef.current,
        tapeQtyFormat: tapeQtyFormatRef.current,
        volumeGoldMax: goldMax,
        largeVolume1: largeVolume1Ref.current,
        largeVolume2: largeVolume2Ref.current,
        ticksMinLots: ticksMinLotsRef.current,
        ticksHideFiltered: ticksHideFilteredRef.current,
        avgVolumeWindowSec: avgVolumeWindowSecRef.current,
        replaySpeed: replaySpeedRef.current,
        priceTick: priceTickRef.current,
        bookCompression: bookCompressionRef.current,
        hoverCompression: hoverCompressionRef.current,
        embeddedChartOpen: embeddedChartOpenRef.current,
        hoverChart: hoverChartRef.current,
        bookCumulativeVolumes: bookCumulativeVolumesRef.current,
        hoverCumulative: hoverCumulativeRef.current,
        showTapeMetrics: showTapeMetricsRef.current,
        icebergPrices: icebergPricesRef.current,
        densityPrices: densityPricesRef.current,
        visualLevels: visualLevelsRef.current,
        signalLevels: signalLevelsRef.current,
        visualLevelPrices: visualLevelPricesRef.current,
        signalLevelPrices: signalLevelPricesRef.current,
        positionPnlBand: band,
        hoverPrice: hoverPriceRef.current,
        workingOrders: workingOrdersRef.current,
        positionBar: resolvePaintPositionBar(),
        positionQtyUnit: positionQtyUnitRef.current,
        tapeAnim: animDisabled ? undefined : tapeAnimRef.current,
        bookAnim: animDisabled ? undefined : bookAnimRef.current,
        bookDrawCache: useGl ? undefined : bookDrawCacheRef.current,
        renderLayer: useGl ? 'overlay' : 'full',
        geometrySink,
      });
      presentGl();
      if (!animDisabled && (tapeAnimating || recenterAnimating)) scheduleDraw();
    } finally {
      if (perfOn) {
        const id = perfIdRef.current?.trim();
        if (id) {
          recordScalpingOrderbookPaint(id, performance.now() - paintStartedAt);
        }
      }
    }
  };

  const scheduleDraw = () => {
    if (isScalpingOrderbookSharedPaintEnabled()) {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      scheduleScalpingOrderbookSharedPaint(sharedPaintIdRef.current, paint);
      return;
    }
    cancelScalpingOrderbookSharedPaint(sharedPaintIdRef.current);
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      paint();
    });
  };

  /** Немедленный центр к mid спреда (Shift / imperative). */
  const recenterToBbo = () => {
    cancelRecenterAnim();
    const auto = resolveScalpingOrderbookAutoCenter(bookRef.current, clustersRef.current);
    if (auto == null || !(auto > 0)) return;
    viewCenterRef.current = auto;
    scheduleDraw();
  };
  const recenterToBboRef = useRef(recenterToBbo);
  recenterToBboRef.current = recenterToBbo;

  useImperativeHandle(ref, () => ({
    applySnapshot(next) {
      const prevCenter = resolveScalpingOrderbookAutoCenter(bookRef.current, clustersRef.current);
      if ('book' in next) bookRef.current = next.book ?? null;
      if (next.clusters !== undefined) clustersRef.current = next.clusters;
      if (next.trades !== undefined) tradesRef.current = next.trades;
      if (next.playheadMs !== undefined) playheadRef.current = next.playheadMs;
      if (next.workingOrders !== undefined) workingOrdersRef.current = next.workingOrders;
      if ('positionPnlBand' in next) positionPnlBandRef.current = next.positionPnlBand ?? null;
      if ('positionBar' in next) positionBarRef.current = next.positionBar ?? null;
      if (next.icebergPrices !== undefined) icebergPricesRef.current = next.icebergPrices;
      if (next.densityPrices !== undefined) densityPricesRef.current = next.densityPrices;
      // Пустой → первый стакан, или скачок BBO (догрузка после seek на «дырявый» seed).
      const nextCenter = resolveScalpingOrderbookAutoCenter(bookRef.current, clustersRef.current);
      if (
        nextCenter != null &&
        nextCenter > 0 &&
        (prevCenter == null ||
          !(prevCenter > 0) ||
          Math.abs(nextCenter - prevCenter) / nextCenter > 0.005)
      ) {
        pendingRecenterRef.current = true;
      }
      keepBboVisible();
      syncHasBook();
      scheduleDraw();
    },
    recenterToBbo,
  }));

  useEffect(() => {
    viewCenterRef.current = null;
    pendingRecenterRef.current = false;
    hoverPriceRef.current = null;
    hoverCompressionRef.current = false;
    const visible = normalizeScalpingOrderbookClusterVisibleColumns(
      SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
    );
    clusterVisibleColumnsRef.current = visible;
    setClusterVisibleColumns(visible);
    clusterSectionColumnsRef.current = visible;
    setClusterSectionColumns(visible);
    clusterResizeDragRef.current = false;
    clusterCacheRef.current = null;
    cancelRecenterAnim();
    resetScalpingOrderbookTapeAnimState(tapeAnimRef.current);
    resetScalpingOrderbookBookAnimState(bookAnimRef.current);
    resetScalpingOrderbookBookDrawCache(bookDrawCacheRef.current);
    syncHasBook();
    scheduleDraw();
  }, [resetKey]);

  useEffect(() => {
    syncHasBook();
  }, [emptyMessage]);

  useEffect(() => {
    if (recenterKey == null || recenterKey === '') return;
    cancelRecenterAnim();
    pendingRecenterRef.current = true;
    const auto = resolveScalpingOrderbookAutoCenter(bookRef.current, clustersRef.current);
    if (auto != null && auto > 0) {
      viewCenterRef.current = auto;
      pendingRecenterRef.current = false;
    }
    scheduleDraw();
  }, [recenterKey]);

  /** Синхронизация controlled-пропсов (реплей); live-обёртки не передают book/clusters. */
  useEffect(() => {
    if (book !== undefined) bookRef.current = book;
    if (clusters !== undefined) clustersRef.current = clusters;
    if (trades !== undefined) tradesRef.current = trades;
    if (playheadMs !== undefined && playheadMs > 0) playheadRef.current = playheadMs;
    syncHasBook();
    scheduleDraw();
  }, [book, clusters, trades, playheadMs]);

  /**
   * Оверлеи позиции/лимиток — только если проп задан явно (без сброса applySnapshot).
   */
  useEffect(() => {
    if (positionPnlBand !== undefined) positionPnlBandRef.current = positionPnlBand;
    if (workingOrders !== undefined) workingOrdersRef.current = workingOrders;
    if (positionBar !== undefined) positionBarRef.current = positionBar;
    showOrderRailRef.current = showOrderRail;
    scheduleDraw();
  }, [positionPnlBand, workingOrders, positionBar, showOrderRail]);

  useEffect(() => {
    icebergPricesRef.current = icebergPrices;
    scheduleDraw();
  }, [icebergPrices]);

  useEffect(() => {
    densityPricesRef.current = densityPrices;
    scheduleDraw();
  }, [densityPrices]);

  useEffect(() => {
    scheduleDraw();
  }, [
    emptyMessage,
    loadingMessage,
    showClusterColumns,
    themeMode,
    bookVolumeUnit,
    tapeVolumeUnit,
    bookQtyFormat,
    tapeQtyFormat,
    volumeGoldMax,
    largeVolume1,
    largeVolume2,
    ticksMinLots,
    ticksHideFiltered,
    avgVolumeWindowSec,
    replaySpeed,
    priceTick,
    bookCompression,
    embeddedChartOpen,
    bookCumulativeVolumes,
    showTapeMetrics,
    visualLevels,
    signalLevels,
    visualLevelPrices,
    signalLevelPrices,
    resolvePositionPnlBand,
    resolvePositionBar,
  ]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const localPoint = (clientX: number, clientY: number) => {
      const rect = wrap.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top, w: sizeRef.current.w, h: sizeRef.current.h };
    };

    const layoutClusterColumnCount = () => clusterSectionColumnsRef.current;

    const clusterResizeHitAtPointer = (clientX: number, clientY: number): boolean => {
      if (emptyMessageRef.current || !showClustersRef.current) return false;
      const { x, y, w, h } = localPoint(clientX, clientY);
      return resolveScalpingOrderbookClusterResizeHit({
        x,
        y,
        width: w,
        height: h,
        showClusterColumns: true,
        clusterColumnCount: layoutClusterColumnCount(),
        showOrderRail: layoutShowsOrderRail(),
        showPositionBar: hasPositionBar(),
      });
    };

    const applyClusterSectionWidthFromPointer = (clientX: number) => {
      const { x, w, h } = localPoint(clientX, 0);
      const pane = resolveScalpingOrderbookPaneLayout({
        width: w,
        height: h,
        showClusterColumns: true,
        clusterColumnCount: SCALPING_ORDERBOOK_CLUSTER_DEFAULT_COLUMNS,
        showOrderRail: layoutShowsOrderRail(),
        showPositionBar: hasPositionBar(),
      });
      const maxW = pane.clusterW > 0 ? pane.clusterW : w;
      const next = resolveScalpingOrderbookClusterSectionColumnsFromWidth(
        Math.min(Math.max(0, x), maxW),
      );
      if (next === clusterSectionColumnsRef.current) return;
      clusterSectionColumnsRef.current = next;
      setClusterSectionColumns(next);
      scheduleDraw();
    };

    const compressionHitAtPointer = (clientX: number, clientY: number): boolean => {
      if (emptyMessageRef.current || !showTapeMetricsRef.current) return false;
      const { x, y, w, h } = localPoint(clientX, clientY);
      return resolveScalpingOrderbookCompressionControlHit({
        x,
        y,
        width: w,
        height: h,
        showClusterColumns: showClustersRef.current,
        clusterColumnCount: layoutClusterColumnCount(),
        showOrderRail: layoutShowsOrderRail(),
        showPositionBar: hasPositionBar(),
      });
    };

    const chartHitAtPointer = (clientX: number, clientY: number): boolean => {
      if (emptyMessageRef.current || !showTapeMetricsRef.current) return false;
      if (!onEmbeddedChartOpenChangeRef.current) return false;
      const { x, y, w, h } = localPoint(clientX, clientY);
      return resolveScalpingOrderbookChartControlHit({
        x,
        y,
        width: w,
        height: h,
        showClusterColumns: showClustersRef.current,
        clusterColumnCount: layoutClusterColumnCount(),
        showOrderRail: layoutShowsOrderRail(),
        showPositionBar: hasPositionBar(),
      });
    };

    const cumulativeHitAtPointer = (clientX: number, clientY: number): boolean => {
      if (emptyMessageRef.current || !showTapeMetricsRef.current) return false;
      if (!onBookCumulativeVolumesChangeRef.current) return false;
      const { x, y, w, h } = localPoint(clientX, clientY);
      return resolveScalpingOrderbookCumulativeControlHit({
        x,
        y,
        width: w,
        height: h,
        showClusterColumns: showClustersRef.current,
        clusterColumnCount: layoutClusterColumnCount(),
        showOrderRail: layoutShowsOrderRail(),
        showPositionBar: hasPositionBar(),
      });
    };

    const positionQtyHitAtPointer = (clientX: number, clientY: number): boolean => {
      if (emptyMessageRef.current || !hasPositionBar()) return false;
      const { x, y, w, h } = localPoint(clientX, clientY);
      return resolveScalpingOrderbookPositionQtyHit({
        x,
        y,
        width: w,
        height: h,
        showClusterColumns: showClustersRef.current,
        clusterColumnCount: layoutClusterColumnCount(),
        showOrderRail: layoutShowsOrderRail(),
        showPositionBar: true,
      });
    };

    const hitAtPointer = (clientX: number, clientY: number): ScalpingOrderbookPriceHit | null => {
      if (emptyMessageRef.current) return null;
      const { x, y, w, h } = localPoint(clientX, clientY);
      return resolveScalpingOrderbookPriceAtPoint({
        x,
        y,
        width: w,
        height: h,
        book: bookRef.current,
        centerPrice: viewCenterRef.current,
        priceTick: resolveEffectiveTick(),
        bookVolumeUnit: bookVolumeUnitRef.current,
        showClusterColumns: showClustersRef.current,
        clusterColumnCount: layoutClusterColumnCount(),
        showOrderRail: layoutShowsOrderRail(),
        showPositionBar: hasPositionBar(),
      });
    };

    const cancelAtPointer = (clientX: number, clientY: number) => {
      const orders = workingOrdersRef.current;
      if (!orders?.length || emptyMessageRef.current) return null;
      const { x, y, w, h } = localPoint(clientX, clientY);
      return resolveScalpingOrderbookOrderCancelAtPoint({
        x,
        y,
        width: w,
        height: h,
        book: bookRef.current,
        centerPrice: viewCenterRef.current,
        priceTick: resolveEffectiveTick(),
        bookVolumeUnit: bookVolumeUnitRef.current,
        showClusterColumns: showClustersRef.current,
        clusterColumnCount: layoutClusterColumnCount(),
        showPositionBar: hasPositionBar(),
        workingOrders: orders,
      });
    };

    const syncSize = () => {
      const rect = wrap.getBoundingClientRect();
      sizeRef.current = syncScalpingOrderbookCanvasSize(canvas, rect.width, rect.height);
      const glCanvas = glCanvasRef.current;
      if (glCanvas) {
        syncScalpingOrderbookCanvasSize(glCanvas, rect.width, rect.height);
      }
      keepBboVisible();
      scheduleDraw();
    };

    const onWheel = (e: WheelEvent) => {
      if (emptyMessageRef.current) return;
      e.preventDefault();
      if (stopWheelPropagationRef.current) e.stopPropagation();
      cancelRecenterAnim();

      // Над зоной кластеров — горизонтальный зум свечей (ширину секции не трогаем).
      if (showClustersRef.current) {
        const { x, y, w, h } = localPoint(e.clientX, e.clientY);
        const overClusters = resolveScalpingOrderbookClusterPaneHit({
          x,
          y,
          width: w,
          height: h,
          showClusterColumns: true,
          clusterColumnCount: layoutClusterColumnCount(),
          showOrderRail: layoutShowsOrderRail(),
          showPositionBar: hasPositionBar(),
        });
        if (overClusters) {
          const dir = e.deltaY < 0 ? -1 : e.deltaY > 0 ? 1 : 0;
          if (dir === 0) return;
          const current = clusterVisibleColumnsRef.current;
          const next = stepScalpingOrderbookClusterVisibleColumns(current, dir);
          if (next !== current) {
            clusterVisibleColumnsRef.current = next;
            setClusterVisibleColumns(next);
            scheduleDraw();
          }
          return;
        }
      }

      const bookNow = bookRef.current;
      const tick = resolveEffectiveTick();
      if (tick == null) return;
      const autoCenter = resolveScalpingOrderbookAutoCenter(bookNow, clustersRef.current);
      const base = viewCenterRef.current ?? autoCenter;
      if (base == null || !(base > 0)) return;
      const steps = Math.sign(e.deltaY) * Math.max(1, Math.round(Math.abs(e.deltaY) / 48));
      if (steps === 0) return;
      const next = roundScalpingOrderbookPriceToTick(base - steps * tick, tick);
      if (!(next > 0)) return;
      viewCenterRef.current = next;
      if (priceInteractEnabled()) {
        const hovered = hitAtPointer(e.clientX, e.clientY);
        hoverPriceRef.current = hovered?.price ?? null;
        wrap.style.cursor = hovered != null ? 'pointer' : 'default';
      }
      scheduleDraw();
    };

    const syncModifierHints = () => {
      const over = pointerOverRef.current;
      const showStop = over && vKeyHeldRef.current;
      if (showStop !== stopOrderHintShownRef.current) {
        stopOrderHintShownRef.current = showStop;
        onStopOrderHintChangeRef.current?.(showStop);
      }
      const showClose = over && altKeyHeldRef.current;
      if (showClose !== closePositionHintShownRef.current) {
        closePositionHintShownRef.current = showClose;
        onClosePositionHintChangeRef.current?.(showClose);
      }
      // Приоритет плашек: V > Alt > K > L
      let levelMode: 'level' | 'signal' | null = null;
      if (over && !showStop && !showClose) {
        if (kKeyHeldRef.current) levelMode = 'signal';
        else if (lKeyHeldRef.current) levelMode = 'level';
      }
      if (levelMode !== priceLevelModeShownRef.current) {
        priceLevelModeShownRef.current = levelMode;
        onPriceLevelModeChangeRef.current?.(levelMode);
      }
    };

    const onPointerEnter = () => {
      pointerOverRef.current = true;
      /** Вернулись во время анимации — остаёмся на текущем кадре. */
      cancelRecenterAnim();
      lockViewCenterIfNeeded();
      syncModifierHints();
    };

    const onPointerLeave = () => {
      pointerOverRef.current = false;
      if (clusterResizeDragRef.current) return;
      hoverPriceRef.current = null;
      hoverCompressionRef.current = false;
      hoverChartRef.current = false;
      hoverCumulativeRef.current = false;
      hoverPositionQtyRef.current = false;
      wrap.style.cursor = 'default';
      startRecenterToMid();
      scheduleDraw();
      syncModifierHints();
    };

    const endClusterResizeDrag = (e?: PointerEvent) => {
      if (!clusterResizeDragRef.current) return;
      clusterResizeDragRef.current = false;
      try {
        if (e && wrap.hasPointerCapture(e.pointerId)) {
          wrap.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      wrap.style.cursor = clusterResizeHitAtPointer(e?.clientX ?? 0, e?.clientY ?? 0)
        ? 'col-resize'
        : 'default';
    };

    const onPointerMove = (e: PointerEvent) => {
      if (emptyMessageRef.current) return;
      if (clusterResizeDragRef.current) {
        e.preventDefault();
        applyClusterSectionWidthFromPointer(e.clientX);
        wrap.style.cursor = 'col-resize';
        return;
      }
      if (clusterResizeHitAtPointer(e.clientX, e.clientY)) {
        hoverPriceRef.current = null;
        hoverCompressionRef.current = false;
        hoverChartRef.current = false;
        hoverCumulativeRef.current = false;
        hoverPositionQtyRef.current = false;
        wrap.style.cursor = 'col-resize';
        return;
      }
      const onChart = chartHitAtPointer(e.clientX, e.clientY);
      if (onChart !== hoverChartRef.current) {
        hoverChartRef.current = onChart;
        if (onChart) hoverPriceRef.current = null;
        scheduleDraw();
      }
      if (onChart) {
        hoverCompressionRef.current = false;
        hoverCumulativeRef.current = false;
        hoverPositionQtyRef.current = false;
        wrap.style.cursor = 'pointer';
        return;
      }
      const onCumulative = cumulativeHitAtPointer(e.clientX, e.clientY);
      if (onCumulative !== hoverCumulativeRef.current) {
        hoverCumulativeRef.current = onCumulative;
        if (onCumulative) hoverPriceRef.current = null;
        scheduleDraw();
      }
      if (onCumulative) {
        hoverCompressionRef.current = false;
        hoverPositionQtyRef.current = false;
        wrap.style.cursor = 'pointer';
        return;
      }
      const onCompression = compressionHitAtPointer(e.clientX, e.clientY);
      if (onCompression !== hoverCompressionRef.current) {
        hoverCompressionRef.current = onCompression;
        if (onCompression) hoverPriceRef.current = null;
        scheduleDraw();
      }
      if (onCompression) {
        hoverPositionQtyRef.current = false;
        wrap.style.cursor = 'pointer';
        return;
      }
      const onPositionQty = positionQtyHitAtPointer(e.clientX, e.clientY);
      if (onPositionQty !== hoverPositionQtyRef.current) {
        hoverPositionQtyRef.current = onPositionQty;
      }
      if (onPositionQty) {
        hoverPriceRef.current = null;
        wrap.style.cursor = 'pointer';
        return;
      }
      if (!priceInteractEnabled()) {
        wrap.style.cursor = 'default';
        return;
      }
      const cancelHit = cancelAtPointer(e.clientX, e.clientY);
      const next = hitAtPointer(e.clientX, e.clientY);
      wrap.style.cursor = cancelHit != null || next != null ? 'pointer' : 'default';
      const nextPrice = next?.price ?? (cancelHit != null ? cancelHit.price : null);
      if (nextPrice === hoverPriceRef.current) return;
      hoverPriceRef.current = nextPrice;
      scheduleDraw();
    };

    const onPointerUp = (e: PointerEvent) => {
      endClusterResizeDrag(e);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (emptyMessageRef.current) return;
      if (e.button !== 0 && e.button !== 2) return;
      // Оверлеи (полоса позиции и т.п.) внутри wrap: нативный listener на wrap
      // срабатывает раньше React stopPropagation на детях.
      if (e.target !== canvasRef.current) return;

      if (e.button === 0 && clusterResizeHitAtPointer(e.clientX, e.clientY)) {
        e.preventDefault();
        clusterResizeDragRef.current = true;
        cancelRecenterAnim();
        try {
          wrap.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        applyClusterSectionWidthFromPointer(e.clientX);
        wrap.style.cursor = 'col-resize';
        return;
      }

      if (chartHitAtPointer(e.clientX, e.clientY) && onEmbeddedChartOpenChangeRef.current) {
        e.preventDefault();
        if (e.button === 0) {
          onEmbeddedChartOpenChangeRef.current(!embeddedChartOpenRef.current);
        }
        return;
      }

      if (cumulativeHitAtPointer(e.clientX, e.clientY) && onBookCumulativeVolumesChangeRef.current) {
        e.preventDefault();
        if (e.button === 0) {
          onBookCumulativeVolumesChangeRef.current(!bookCumulativeVolumesRef.current);
        }
        return;
      }

      if (compressionHitAtPointer(e.clientX, e.clientY) && onBookCompressionChangeRef.current) {
        e.preventDefault();
        const delta: 1 | -1 = e.button === 2 ? -1 : 1;
        const current = normalizeScalpingOrderbookCompression(bookCompressionRef.current);
        const next = stepScalpingOrderbookCompression(current, delta);
        if (next !== current) onBookCompressionChangeRef.current(next);
        return;
      }

      if (e.button === 0 && positionQtyHitAtPointer(e.clientX, e.clientY)) {
        e.preventDefault();
        positionQtyUnitRef.current =
          positionQtyUnitRef.current === 'lots' ? 'notional' : 'lots';
        scheduleDraw();
        return;
      }

      if (!priceInteractEnabled()) return;

      if (e.button === 0) {
        const cancelHit = cancelAtPointer(e.clientX, e.clientY);
        if (cancelHit && onWorkingOrderCancelRef.current) {
          e.preventDefault();
          onWorkingOrderCancelRef.current(cancelHit);
          return;
        }
      }

      const hit = hitAtPointer(e.clientX, e.clientY);
      if (!hit || !(hit.price > 0)) return;
      e.preventDefault();
      const button = e.button === 2 ? 'right' : 'left';
      // L/K: поставить уровень, не лимитку (K важнее L).
      if (button === 'left' && onPlacePriceLevelRef.current) {
        if (kKeyHeldRef.current) {
          onPlacePriceLevelRef.current({ price: hit.price, kind: 'signal' });
          return;
        }
        if (lKeyHeldRef.current) {
          onPlacePriceLevelRef.current({ price: hit.price, kind: 'level' });
          return;
        }
      }
      if (onBookTradeClickRef.current) {
        onBookTradeClickRef.current({
          price: hit.price,
          side: hit.side,
          button,
          altKey: e.altKey,
          vKey: vKeyHeldRef.current,
        });
        return;
      }
      if (button === 'left') {
        onPricePickRef.current?.(hit.price);
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (emptyMessageRef.current) return;
      if (e.target !== canvasRef.current) return;
      if (chartHitAtPointer(e.clientX, e.clientY) || compressionHitAtPointer(e.clientX, e.clientY)) {
        e.preventDefault();
        return;
      }
      if (showClustersRef.current) {
        const { x, y, w, h } = localPoint(e.clientX, e.clientY);
        const overClusters = resolveScalpingOrderbookClusterPaneHit({
          x,
          y,
          width: w,
          height: h,
          showClusterColumns: true,
          clusterColumnCount: layoutClusterColumnCount(),
          showOrderRail: layoutShowsOrderRail(),
          showPositionBar: hasPositionBar(),
        });
        if (overClusters) {
          e.preventDefault();
          e.stopPropagation();
          setClusterTfMenu({ x, y });
          return;
        }
      }
      if (!onBookTradeClickRef.current) return;
      if (cancelAtPointer(e.clientX, e.clientY)) {
        e.preventDefault();
        return;
      }
      const hit = hitAtPointer(e.clientX, e.clientY);
      if (!hit) return;
      e.preventDefault();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyV') {
        if (!isScalpingOrderbookEditableKeyTarget(e.target)) {
          vKeyHeldRef.current = true;
          syncModifierHints();
        }
        return;
      }
      if (e.code === 'AltLeft' || e.code === 'AltRight') {
        if (!isScalpingOrderbookEditableKeyTarget(e.target)) {
          altKeyHeldRef.current = true;
          syncModifierHints();
        }
        return;
      }
      if (e.code === 'KeyL') {
        if (!isScalpingOrderbookEditableKeyTarget(e.target)) {
          lKeyHeldRef.current = true;
          syncModifierHints();
        }
        return;
      }
      if (e.code === 'KeyK') {
        if (!isScalpingOrderbookEditableKeyTarget(e.target)) {
          kKeyHeldRef.current = true;
          syncModifierHints();
        }
        return;
      }
      if (!pointerOverRef.current || emptyMessageRef.current) return;
      if (e.code === 'ShiftLeft') {
        // Recenter после ручного скролла: даже если фокус в поиске/инпуте на странице.
        e.preventDefault();
        recenterToBboRef.current();
        return;
      }
      if (isScalpingOrderbookEditableKeyTarget(e.target)) return;
      if (e.code === 'Space') {
        if (!onCancelAllWorkingOrdersRef.current) return;
        e.preventDefault();
        onCancelAllWorkingOrdersRef.current();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyV') {
        vKeyHeldRef.current = false;
        syncModifierHints();
        return;
      }
      if (e.code === 'AltLeft' || e.code === 'AltRight') {
        altKeyHeldRef.current = false;
        syncModifierHints();
        return;
      }
      if (e.code === 'KeyL') {
        lKeyHeldRef.current = false;
        syncModifierHints();
        return;
      }
      if (e.code === 'KeyK') {
        kKeyHeldRef.current = false;
        syncModifierHints();
      }
    };

    const onWindowBlur = () => {
      vKeyHeldRef.current = false;
      altKeyHeldRef.current = false;
      lKeyHeldRef.current = false;
      kKeyHeldRef.current = false;
      syncModifierHints();
    };

    syncSize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
    ro?.observe(wrap);
    wrap.addEventListener('wheel', onWheel, { passive: false });
    wrap.addEventListener('pointerenter', onPointerEnter);
    wrap.addEventListener('pointerleave', onPointerLeave);
    wrap.addEventListener('pointermove', onPointerMove);
    wrap.addEventListener('pointerdown', onPointerDown);
    wrap.addEventListener('pointerup', onPointerUp);
    wrap.addEventListener('pointercancel', onPointerUp);
    wrap.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      ro?.disconnect();
      wrap.removeEventListener('wheel', onWheel);
      wrap.removeEventListener('pointerenter', onPointerEnter);
      wrap.removeEventListener('pointerleave', onPointerLeave);
      wrap.removeEventListener('pointermove', onPointerMove);
      wrap.removeEventListener('pointerdown', onPointerDown);
      wrap.removeEventListener('pointerup', onPointerUp);
      wrap.removeEventListener('pointercancel', onPointerUp);
      wrap.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      clusterResizeDragRef.current = false;
      pointerOverRef.current = false;
      hoverPriceRef.current = null;
      hoverCompressionRef.current = false;
      hoverChartRef.current = false;
      hoverCumulativeRef.current = false;
      hoverPositionQtyRef.current = false;
      vKeyHeldRef.current = false;
      altKeyHeldRef.current = false;
      lKeyHeldRef.current = false;
      kKeyHeldRef.current = false;
      if (stopOrderHintShownRef.current) {
        stopOrderHintShownRef.current = false;
        onStopOrderHintChangeRef.current?.(false);
      }
      if (closePositionHintShownRef.current) {
        closePositionHintShownRef.current = false;
        onClosePositionHintChangeRef.current?.(false);
      }
      if (priceLevelModeShownRef.current != null) {
        priceLevelModeShownRef.current = null;
        onPriceLevelModeChangeRef.current?.(null);
      }
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      cancelScalpingOrderbookSharedPaint(sharedPaintIdRef.current);
      destroyWebGlRenderer();
    };
  }, []);

  useEffect(
    () =>
      subscribeScalpingOrderbookSharedPaint((enabled) => {
        if (enabled) {
          if (rafRef.current) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = 0;
          }
        } else {
          cancelScalpingOrderbookSharedPaint(sharedPaintIdRef.current);
        }
        scheduleDraw();
      }),
    [],
  );

  useEffect(() => {
    if (!useWebGl) {
      destroyWebGlRenderer();
      webGlFailedRef.current = false;
    }
    scheduleDraw();
  }, [useWebGl]);

  useEffect(() => {
    clusterCacheRef.current = null;
    scheduleDraw();
  }, [clusterBucketMsProp]);

  useEffect(() => {
    if (!clusterTfMenu) return;
    const close = () => setClusterTfMenu(null);
    const onPointerDown = (e: PointerEvent) => {
      const menu = clusterTfMenuRef.current;
      if (menu && e.target instanceof Node && menu.contains(e.target)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') close();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [clusterTfMenu]);

  const onPickClusterTf = (bucketMs: number) => {
    const next = normalizeScalpingOrderbookClusterBucketMs(bucketMs);
    setClusterTfMenu(null);
    if (next === clusterBucketMsRef.current) return;
    clusterBucketMsRef.current = next;
    clusterCacheRef.current = null;
    onClusterBucketMsChangeRef.current?.(next);
    scheduleDraw();
  };

  const showEmptyOverlay = Boolean(emptyMessage);
  const showLoadingOverlay = Boolean(loadingMessage) && !hasBook && !emptyMessage;
  /** Нет снимка книги: тот же оверлей, что empty (текст больше не на canvas). */
  const showNoBookOverlay = !hasBook && !emptyMessage && !loadingMessage;
  const showGlLayer = useWebGl && !webGlFailedRef.current;
  const shellState: ScalpingOrderbookShellState = {
    hasBook,
    showClusterColumns,
    clusterVisibleColumns,
    clusterSectionColumns,
    /** Как в drawScalpingOrderbookWidget: рельс, если передан массив ордеров. */
    showOrderRail: showOrderRail || workingOrders !== undefined,
  };

  return (
    <ScalpingOrderbookShellContext.Provider value={shellState}>
      <div
        ref={wrapRef}
        className={cn('relative min-h-0 min-w-0 overflow-hidden', className)}
      >
        {showGlLayer ? (
          /** Под 2D: непрозрачная геометрия на GPU; текст/обводки — в canvas выше. */
          <canvas ref={glCanvasRef} className="pointer-events-none absolute inset-0 block h-full w-full" />
        ) : null}
        <canvas
          ref={canvasRef}
          className={cn('block h-full w-full', showGlLayer && 'absolute inset-0')}
        />
        {showEmptyOverlay ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 px-3 text-center">
            {emptyIcon}
            <span className="text-xs text-muted-foreground">{emptyMessage}</span>
          </div>
        ) : null}
        {showNoBookOverlay ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 px-3 text-center">
            <span className="text-xs text-muted-foreground">{noBookMessage}</span>
          </div>
        ) : null}
        {showLoadingOverlay ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 px-3 text-center">
            <Spinner className="size-5 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">{loadingMessage}</span>
          </div>
        ) : null}
        {clusterTfMenu ? (
          <div
            ref={clusterTfMenuRef}
            className="absolute z-50 min-w-[120px] rounded-md border border-border bg-popover p-1 shadow-md"
            style={{ left: clusterTfMenu.x, top: clusterTfMenu.y }}
            role="menu"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              ТФ кластера
            </div>
            {SCALPING_ORDERBOOK_CLUSTER_TF_OPTIONS.map((option) => {
              const selected = option.bucketMs === clusterBucketMsRef.current;
              return (
                <button
                  key={option.bucketMs}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className={cn(
                    'flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground',
                    selected && 'bg-accent/60 font-medium',
                  )}
                  onClick={() => onPickClusterTf(option.bucketMs)}
                >
                  <span>{option.label}</span>
                  {selected ? <span className="text-xs text-muted-foreground">✓</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}
        {children}
      </div>
    </ScalpingOrderbookShellContext.Provider>
  );
});
