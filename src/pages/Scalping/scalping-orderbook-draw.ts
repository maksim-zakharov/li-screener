// @ts-nocheck
import type {
  ScalpingOrderbookBook,
  ScalpingOrderbookLevel,
  ScalpingOrderbookTrade,
  ScalpingOrderbookTradeCluster,
  ScalpingOrderbookTradeSide,
} from './scalping-orderbook-types';
import {
  buildScalpingOrderbookClusterColumns,
  resolveScalpingOrderbookClusterSectionWidth,
  resolveScalpingOrderbookClusterVisibleColumns,
  SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS,
  SCALPING_ORDERBOOK_CLUSTER_CANDLE_STRIP_W,
  SCALPING_ORDERBOOK_CLUSTER_DEFAULT_COLUMNS,
  SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
  SCALPING_ORDERBOOK_CLUSTER_FOOTER_H,
  normalizeScalpingOrderbookClusterVisibleColumns,
  type ScalpingOrderbookClusterColumn,
} from './scalping-orderbook-clusters';

/** Полуширина хитбокса drag-ресайза правого края зоны кластеров, px. */
export const SCALPING_ORDERBOOK_CLUSTER_RESIZE_HIT_PX = 5;
import { TW_CHART_THEME_COLORS, withAlpha } from '../../components/tw-chart-theme';
import { resolveOrderbookSideColors } from './orderbook-side-colors';
import { readCssVar } from '../../lib/css-color';
import {
  computeScalpingOrderbookVolumeRates,
  SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC,
  SCALPING_ORDERBOOK_TAPE_METRICS_H,
} from './scalping-orderbook-volume-rates';
import type { ScalpingOrderbookGeometrySink } from './scalping-orderbook-webgl';
import { SCALPING_PRINT_AGGREGATE_MS } from './scalping-print-aggregate-ms';

/** Сжатие лестницы по умолчанию (×1). */
export const SCALPING_ORDERBOOK_DEFAULT_COMPRESSION = 1;
/** Мин. сжатие. */
export const SCALPING_ORDERBOOK_COMPRESSION_MIN = 1;
/** Макс. сжатие. */
export const SCALPING_ORDERBOOK_COMPRESSION_MAX = 10;
/** Размер кнопки настроек в шапке «Ср. объём» (px). */
export const SCALPING_ORDERBOOK_SETTINGS_BTN_PX = 24;
/** Отступ справа в метриках ленты под кнопку настроек. */
export const SCALPING_ORDERBOOK_SETTINGS_RIGHT_PAD = SCALPING_ORDERBOOK_SETTINGS_BTN_PX + 4;

/** Слабая сетка ленты принтов: каждые N пунктов (minstep). */
const SCALPING_ORDERBOOK_TAPE_GRID_MINOR_POINTS = 10;
/** Жирная сетка ленты принтов: каждые N пунктов (minstep). */
const SCALPING_ORDERBOOK_TAPE_GRID_MAJOR_POINTS = 50;

/**
 * Нормализует сжатие стакана (целое 1…10).
 */
export function normalizeScalpingOrderbookCompression(
  raw: unknown,
  fallback: number = SCALPING_ORDERBOOK_DEFAULT_COMPRESSION,
): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(
    SCALPING_ORDERBOOK_COMPRESSION_MAX,
    Math.max(SCALPING_ORDERBOOK_COMPRESSION_MIN, Math.round(n)),
  );
}

/**
 * Шаг сжатия (+1 / −1) с клампом.
 */
export function stepScalpingOrderbookCompression(current: number, delta: 1 | -1): number {
  return normalizeScalpingOrderbookCompression(current + delta);
}

/** Окно агрегации сделок в шарик, мс (= {@link SCALPING_PRINT_AGGREGATE_MS}). */
export const SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS = SCALPING_PRINT_AGGREGATE_MS;

/**
 * Радиусы шарика ленты: rx по тексту; ry тянется до high/low кластера (овал на свипе).
 * Одна цена → круг (ry = rx).
 */
export function resolveScalpingOrderbookTapeBubbleRadii(opts: {
  /** Ширина подписи объёма, px */
  textW: number;
  /** Кегль подписи, px */
  fontSizePx: number;
  /** Внутренний отступ от глифа до обводки, px */
  padInside?: number;
  /** Y центра (VWAP / mid), px */
  centerY: number;
  /** Y строки minPrice, px (null — вне лестницы) */
  minPriceY: number | null;
  /** Y строки maxPrice, px (null — вне лестницы) */
  maxPriceY: number | null;
}): { rx: number; ry: number } {
  const pad = opts.padInside ?? 1.5;
  const rx = Math.hypot(opts.textW / 2, opts.fontSizePx / 2) + pad;
  let ry = rx;
  const spanCandidates: number[] = [];
  if (opts.minPriceY != null && Number.isFinite(opts.minPriceY)) {
    spanCandidates.push(Math.abs(opts.centerY - opts.minPriceY));
  }
  if (opts.maxPriceY != null && Number.isFinite(opts.maxPriceY)) {
    spanCandidates.push(Math.abs(opts.centerY - opts.maxPriceY));
  }
  if (spanCandidates.length > 0) {
    ry = Math.max(rx, ...spanCandidates);
  }
  return { rx, ry };
}

/**
 * Длительность плавной отрисовки ленты и стакана, мс.
 * Не throttle данных — lerp визуала к новому снимку.
 */
export const SCALPING_ORDERBOOK_SMOOTH_MS = 50;

/** @deprecated используйте {@link SCALPING_ORDERBOOK_SMOOTH_MS} */
export const SCALPING_ORDERBOOK_TAPE_SHIFT_MS = SCALPING_ORDERBOOK_SMOOTH_MS;

/** Состояние анимации позиций шариков ленты (на экземпляр canvas). */
export interface ScalpingOrderbookTapeAnimState {
  /** Текущие визуальные координаты по ключу кластера */
  positions: Map<string, { x: number; cy: number }>;
  /** Активные переходы к целевым координатам раскладки */
  transitions: Map<
    string,
    {
      fromX: number;
      toX: number;
      fromCy: number;
      toCy: number;
      startMs: number;
    }
  >;
}

/**
 * Состояние анимации объёмов уровней стакана (на экземпляр canvas).
 */
export interface ScalpingOrderbookBookAnimState {
  /** Текущий визуальный объём по ключу цены */
  qtys: Map<string, number>;
  /** Переходы объёма к целевому */
  transitions: Map<string, { from: number; to: number; startMs: number }>;
}

/**
 * Пустое состояние анимации ленты.
 */
export function createScalpingOrderbookTapeAnimState(): ScalpingOrderbookTapeAnimState {
  return { positions: new Map(), transitions: new Map() };
}

/**
 * Пустое состояние анимации объёмов стакана.
 */
export function createScalpingOrderbookBookAnimState(): ScalpingOrderbookBookAnimState {
  return { qtys: new Map(), transitions: new Map() };
}

/**
 * Кэш dirty-redraw: строки стакана + лента + кластеры/футер.
 * Не перерисовывать панель, если отпечаток тот же.
 */
export interface ScalpingOrderbookBookDrawCache {
  /** Ключ раскладки (геометрия/тема/пороги) */
  layoutKey: string;
  /** Подпись цен лестницы — смена → пересчёт ширины колонки цены */
  priceSig: string;
  /** Закэшированная ширина колонки цены */
  priceColW: number;
  /** Отпечаток строки по индексу */
  rowKeys: string[];
  /** Отпечаток ленты (grid / bands / bubbles / metrics UI) */
  tapeKey: string;
  /** Отпечаток кластеров + футера */
  clusterKey: string;
  /**
   * Отпечаток sticky-лимиток «за пределами» лестницы.
   * Смена (в т.ч. исчезновение) → полный clearRect, иначе пиксели остаются
   * до скролла при dirty-redraw.
   */
  stickySig: string;
}

/**
 * Пустой кэш dirty-redraw стакана / ленты / футера.
 */
export function createScalpingOrderbookBookDrawCache(): ScalpingOrderbookBookDrawCache {
  return {
    layoutKey: '',
    priceSig: '',
    priceColW: 0,
    rowKeys: [],
    tapeKey: '',
    clusterKey: '',
    stickySig: '',
  };
}

/**
 * Сброс кэша (смена тикера / resize / resetKey).
 */
export function resetScalpingOrderbookBookDrawCache(state: ScalpingOrderbookBookDrawCache): void {
  state.layoutKey = '';
  state.priceSig = '';
  state.priceColW = 0;
  state.rowKeys.length = 0;
  state.tapeKey = '';
  state.clusterKey = '';
  state.stickySig = '';
}

/**
 * Отпечаток ленты: лестница + кластеры сделок + уровни + UI метрик.
 * Без wall-clock — при том же контенте панель можно не чистить.
 */
export function scalpingOrderbookTapeDrawKey(parts: {
  /** Геометрия ленты */
  geometry: string;
  /** Цены лестницы (Y шариков / сетка) */
  priceSig: string;
  /** Кластеры ленты */
  clusters: readonly ScalpingOrderbookTradeCluster[];
  /** Визуальные уровни */
  visualLevelPrices: readonly number[];
  /** Сигнальные уровни */
  signalLevelPrices: readonly number[];
  /** Единица / формат объёма на шариках */
  volumeUnit: string;
  qtyFormat: string;
  /** Шаг сетки ленты */
  gridTick: number;
  /** Метрики: сжатие / TV / hover */
  metricsUi: string;
}): string {
  const clusterSig = parts.clusters
    .map((c) =>
      [
        c.timeMs,
        c.side,
        Math.round(c.qty * 1000) / 1000,
        Math.round(c.quoteQty * 1000) / 1000,
        c.minPrice,
        c.maxPrice,
      ].join(':'),
    )
    .join(',');
  return [
    parts.geometry,
    parts.priceSig,
    clusterSig,
    parts.visualLevelPrices.join(','),
    parts.signalLevelPrices.join(','),
    parts.volumeUnit,
    parts.qtyFormat,
    parts.gridTick,
    parts.metricsUi,
  ].join('|');
}

/**
 * Отпечаток кластеров footprint + футера колонок.
 */
export function scalpingOrderbookClusterDrawKey(parts: {
  /** Геометрия секции */
  geometry: string;
  /** Цены лестницы */
  priceSig: string;
  /** Шаг цены */
  tick: number;
  /** ТФ бакета */
  bucketMs: number;
  /** Видимые колонки */
  columns: readonly ScalpingOrderbookClusterColumn[];
  /** Подсветки строк */
  icebergPrices: readonly number[];
  densityPrices: readonly number[];
  visualLevelPrices: readonly number[];
  signalLevelPrices: readonly number[];
  qtyFormat: string;
}): string {
  const colSig = parts.columns
    .map((col) => {
      const cells: string[] = [];
      for (const [tickKey, cell] of col.cells) {
        cells.push(
          `${tickKey}:${Math.round(cell.buyQty * 1000) / 1000}:${Math.round(cell.sellQty * 1000) / 1000}`,
        );
      }
      cells.sort();
      return [
        col.bucketStartMs,
        Math.round(col.totalBuy * 1000) / 1000,
        Math.round(col.totalSell * 1000) / 1000,
        col.open,
        col.close,
        col.high,
        col.low,
        cells.join(','),
      ].join(';');
    })
    .join('/');
  return [
    parts.geometry,
    parts.priceSig,
    parts.tick,
    parts.bucketMs,
    colSig,
    parts.icebergPrices.join(','),
    parts.densityPrices.join(','),
    parts.visualLevelPrices.join(','),
    parts.signalLevelPrices.join(','),
    parts.qtyFormat,
  ].join('|');
}

/**
 * Отпечаток строки лестницы для dirty-redraw (цена, объём, полоса, флаги).
 */
export function scalpingOrderbookBookRowDrawKey(parts: {
  /** Цена */
  price: number;
  /** Объём подписи */
  qty: number;
  /** Объём полосы (lerp) */
  barQty: number;
  /** Сторона */
  side: ScalpingOrderbookLadderSide;
  /** Best */
  isBest: boolean;
  /** Айсберг */
  isIceberg: boolean;
  /** Плотность */
  isDensity: boolean;
  /** Визуальный уровень L */
  isVisualLevel: boolean;
  /** Сигнальный уровень K */
  isSignalLevel: boolean;
  /** PnL тон */
  positionTone: 'profit' | 'loss' | null;
  /** Hover */
  isHover: boolean;
  /** Id рабочей заявки */
  orderId: string;
  /** Qty заявки */
  orderQty: number;
  /** Y строки */
  y: number;
  /** Высота строки */
  h: number;
}): string {
  const qty = Math.round(parts.qty * 1000) / 1000;
  const barQty = Math.round(parts.barQty * 1000) / 1000;
  return [
    parts.price,
    qty,
    barQty,
    parts.side,
    parts.isBest ? 1 : 0,
    parts.isIceberg ? 1 : 0,
    parts.isDensity ? 1 : 0,
    parts.isVisualLevel ? 1 : 0,
    parts.isSignalLevel ? 1 : 0,
    parts.positionTone ?? '',
    parts.isHover ? 1 : 0,
    parts.orderId,
    parts.orderQty,
    Math.round(parts.y),
    Math.round(parts.h),
  ].join('|');
}

/**
 * Сброс анимации ленты (смена тикера / resetKey).
 */
export function resetScalpingOrderbookTapeAnimState(state: ScalpingOrderbookTapeAnimState): void {
  state.positions.clear();
  state.transitions.clear();
}

/**
 * Сброс анимации объёмов стакана.
 */
export function resetScalpingOrderbookBookAnimState(state: ScalpingOrderbookBookAnimState): void {
  state.qtys.clear();
  state.transitions.clear();
}

/**
 * Ключ кластера для трекинга позиции на ленте.
 */
function scalpingOrderbookTapeClusterKey(c: ScalpingOrderbookTradeCluster): string {
  return `${c.timeMs}|${c.side}|${c.minPrice}|${c.maxPrice}`;
}

/**
 * Ключ уровня лестницы для анимации объёма.
 */
function scalpingOrderbookBookLevelKey(price: number): string {
  return Number.isFinite(price) ? price.toFixed(10) : '';
}

/**
 * Ease-out quad для плавной отрисовки ленты/стакана.
 */
function easeScalpingOrderbookSmooth(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - (1 - x) * (1 - x);
}

/**
 * Лerp объёма уровня к целевому за {@link SCALPING_ORDERBOOK_SMOOTH_MS}.
 * @returns визуальный qty и флаг «ещё анимируется»
 */
function resolveScalpingOrderbookAnimatedQty(
  state: ScalpingOrderbookBookAnimState,
  price: number,
  targetQty: number,
  frameNow: number,
): { qty: number; animating: boolean } {
  const key = scalpingOrderbookBookLevelKey(price);
  if (!key) return { qty: targetQty > 0 ? targetQty : 0, animating: false };
  const target = Number.isFinite(targetQty) && targetQty > 0 ? targetQty : 0;
  const moveEps = 1e-9;
  let tr = state.transitions.get(key);
  const prev = state.qtys.get(key);

  if (tr && Math.abs(tr.to - target) > moveEps) {
    const p = easeScalpingOrderbookSmooth((frameNow - tr.startMs) / SCALPING_ORDERBOOK_SMOOTH_MS);
    const cur = tr.from + (tr.to - tr.from) * p;
    tr = { from: cur, to: target, startMs: frameNow };
    state.transitions.set(key, tr);
  } else if (!tr && prev != null && Math.abs(prev - target) > moveEps) {
    tr = { from: prev, to: target, startMs: frameNow };
    state.transitions.set(key, tr);
  } else if (!tr && prev == null) {
    state.qtys.set(key, target);
    return { qty: target, animating: false };
  }

  let qty = target;
  let animating = false;
  if (tr) {
    const t = (frameNow - tr.startMs) / SCALPING_ORDERBOOK_SMOOTH_MS;
    if (t >= 1) {
      qty = tr.to;
      state.transitions.delete(key);
    } else {
      qty = tr.from + (tr.to - tr.from) * easeScalpingOrderbookSmooth(t);
      animating = true;
    }
  }
  state.qtys.set(key, qty);
  return { qty, animating };
}

/** Макс. кластеров в памяти; с экрана уходят только те, что вытеснены влево новыми. */
export const SCALPING_ORDERBOOK_MAX_CLUSTERS = 80;

/** Сколько уровней ask/bid рисовать (каждая сторона). */
export const SCALPING_ORDERBOOK_VISIBLE_LEVELS = 24;

/**
 * Целевая высота строки стакана (px) — как CScalp (~13–14px на уровень).
 * Меньше 12 — слишком плотно относительно эталона.
 */
export const SCALPING_ORDERBOOK_ROW_HEIGHT = 13;

/**
 * Синхронизирует backing-store canvas с CSS-размером без субпиксельного замыливания.
 */
export function syncScalpingOrderbookCanvasSize(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): { /** CSS-ширина */ w: number; /** CSS-высота */ h: number; /** devicePixelRatio */ dpr: number } {
  const w = Math.max(1, Math.round(cssWidth));
  const h = Math.max(1, Math.round(cssHeight));
  const dprRaw = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const dpr = Math.min(3, Math.max(1, dprRaw));
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== bw) canvas.width = bw;
  if (canvas.height !== bh) canvas.height = bh;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  return { w, h, dpr };
}

/**
 * Готовит 2D-контекст стакана: масштаб DPR + без сглаживания.
 */
export function prepareScalpingOrderbookCanvasContext(
  ctx: CanvasRenderingContext2D,
  dpr: number,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
}

/** Раскладка одной строки лестницы. */
interface ScalpingOrderbookRowLayout {
  /** Y верхнего края, px */
  y: number;
  /** Высота строки, px */
  h: number;
}

/**
 * Число строк лестницы по высоте виджета (~13px на строку, как CScalp).
 */
export function resolveScalpingOrderbookRowCount(usableHeight: number): number {
  const usable = Math.max(1, usableHeight);
  return Math.max(8, Math.floor(usable / SCALPING_ORDERBOOK_ROW_HEIGHT));
}

/**
 * Равномерная раскладка строк на всю высоту (без вертикальных зазоров).
 */
export function buildScalpingOrderbookRowLayout(
  headerH: number,
  height: number,
  rowCount: number,
): ScalpingOrderbookRowLayout[] {
  if (rowCount <= 0) return [];
  const baseRowH = Math.floor(Math.max(1, height - headerH) / rowCount);
  const rows: ScalpingOrderbookRowLayout[] = [];
  for (let i = 0; i < rowCount; i++) {
    const y = headerH + i * baseRowH;
    const nextY = i === rowCount - 1 ? height : headerH + (i + 1) * baseRowH;
    rows.push({ y, h: nextY - y });
  }
  return rows;
}

/**
 * Фиксированная ширина секции стакана (px): зона объёма + цена + отступы.
 * При сужении карточки не уменьшается ниже этого (лента сжимается первой).
 * Полоски объёма тянутся на всю оставшуюся ширину после колонки цены.
 */
export const SCALPING_ORDERBOOK_BOOK_WIDTH = 104;

/**
 * Ширина колонки qty в рельсе лимитки (px).
 * Текст qty прижат вправо к ✕ — без пустых полей вокруг коротких чисел.
 */
const WORKING_ORDER_RAIL_QTY_W = 16;
/** Ширина зоны ✕ отмены в рельсе (px). */
const WORKING_ORDER_RAIL_CANCEL_W = 11;
/** Зазор между qty и ✕ (px). */
const WORKING_ORDER_RAIL_GAP = 1;
/** Внутренний отступ слева в рельсе (px). */
const WORKING_ORDER_RAIL_PAD = 0;

/**
 * Правый «рельс» лимитки: qty (без плашки) + ✕ отмены (px).
 * Добавляется к ширине стакана, когда переданы workingOrders.
 * Компактно: не отъедать колонку объёмов стакана.
 */
export const SCALPING_ORDERBOOK_ORDER_RAIL_W =
  WORKING_ORDER_RAIL_PAD +
  WORKING_ORDER_RAIL_QTY_W +
  WORKING_ORDER_RAIL_GAP +
  WORKING_ORDER_RAIL_CANCEL_W;

/** Сколько off-screen лимиток показывать sticky у каждого края лестницы. */
export const SCALPING_ORDERBOOK_STICKY_WORKING_ORDERS_MAX = 4;

/**
 * Высота нижней полосы позиции (средняя / лоты / PnL), px.
 * Шрифт полосы — {@link SCALPING_ORDERBOOK_POSITION_BAR_FONT_PX}.
 */
export const SCALPING_ORDERBOOK_POSITION_BAR_H = 28;

/** Размер шрифта полосы позиции (px). */
export const SCALPING_ORDERBOOK_POSITION_BAR_FONT_PX = 17;

/** Маркер рабочей лимитки на лестнице. */
export interface ScalpingOrderbookWorkingOrderMarker {
  /** Цена */
  price: number;
  /** Остаток лотов */
  qty: number;
  /** Сторона заявки */
  side: 'buy' | 'sell';
  /** Id ордера на бирже (для отмены; в реплее не нужен; у драфта — временный) */
  id?: string;
  /**
   * Сырые orderId при агрегате нескольких заявок на одной цене.
   * ✕ / cancel снимает все; `id` тогда — aggregate-ключ.
   */
  memberIds?: readonly string[];
  /**
   * Оптимистичный драфт до ответа биржи (клик по стакану).
   * Рисуется блеклым; ✕ отмены недоступен.
   */
  draft?: boolean;
}

/**
 * Данные нижней полосы открытой позиции (UX как в Quik).
 * Ячейки: средняя цена | лоты | PnL — по ширине секций кластеры / лента / стакан.
 */
export interface ScalpingOrderbookPositionBar {
  /** Средняя цена входа */
  avgPrice: number;
  /**
   * Нетто-лоты: >0 long, <0 short.
   * Шорт рисуется с минусом и красным фоном.
   */
  qty: number;
  /**
   * Нереализованный PnL (число для ячейки; знак задаёт цвет).
   * Обычно рубли или пункты — формат задаёт label.
   */
  pnl: number;
  /** Подпись PnL (если задана — рисуется вместо pnl.toFixed) */
  pnlLabel?: string;
}

/** Минимальная ширина ленты сделок (px). */
export const SCALPING_ORDERBOOK_TAPE_MIN_WIDTH = 56;

/** Порог нотионала (USD) для полной золотой полосы объёма. */
export const SCALPING_ORDERBOOK_VOLUME_GOLD_MAX_USD = 10_000;

/** Порог объёма в лотах для полной золотой полосы (MOEX и др.). */
export const SCALPING_ORDERBOOK_VOLUME_GOLD_MAX_LOTS = 1000;

/** Единица объёма в стакане и ленте: нотионал (деньги) или лоты. */
export type ScalpingOrderbookVolumeUnit = 'notional' | 'lots';

/** Формат числа объёма: compact (1.5K) или точное целое. */
export type ScalpingOrderbookQtyFormat = 'compact' | 'exact';

/** Fallback-тема до чтения CSS (SSR / тесты). */
const SIDE_FALLBACK = resolveOrderbookSideColors(null);
/** Long / TWAP BUY — `var(--success)` */
const DEFAULT_BID = SIDE_FALLBACK.buy;
/** Short / TWAP SELL — `var(--destructive)` */
const DEFAULT_ASK = SIDE_FALLBACK.sell;
/**
 * Стандартный уровень Bybit ≈20% поверх тёмного фона.
 * Не `--*-bg` (13% TWAP) — тот почти не виден в стакане.
 */
const ORDERBOOK_LEVEL_ALPHA = 0.22;
/**
 * Best bid/ask — приглушённый Bybit-DOM (тёмный forest / burgundy), не neon.
 * Обычный уровень 22%; best чуть плотнее, без «кислоты».
 */
const ORDERBOOK_BEST_ALPHA = 0.45;
const DEFAULT_BID_BG = withAlpha(SIDE_FALLBACK.buy, ORDERBOOK_LEVEL_ALPHA);
const DEFAULT_ASK_BG = withAlpha(SIDE_FALLBACK.sell, ORDERBOOK_LEVEL_ALPHA);
const DEFAULT_BID_BEST_BG = withAlpha(SIDE_FALLBACK.buy, ORDERBOOK_BEST_ALPHA);
const DEFAULT_ASK_BEST_BG = withAlpha(SIDE_FALLBACK.sell, ORDERBOOK_BEST_ALPHA);
/** Полная заливка строки с айсбергом (sky) */
const DEFAULT_ICEBERG_BG = 'rgba(14, 165, 233, 0.42)';
/** Визуальный уровень L — янтарный */
const DEFAULT_VISUAL_LEVEL_BG = 'rgba(245, 158, 11, 0.38)';
/** Сигнальный уровень K / alert — сиреневый */
const DEFAULT_SIGNAL_LEVEL_BG = 'rgba(168, 85, 247, 0.40)';
/** Текст даты L в ленте */
const DEFAULT_VISUAL_LEVEL_DATE = 'rgba(251, 191, 36, 0.95)';
/** Текст даты K в ленте */
const DEFAULT_SIGNAL_LEVEL_DATE = 'rgba(192, 132, 252, 0.95)';

/** Уровень цены для подсветки стакана / ленты. */
export interface ScalpingOrderbookLevelMark {
  /** Цена */
  price: number;
  /** Когда поставили, ms — дата в ленте принтов */
  createdAtMs?: number;
}

/**
 * Дата уровня в ленте: `DD.MM.YYYY`.
 */
export function formatScalpingOrderbookLevelDate(createdAtMs: number | null | undefined): string {
  if (createdAtMs == null || !Number.isFinite(createdAtMs) || createdAtMs <= 0) return '';
  const d = new Date(createdAtMs);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/**
 * Цены из marks (для matching / dirty-cache).
 */
export function scalpingOrderbookLevelMarkPrices(
  marks: readonly ScalpingOrderbookLevelMark[] | null | undefined,
): number[] {
  if (!marks?.length) return [];
  const out: number[] = [];
  for (const mark of marks) {
    if (mark && Number.isFinite(mark.price) && mark.price > 0) out.push(mark.price);
  }
  return out;
}
/** Полная заливка строки с плотностью (violet) */
const DEFAULT_DENSITY_BG = 'rgba(139, 92, 246, 0.38)';
/** Подсветка best / позиции — светлая `var(--success-soft)` */
const DEFAULT_POSITION_LONG_BG = SIDE_FALLBACK.buySoft;
/** Подсветка best / позиции short — светлая `var(--destructive-soft)` */
const DEFAULT_POSITION_SHORT_BG = SIDE_FALLBACK.sellSoft;
/** Цвет шарика покупки на ленте — `var(--success-soft)` */
const DEFAULT_TAPE_BUY_BG = SIDE_FALLBACK.buySoft;
/** Цвет шарика продажи на ленте — `var(--destructive-soft)` */
const DEFAULT_TAPE_SELL_BG = SIDE_FALLBACK.sellSoft;
/** Полоса объёма поверх стороны */
const DEFAULT_VOLUME_GOLD = 'rgba(234, 179, 8, 0.55)';
/** Подсветка крупного объёма 1 (оранжевый) */
const DEFAULT_LARGE_VOLUME_1 = 'rgba(249, 115, 22, 0.62)';
/** Подсветка крупного объёма 2 (фиолетовый, как плотность в реплее) */
const DEFAULT_LARGE_VOLUME_2 = 'rgba(139, 92, 246, 0.62)';
const DEFAULT_MP = 'rgba(250, 204, 21, 0.95)';
const DEFAULT_MP_BG = 'rgba(202, 138, 4, 0.55)';
const DEFAULT_FG = 'rgba(250, 250, 250, 0.92)';
const DEFAULT_MUTED = 'rgba(161, 161, 170, 0.9)';
const DEFAULT_PRIMARY = 'hsl(217 91% 60%)';
const DEFAULT_GRID = 'rgba(63, 63, 70, 0.55)';
const DEFAULT_BG = 'rgba(24, 24, 27, 1)';

/** Тема отрисовки. */
export interface ScalpingOrderbookTheme {
  /** Фон (как у карточек — --card) */
  bg: string;
  /** Основной текст */
  fg: string;
  /** Приглушённый текст */
  muted: string;
  /** Акцент (кнопки TV / Σ во включённом состоянии) */
  primary: string;
  /** Линии/сетка */
  grid: string;
  /** Покупка / бид */
  bid: string;
  /** Продажа / аск */
  ask: string;
  /**
   * Фон обычного бида (сегмент цены) — ~22% от `--success` (как Bybit, не TWAP 13%).
   */
  bidBg: string;
  /** Фон обычного аска — ~22% от `--destructive` */
  askBg: string;
  /** Фон лучшего бида — muted green заливка объёма + цены + рельса (~45%) */
  bidBestBg: string;
  /** Фон лучшего аска — muted burgundy заливка объёма + цены + рельса (~45%) */
  askBestBg: string;
  /** Фон строки с айсбергом */
  icebergBg: string;
  /** Фон строки с плотностью */
  densityBg: string;
  /** Фон строки визуального уровня (L) */
  visualLevelBg: string;
  /** Фон строки сигнального уровня (K / alert) */
  signalLevelBg: string;
  /** Фон строк диапазона PnL в плюсе (как лучшая цена) */
  positionLongBg: string;
  /** Фон строк диапазона PnL в минусе (как лучшая цена) */
  positionShortBg: string;
  /** Фон шарика покупки на ленте */
  tapeBuyBg: string;
  /** Фон шарика продажи на ленте */
  tapeSellBg: string;
  /** Золотистая заливка объёма */
  volumeGold: string;
  /** Подсветка крупного объёма 1 */
  largeVolume1: string;
  /** Подсветка крупного объёма 2 */
  largeVolume2: string;
  /** Текст market price (не рисуем) */
  mp: string;
  /** Фон строки market price (не рисуем) */
  mpBg: string;
}

/** Сторона строки лестницы стакана. */
export type ScalpingOrderbookLadderSide = 'ask' | 'bid' | 'empty';

/** Строка непрерывной лестницы цен (DOM). */
export interface ScalpingOrderbookLadderRow {
  /** Цена */
  price: number;
  /** Объём (0 — пустой уровень) */
  qty: number;
  /** Сторона / пусто */
  side: ScalpingOrderbookLadderSide;
  /** Подсветка market price */
  isMp: boolean;
  /** Лучший bid / ask — яркая заливка объёма + цены + рельса лимитки */
  isBest: boolean;
}

/**
 * Собирает тему из computed style контейнера.
 */
export function resolveScalpingOrderbookTheme(el: HTMLElement | null): ScalpingOrderbookTheme {
  const side = resolveOrderbookSideColors(el);
  if (!el || typeof getComputedStyle === 'undefined') {
    return {
      bg: DEFAULT_BG,
      fg: DEFAULT_FG,
      muted: DEFAULT_MUTED,
      primary: DEFAULT_PRIMARY,
      grid: DEFAULT_GRID,
      bid: side.buy,
      ask: side.sell,
      bidBg: withAlpha(side.buy, ORDERBOOK_LEVEL_ALPHA),
      askBg: withAlpha(side.sell, ORDERBOOK_LEVEL_ALPHA),
      bidBestBg: withAlpha(side.buy, ORDERBOOK_BEST_ALPHA) || DEFAULT_BID_BEST_BG,
      askBestBg: withAlpha(side.sell, ORDERBOOK_BEST_ALPHA) || DEFAULT_ASK_BEST_BG,
      icebergBg: DEFAULT_ICEBERG_BG,
      densityBg: DEFAULT_DENSITY_BG,
      visualLevelBg: DEFAULT_VISUAL_LEVEL_BG,
      signalLevelBg: DEFAULT_SIGNAL_LEVEL_BG,
      positionLongBg: side.buySoft,
      positionShortBg: side.sellSoft,
      tapeBuyBg: side.buySoft,
      tapeSellBg: side.sellSoft,
      volumeGold: DEFAULT_VOLUME_GOLD,
      largeVolume1: DEFAULT_LARGE_VOLUME_1,
      largeVolume2: DEFAULT_LARGE_VOLUME_2,
      mp: DEFAULT_MP,
      mpBg: DEFAULT_MP_BG,
    };
  }
  const cs = getComputedStyle(el);
  const pick = (varName: string, fallback: string): string => {
    const v = cs.getPropertyValue(varName).trim();
    if (!v) return fallback;
    // Темы shadcn: #hex, rgb(), hsl(), oklch(), color-mix → computed
    if (
      v.startsWith('#') ||
      v.startsWith('rgb') ||
      v.startsWith('hsl') ||
      v.startsWith('oklch') ||
      v.startsWith('color') ||
      v.startsWith('var(')
    ) {
      return v;
    }
    return fallback;
  };
  return {
    bg: pick('--card', DEFAULT_BG),
    fg: pick('--foreground', DEFAULT_FG),
    muted: pick('--muted-foreground', DEFAULT_MUTED),
    primary: pick('--primary', DEFAULT_PRIMARY),
    grid: pick('--border', DEFAULT_GRID),
    bid: side.buy,
    ask: side.sell,
    bidBg: withAlpha(side.buy, ORDERBOOK_LEVEL_ALPHA),
    askBg: withAlpha(side.sell, ORDERBOOK_LEVEL_ALPHA),
    bidBestBg: withAlpha(side.buy, ORDERBOOK_BEST_ALPHA) || DEFAULT_BID_BEST_BG,
    askBestBg: withAlpha(side.sell, ORDERBOOK_BEST_ALPHA) || DEFAULT_ASK_BEST_BG,
    icebergBg: DEFAULT_ICEBERG_BG,
    densityBg: DEFAULT_DENSITY_BG,
    visualLevelBg: DEFAULT_VISUAL_LEVEL_BG,
    signalLevelBg: DEFAULT_SIGNAL_LEVEL_BG,
    positionLongBg: side.buySoft,
    positionShortBg: side.sellSoft,
    tapeBuyBg: side.buySoft,
    tapeSellBg: side.sellSoft,
    volumeGold: DEFAULT_VOLUME_GOLD,
    largeVolume1: DEFAULT_LARGE_VOLUME_1,
    largeVolume2: DEFAULT_LARGE_VOLUME_2,
    mp: DEFAULT_MP,
    mpBg: DEFAULT_MP_BG,
  };
}

/**
 * Тема стакана для реплея: те же CSS buy/sell, фон/сетка из палитры графика.
 */
export function resolveTradingViewOrderbookTheme(): ScalpingOrderbookTheme {
  const colors = TW_CHART_THEME_COLORS;
  const side = resolveOrderbookSideColors(
    typeof document !== 'undefined' ? document.documentElement : null,
  );
  const cssPrimary =
    typeof document !== 'undefined'
      ? getComputedStyle(document.documentElement).getPropertyValue('--primary').trim()
      : '';
  return {
    bg: colors.background,
    fg: colors.crosshair,
    muted: colors.scaleText,
    primary: cssPrimary || DEFAULT_PRIMARY,
    grid: colors.grid,
    bid: side.buy,
    ask: side.sell,
    bidBg: withAlpha(side.buy, ORDERBOOK_LEVEL_ALPHA),
    askBg: withAlpha(side.sell, ORDERBOOK_LEVEL_ALPHA),
    bidBestBg: withAlpha(side.buy, ORDERBOOK_BEST_ALPHA) || DEFAULT_BID_BEST_BG,
    askBestBg: withAlpha(side.sell, ORDERBOOK_BEST_ALPHA) || DEFAULT_ASK_BEST_BG,
    // Как в css-теме скальперского стакана (не chart primary — он оранжевый).
    icebergBg: DEFAULT_ICEBERG_BG,
    densityBg: withAlpha(colors.separator, 0.45),
    visualLevelBg: DEFAULT_VISUAL_LEVEL_BG,
    signalLevelBg: DEFAULT_SIGNAL_LEVEL_BG,
    positionLongBg: side.buySoft,
    positionShortBg: side.sellSoft,
    tapeBuyBg: side.buySoft,
    tapeSellBg: side.sellSoft,
    volumeGold: withAlpha(colors.primary, 0.6),
    largeVolume1: DEFAULT_LARGE_VOLUME_1,
    largeVolume2: DEFAULT_LARGE_VOLUME_2,
    mp: colors.primary,
    mpBg: withAlpha(colors.primary, 0.55),
  };
}

/** @deprecated используйте {@link resolveTradingViewOrderbookTheme} */
export const resolveReplayTwOrderbookTheme = resolveTradingViewOrderbookTheme;

/**
 * Нотионал в USD: объём из API × цена, округление вниз до целого.
 */
export function scalpingOrderbookNotionalUsd(qty: number, price: number): number {
  if (!(Number.isFinite(qty) && qty > 0 && Number.isFinite(price) && price > 0)) return 0;
  return Math.floor(qty * price);
}

/**
 * Объём для отображения в стакане/ленте: лоты или нотионал.
 */
export function scalpingOrderbookDisplayVolume(
  qty: number,
  price: number,
  unit: ScalpingOrderbookVolumeUnit = 'notional',
): number {
  if (!(Number.isFinite(qty) && qty > 0)) return 0;
  if (unit === 'lots') {
    return Math.floor(qty);
  }
  return scalpingOrderbookNotionalUsd(qty, price);
}

/**
 * Компактный объём (уже целое): 1.2K / 3.4M / 850.
 */
export function formatScalpingOrderbookQty(qty: number): string {
  if (!(Number.isFinite(qty) && qty > 0)) return '';
  const abs = Math.floor(Math.abs(qty));
  if (!(abs > 0)) return '';
  if (abs >= 1_000_000) {
    const n = abs / 1_000_000;
    return `${trimZeros(n >= 10 ? n.toFixed(0) : n.toFixed(1))}M`;
  }
  if (abs >= 1_000) {
    const n = abs / 1_000;
    return `${trimZeros(n >= 10 ? n.toFixed(0) : n.toFixed(1))}K`;
  }
  return String(abs);
}

/**
 * Объём без compact (для кластеров): полное целое число.
 */
export function formatScalpingOrderbookQtyExact(qty: number): string {
  if (!(Number.isFinite(qty) && qty > 0)) return '';
  const abs = Math.floor(Math.abs(qty));
  return abs > 0 ? String(abs) : '';
}

/**
 * Объём по выбранному формату (compact / exact).
 */
export function formatScalpingOrderbookQtyByMode(
  qty: number,
  mode: ScalpingOrderbookQtyFormat = 'compact',
): string {
  return mode === 'exact' ? formatScalpingOrderbookQtyExact(qty) : formatScalpingOrderbookQty(qty);
}

/**
 * Усечение цены до N знаков без округления (вниз для price &gt; 0).
 */
export function truncateScalpingOrderbookPrice(price: number, decimals: number): number {
  if (!(Number.isFinite(price) && price > 0)) return price;
  const dec = Math.max(0, Math.min(12, Math.floor(decimals)));
  const factor = 10 ** dec;
  return Math.floor(price * factor + 1e-8) / factor;
}

/** Кэш Intl-форматтеров цены (ru-RU, разделитель тысяч). */
const scalpingOrderbookPriceFormatters = new Map<number, Intl.NumberFormat>();

/**
 * Intl-форматтер цены с фиксированным числом знаков (ru-RU).
 */
function getScalpingOrderbookPriceFormatter(decimals: number): Intl.NumberFormat {
  let formatter = scalpingOrderbookPriceFormatters.get(decimals);
  if (!formatter) {
    formatter = new Intl.NumberFormat('ru-RU', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      useGrouping: true,
    });
    scalpingOrderbookPriceFormatters.set(decimals, formatter);
  }
  return formatter;
}

/**
 * Цена с фиксированным числом знаков (без округления и без обрезки нулей).
 * ≥1 — Intl ru-RU (разделитель тысяч); &lt;1 с ведущими нулями — `(n)digits` (0.03476 → `(1)3476`).
 */
export function formatScalpingOrderbookPrice(price: number, decimals?: number): string {
  if (!(Number.isFinite(price) && price > 0)) return '—';
  const dec =
    decimals != null && Number.isFinite(decimals) && decimals >= 0
      ? Math.max(0, Math.min(12, Math.floor(decimals)))
      : price >= 1000
        ? 2
        : price >= 1
          ? 4
          : 6;

  const truncated = truncateScalpingOrderbookPrice(price, dec);
  const fixed = truncated.toFixed(dec);

  if (truncated >= 1) {
    return getScalpingOrderbookPriceFormatter(dec).format(truncated);
  }

  const dot = fixed.indexOf('.');
  if (dot < 0) return fixed;
  const frac = fixed.slice(dot + 1);
  let leadingZeros = 0;
  while (leadingZeros < frac.length && frac[leadingZeros] === '0') {
    leadingZeros += 1;
  }
  const significant = frac.slice(leadingZeros);
  if (!(significant.length > 0)) return fixed;
  if (leadingZeros === 0) {
    return `0.${frac}`;
  }
  return `(${leadingZeros})${significant}`;
}

/**
 * Время HH:MM:SS (для тестов/отладки).
 */
export function formatScalpingOrderbookTime(timeMs: number): string {
  if (!(Number.isFinite(timeMs) && timeMs > 0)) return '--:--:--';
  const d = new Date(timeMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * Число знаков после запятой у цены (для шага заполнения).
 */
export function countScalpingOrderbookPriceDecimals(price: number): number {
  if (!Number.isFinite(price)) return 0;
  const s = price.toFixed(10).replace(/0+$/, '').replace(/\.$/, '');
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
}

/**
 * Шаг пустых уровней: единица по знакам цены (100 и 102 → 1; 1.50 и 1.52 → 0.01).
 * Для реального minstep инструмента передавайте priceTick явно.
 */
export function inferScalpingOrderbookFillTick(prices: readonly number[]): number {
  if (!prices.length) return 1;
  let maxDec = 0;
  for (const p of prices) {
    maxDec = Math.max(maxDec, countScalpingOrderbookPriceDecimals(p));
  }
  const tick = 10 ** -maxDec;
  return Number.isFinite(tick) && tick > 0 ? tick : 1;
}

/**
 * Округление цены к шагу тика.
 */
export function roundScalpingOrderbookPriceToTick(price: number, tick: number): number {
  if (!(Number.isFinite(price) && Number.isFinite(tick) && tick > 0)) return price;
  const decimals = Math.min(10, Math.max(countScalpingOrderbookPriceDecimals(tick), countScalpingOrderbookPriceDecimals(price)));
  const rounded = Math.round(price / tick) * tick;
  return Number(rounded.toFixed(decimals));
}

/**
 * Дорисовывает пустые ценовые уровни между пришедшими (и до maxRows от лучшей цены).
 * Ask: от лучшего вверх; bid: от лучшего вниз. Пустые — qty = 0.
 * @deprecated для отрисовки используйте {@link buildScalpingOrderbookLadder}
 */
export function densifyScalpingOrderbookSide(
  levels: readonly ScalpingOrderbookLevel[],
  side: 'bid' | 'ask',
  maxRows: number,
  volumeUnit: ScalpingOrderbookVolumeUnit = 'notional',
): ScalpingOrderbookLevel[] {
  if (!levels.length || maxRows <= 0) return [];
  const sorted =
    side === 'ask'
      ? [...levels].filter((l) => Number.isFinite(l.price)).sort((a, b) => a.price - b.price)
      : [...levels].filter((l) => Number.isFinite(l.price)).sort((a, b) => b.price - a.price);
  if (!sorted.length) return [];

  const tick = inferScalpingOrderbookFillTick(sorted.map((l) => l.price));
  if (!(tick > 0)) return sorted.slice(0, maxRows);

  const qtyByTick = new Map<number, number>();
  for (const l of sorted) {
    const key = Math.round(l.price / tick);
    const volume = scalpingOrderbookDisplayVolume(l.qty, l.price, volumeUnit);
    if (!(volume > 0)) continue;
    qtyByTick.set(key, (qtyByTick.get(key) ?? 0) + volume);
  }

  const bestKey = Math.round(sorted[0].price / tick);
  const out: ScalpingOrderbookLevel[] = [];
  for (let i = 0; i < maxRows; i++) {
    const key = side === 'ask' ? bestKey + i : bestKey - i;
    out.push({
      price: roundScalpingOrderbookPriceToTick(key * tick, tick),
      qty: qtyByTick.get(key) ?? 0,
    });
  }
  return out;
}

/**
 * Market price (последняя сделка) — только справочно; для центра стакана не используем.
 */
export function resolveScalpingOrderbookMpPrice(
  book: ScalpingOrderbookBook | null,
  clusters: readonly ScalpingOrderbookTradeCluster[],
): number | null {
  let latest: ScalpingOrderbookTradeCluster | null = null;
  for (const c of clusters) {
    if (!(c.qty > 0)) continue;
    if (latest == null || c.timeMs > latest.timeMs) latest = c;
  }
  if (latest != null) {
    const mark = latest.qty > 0 && latest.quoteQty > 0 ? latest.quoteQty / latest.qty : (latest.minPrice + latest.maxPrice) / 2;
    if (Number.isFinite(mark) && mark > 0) return mark;
  }
  return resolveScalpingOrderbookSpreadMid(book);
}

/**
 * Best ask (мин. цена ask).
 */
export function resolveScalpingOrderbookBestAsk(book: ScalpingOrderbookBook | null): number | null {
  let best: number | null = null;
  for (const l of book?.asks ?? []) {
    if (!(Number.isFinite(l.price) && l.price > 0)) continue;
    if (best == null || l.price < best) best = l.price;
  }
  return best;
}

/**
 * Best bid (макс. цена bid).
 */
export function resolveScalpingOrderbookBestBid(book: ScalpingOrderbookBook | null): number | null {
  let best: number | null = null;
  for (const l of book?.bids ?? []) {
    if (!(Number.isFinite(l.price) && l.price > 0)) continue;
    if (best == null || l.price > best) best = l.price;
  }
  return best;
}

/**
 * Середина спреда best bid / best ask.
 */
export function resolveScalpingOrderbookSpreadMid(book: ScalpingOrderbookBook | null): number | null {
  const bestAsk = resolveScalpingOrderbookBestAsk(book);
  const bestBid = resolveScalpingOrderbookBestBid(book);
  if (bestAsk != null && bestBid != null) {
    return (bestAsk + bestBid) / 2;
  }
  if (bestAsk != null) return bestAsk;
  if (bestBid != null) return bestBid;
  return null;
}

/**
 * Авто-центр лестницы: строго между best bid и best ask.
 */
export function resolveScalpingOrderbookAutoCenter(
  book: ScalpingOrderbookBook | null,
  _clusters: readonly ScalpingOrderbookTradeCluster[] = [],
): number | null {
  return resolveScalpingOrderbookSpreadMid(book);
}

/**
 * Видимый диапазон ключей тиков лестницы при данном центре (та же формула, что в buildScalpingOrderbookLadder).
 */
export function resolveScalpingOrderbookVisibleTickRange(
  centerPrice: number,
  tick: number,
  rowCount: number,
): { topKey: number; bottomKey: number; centerKey: number } | null {
  if (!(centerPrice > 0 && tick > 0 && rowCount > 0)) return null;
  const centerKey = centerPrice / tick;
  const topKey = Math.round(centerKey + (rowCount - 1) / 2);
  return { centerKey, topKey, bottomKey: topKey - (rowCount - 1) };
}

/**
 * Минимально сдвигает центр лестницы, чтобы best bid и best ask оставались в видимых строках.
 * Не центрирует на mid: сдвигает окно ровно настолько, чтобы BBO оказался у края.
 * Если спред шире окна — mid (иначе оба не влезут).
 */
export function ensureScalpingOrderbookBboVisible(
  book: ScalpingOrderbookBook | null,
  centerPrice: number | null,
  rowCount: number,
  priceTick?: number | null,
): number | null {
  const mid = resolveScalpingOrderbookSpreadMid(book);
  if (mid == null || !(mid > 0) || !(rowCount > 0)) return centerPrice ?? mid;

  const tick = resolveScalpingOrderbookTick(book, priceTick);
  if (tick == null || !(tick > 0)) return centerPrice ?? mid;

  const bestAsk = resolveScalpingOrderbookBestAsk(book);
  const bestBid = resolveScalpingOrderbookBestBid(book);
  const bestAskKey = bestAsk != null ? Math.round(bestAsk / tick) : null;
  const bestBidKey = bestBid != null ? Math.round(bestBid / tick) : null;

  if (bestAskKey == null && bestBidKey == null) return centerPrice ?? mid;

  const windowSpan = rowCount - 1;
  if (
    bestAskKey != null &&
    bestBidKey != null &&
    bestAskKey - bestBidKey > windowSpan
  ) {
    return mid;
  }

  const center = centerPrice != null && Number.isFinite(centerPrice) && centerPrice > 0 ? centerPrice : mid;
  const range = resolveScalpingOrderbookVisibleTickRange(center, tick, rowCount);
  if (range == null) return mid;

  const askOk =
    bestAskKey == null || (bestAskKey >= range.bottomKey && bestAskKey <= range.topKey);
  const bidOk =
    bestBidKey == null || (bestBidKey >= range.bottomKey && bestBidKey <= range.topKey);
  if (askOk && bidOk) return center;

  // Допустимые bottomKey, при которых оба уровня в окне шириной windowSpan
  let minBottom = Number.NEGATIVE_INFINITY;
  let maxBottom = Number.POSITIVE_INFINITY;
  if (bestAskKey != null) {
    // ask у верхнего края → bottom = ask - windowSpan
    minBottom = bestAskKey - windowSpan;
  }
  if (bestBidKey != null) {
    // bid у нижнего края → bottom = bid
    maxBottom = bestBidKey;
  }
  if (bestAskKey != null && bestBidKey == null) {
    maxBottom = bestAskKey;
  }
  if (bestBidKey != null && bestAskKey == null) {
    minBottom = bestBidKey - windowSpan;
  }

  if (!(minBottom <= maxBottom)) {
    return mid;
  }

  const targetBottom = Math.min(maxBottom, Math.max(minBottom, range.bottomKey));
  if (targetBottom === range.bottomKey) return center;

  const half = (rowCount - 1) / 2;
  const newTopKey = targetBottom + windowSpan;
  const newCenterKey = newTopKey - half;
  return newCenterKey * tick;
}

/**
 * Шаг цены стакана по текущим уровням (для скролла).
 */
export function resolveScalpingOrderbookTick(
  book: ScalpingOrderbookBook | null,
  priceTick?: number | null,
): number | null {
  if (priceTick != null && Number.isFinite(priceTick) && priceTick > 0) {
    return priceTick;
  }
  const prices: number[] = [];
  for (const l of book?.asks ?? []) if (Number.isFinite(l.price)) prices.push(l.price);
  for (const l of book?.bids ?? []) if (Number.isFinite(l.price)) prices.push(l.price);
  if (!prices.length) return null;
  const tick = inferScalpingOrderbookFillTick(prices);
  return tick > 0 ? tick : null;
}

/**
 * Шаг лестницы с учётом сжатия: baseTick × compression.
 */
export function resolveScalpingOrderbookCompressedTick(
  book: ScalpingOrderbookBook | null,
  priceTick?: number | null,
  compression: number = SCALPING_ORDERBOOK_DEFAULT_COMPRESSION,
): number | null {
  const base = resolveScalpingOrderbookTick(book, priceTick);
  if (base == null || !(base > 0)) return null;
  const c = normalizeScalpingOrderbookCompression(compression);
  return base * c;
}

/**
 * Кумулятивные объёмы по ключам тика из полного стакана.
 * ask: от лучшего (мин. цена) к худшим; bid: от лучшего (макс. цена) к худшим.
 * Учитывает уровни вне видимого окна лестницы.
 */
export function buildScalpingOrderbookCumulativeQtyByKey(
  qtyByKey: ReadonlyMap<number, number>,
  side: 'ask' | 'bid',
): Map<number, number> {
  const keys = [...qtyByKey.keys()].sort((a, b) => (side === 'ask' ? a - b : b - a));
  const out = new Map<number, number>();
  let sum = 0;
  for (const key of keys) {
    const qty = qtyByKey.get(key) ?? 0;
    if (!(qty > 0)) continue;
    sum += qty;
    out.set(key, sum);
  }
  return out;
}

/**
 * Непрерывная лестница цен (DOM): каждый тик сверху вниз, спред — пустые строки без объёма/цвета.
 * Центрируется вокруг centerPrice (скролл) или market price / середины спреда.
 * @param cumulativeVolumes — qty = сумма по полным данным book от BBO до уровня (не только видимые строки).
 */
export function buildScalpingOrderbookLadder(
  book: ScalpingOrderbookBook | null,
  rowCount: number,
  mpPrice: number | null = null,
  centerPrice: number | null = null,
  volumeUnit: ScalpingOrderbookVolumeUnit = 'notional',
  priceTick?: number | null,
  cumulativeVolumes = false,
): ScalpingOrderbookLadderRow[] {
  if (rowCount <= 0) return [];
  const asks = book?.asks ?? [];
  const bids = book?.bids ?? [];
  /** Шаг тика — только по ценам стакана; mid/center со «лишними» знаками ломают digits (Shift → 4, wheel → 3). */
  const bookPrices: number[] = [];
  for (const l of asks) if (Number.isFinite(l.price)) bookPrices.push(l.price);
  for (const l of bids) if (Number.isFinite(l.price)) bookPrices.push(l.price);
  if (!bookPrices.length && mpPrice != null && Number.isFinite(mpPrice) && mpPrice > 0) {
    bookPrices.push(mpPrice);
  }
  if (!bookPrices.length && centerPrice != null && Number.isFinite(centerPrice) && centerPrice > 0) {
    bookPrices.push(centerPrice);
  }
  if (!bookPrices.length) return [];

  const tick =
    priceTick != null && Number.isFinite(priceTick) && priceTick > 0
      ? priceTick
      : inferScalpingOrderbookFillTick(bookPrices);
  if (!(tick > 0)) return [];

  const askQty = new Map<number, number>();
  for (const l of asks) {
    if (!(Number.isFinite(l.price) && Number.isFinite(l.qty) && l.qty > 0)) continue;
    const key = Math.round(l.price / tick);
    const volume = scalpingOrderbookDisplayVolume(l.qty, l.price, volumeUnit);
    if (!(volume > 0)) continue;
    askQty.set(key, (askQty.get(key) ?? 0) + volume);
  }
  const bidQty = new Map<number, number>();
  for (const l of bids) {
    if (!(Number.isFinite(l.price) && Number.isFinite(l.qty) && l.qty > 0)) continue;
    const key = Math.round(l.price / tick);
    const volume = scalpingOrderbookDisplayVolume(l.qty, l.price, volumeUnit);
    if (!(volume > 0)) continue;
    bidQty.set(key, (bidQty.get(key) ?? 0) + volume);
  }

  const askDisplay = cumulativeVolumes
    ? buildScalpingOrderbookCumulativeQtyByKey(askQty, 'ask')
    : askQty;
  const bidDisplay = cumulativeVolumes
    ? buildScalpingOrderbookCumulativeQtyByKey(bidQty, 'bid')
    : bidQty;

  const bestAsk =
    asks.reduce<number | null>((min, l) => {
      if (!(Number.isFinite(l.price) && l.price > 0)) return min;
      return min == null || l.price < min ? l.price : min;
    }, null);
  const bestBid =
    bids.reduce<number | null>((max, l) => {
      if (!(Number.isFinite(l.price) && l.price > 0)) return max;
      return max == null || l.price > max ? l.price : max;
    }, null);
  const bestAskKey = bestAsk != null ? Math.round(bestAsk / tick) : null;
  const bestBidKey = bestBid != null ? Math.round(bestBid / tick) : null;

  // Центр: ручной скролл, иначе середина спреда (не last trade)
  const spreadMid =
    bestAsk != null && bestBid != null
      ? (bestAsk + bestBid) / 2
      : (bestAsk ?? bestBid ?? bookPrices[0]);
  const center =
    centerPrice != null && Number.isFinite(centerPrice) && centerPrice > 0 ? centerPrice : spreadMid;

  // Дробный centerKey — иначе округление mid до тика смещает окно и обрезает bid или ask
  const centerKey =
    bestAskKey != null && bestBidKey != null && centerPrice == null
      ? (bestAskKey + bestBidKey) / 2
      : center / tick;
  const topKey = Math.round(centerKey + (rowCount - 1) / 2);
  const out: ScalpingOrderbookLadderRow[] = [];
  for (let i = 0; i < rowCount; i++) {
    const key = topKey - i;
    const price = roundScalpingOrderbookPriceToTick(key * tick, tick);
    const aQty = askDisplay.get(key) ?? 0;
    const bQty = bidDisplay.get(key) ?? 0;
    let side: ScalpingOrderbookLadderSide = 'empty';
    let qty = 0;
    if (aQty > 0) {
      side = 'ask';
      qty = aQty;
    } else if (bQty > 0) {
      side = 'bid';
      qty = bQty;
    } else if (bestAskKey != null && bestBidKey != null && key < bestAskKey && key > bestBidKey) {
      side = 'empty';
    } else if (bestAskKey != null && key >= bestAskKey) {
      side = 'empty';
    } else if (bestBidKey != null && key <= bestBidKey) {
      side = 'empty';
    }
    const isBest =
      (side === 'ask' && bestAskKey != null && key === bestAskKey) ||
      (side === 'bid' && bestBidKey != null && key === bestBidKey);
    out.push({
      price,
      qty,
      side,
      isMp: false,
      isBest,
    });
  }
  return out;
}

function clusterKey(
  timeMs: number,
  side: ScalpingOrderbookTradeSide,
  aggregateMs: number,
): string {
  const bucket = Math.floor(timeMs / aggregateMs) * aggregateMs;
  return `${bucket}|${side}`;
}

/**
 * Вмерживает сделки в кластеры по окну aggregateMs.
 * По умолчанию хвост ограничен {@link SCALPING_ORDERBOOK_MAX_CLUSTERS} (лента стакана).
 * `maxClusters <= 0` — без обрезки (нужно для дневных детекторов).
 */
export function mergeScalpingOrderbookTradeClusters(
  prev: readonly ScalpingOrderbookTradeCluster[],
  incoming: readonly ScalpingOrderbookTrade[],
  aggregateMs: number = SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS,
  maxClusters: number = SCALPING_ORDERBOOK_MAX_CLUSTERS,
): ScalpingOrderbookTradeCluster[] {
  /** 0 — без склейки (бакет 1 мс); отрицательное/NaN — дефолт. */
  const windowMs =
    Number.isFinite(aggregateMs) && aggregateMs >= 0
      ? aggregateMs === 0
        ? 1
        : aggregateMs
      : SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS;
  const map = new Map<string, ScalpingOrderbookTradeCluster>();
  let nextOrd = 0;
  for (const c of prev) {
    const firstTimeMs = c.firstTimeMs > 0 ? c.firstTimeMs : c.timeMs;
    const firstOrd =
      c.firstOrd != null && Number.isFinite(c.firstOrd) ? c.firstOrd : nextOrd;
    nextOrd = Math.max(nextOrd, firstOrd + 1);
    map.set(clusterKey(c.timeMs, c.side, windowMs), { ...c, firstTimeMs, firstOrd });
  }
  for (const t of incoming) {
    const key = clusterKey(t.timeMs, t.side, windowMs);
    const bucket = Math.floor(t.timeMs / windowMs) * windowMs;
    const quoteQty = Number.isFinite(t.quoteQty) && t.quoteQty > 0 ? t.quoteQty : t.qty * t.price;
    const existing = map.get(key);
    if (existing == null) {
      map.set(key, {
        timeMs: bucket,
        firstTimeMs: t.timeMs,
        firstOrd: nextOrd,
        side: t.side,
        qty: t.qty,
        quoteQty,
        minPrice: t.price,
        maxPrice: t.price,
        count: 1,
      });
      nextOrd += 1;
      continue;
    }
    existing.qty += t.qty;
    existing.quoteQty += quoteQty;
    existing.count += 1;
    if (t.timeMs < existing.firstTimeMs) {
      existing.firstTimeMs = t.timeMs;
      existing.firstOrd = nextOrd;
      nextOrd += 1;
    }
    if (t.price < existing.minPrice) existing.minPrice = t.price;
    if (t.price > existing.maxPrice) existing.maxPrice = t.price;
  }
  const sorted = [...map.values()].sort(compareScalpingOrderbookTapeClusters);
  if (!(maxClusters > 0)) return sorted;
  return sorted.slice(-maxClusters);
}

/**
 * Порядок шариков на ленте: по первому принту (время + порядок в потоке).
 */
export function compareScalpingOrderbookTapeClusters(
  a: ScalpingOrderbookTradeCluster,
  b: ScalpingOrderbookTradeCluster,
): number {
  const aFirst = a.firstTimeMs > 0 ? a.firstTimeMs : a.timeMs;
  const bFirst = b.firstTimeMs > 0 ? b.firstTimeMs : b.timeMs;
  if (aFirst !== bFirst) return aFirst - bFirst;
  const aOrd = a.firstOrd != null && Number.isFinite(a.firstOrd) ? a.firstOrd : 0;
  const bOrd = b.firstOrd != null && Number.isFinite(b.firstOrd) ? b.firstOrd : 0;
  if (aOrd !== bOrd) return aOrd - bOrd;
  if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
  return a.side.localeCompare(b.side);
}

/**
 * Есть ли кластеры для ленты (без TTL — шарики живут, пока не вытеснены с экрана).
 */
export function hasVisibleScalpingOrderbookClusters(
  clusters: readonly ScalpingOrderbookTradeCluster[],
): boolean {
  return clusters.length > 0;
}

/**
 * Рисует виджет: опционально столбики кластеров слева, затем лента шариков, справа стакан.
 */
export function drawScalpingOrderbookWidget(
  ctx: CanvasRenderingContext2D,
  options: {
    /** CSS-ширина */
    width: number;
    /** CSS-высота */
    height: number;
    /** Стакан */
    book: ScalpingOrderbookBook | null;
    /** Кластеры сделок (лента шариков) */
    clusters: readonly ScalpingOrderbookTradeCluster[];
    /** Сделки для столбиков кластеров (5 мин); нужны при showClusterColumns */
    trades?: readonly ScalpingOrderbookTrade[];
    /** Готовые столбики (если уже посчитаны снаружи) */
    clusterColumns?: readonly ScalpingOrderbookClusterColumn[];
    /**
     * Показывать столбики кластеров слева от ленты.
     * По умолчанию выкл.
     */
    showClusterColumns?: boolean;
    /**
     * Сколько последних свечей кластеров показывать (зум колёсиком 1…DEFAULT).
     * Данные могут содержать до DEFAULT; рисуются последние N.
     */
    clusterVisibleColumns?: number;
    /**
     * Ширина секции кластеров в колонках (drag 1…DEFAULT).
     * На зум колёсика не влияет.
     */
    clusterSectionColumns?: number;
    /** ТФ бакета кластеров, мс */
    clusterBucketMs?: number;
    /** Сейчас, мс (зарезервировано; лента не зависит от TTL) */
    nowMs: number;
    /** Тема */
    theme: ScalpingOrderbookTheme;
    /** Сообщение вместо данных */
    emptyMessage?: string;
    /** Только фон (спиннер/текст загрузки — HTML-оверлей снаружи) */
    loading?: boolean;
    /** Центр лестницы при ручном скролле (null — авто к BBO/MP) */
    centerPrice?: number | null;
    /**
     * Единица объёма для стакана и ленты (если не заданы book/tape отдельно).
     * @deprecated предпочитайте bookVolumeUnit / tapeVolumeUnit
     */
    volumeUnit?: ScalpingOrderbookVolumeUnit;
    /** Единица объёма в стакане */
    bookVolumeUnit?: ScalpingOrderbookVolumeUnit;
    /** Единица объёма на ленте тиков */
    tapeVolumeUnit?: ScalpingOrderbookVolumeUnit;
    /** Формат объёма в стакане */
    bookQtyFormat?: ScalpingOrderbookQtyFormat;
    /** Формат объёма на ленте тиков */
    tapeQtyFormat?: ScalpingOrderbookQtyFormat;
    /** Порог полной золотой полосы (в единицах объёма стакана) */
    volumeGoldMax?: number;
    /** Порог крупного объёма 1 (0 — выкл.) */
    largeVolume1?: number;
    /** Порог крупного объёма 2 (0 — выкл., приоритетнее 1) */
    largeVolume2?: number;
    /** Мин. лотов для показа тика на ленте */
    ticksMinLots?: number;
    /** Скрывать тики ниже порога (false — кружок/овал без цифр) */
    ticksHideFiltered?: boolean;
    /** Явный шаг цены инструмента (minstep); иначе вывод из стакана */
    priceTick?: number | null;
    /** Цены уровней с айсбергом — синяя подсветка строк */
    icebergPrices?: readonly number[];
    /** Цены уровней с плотностью — фиолетовая подсветка строк */
    densityPrices?: readonly number[];
    /** Визуальные уровни L — янтарная подсветка (+ дата в ленте) */
    visualLevels?: readonly ScalpingOrderbookLevelMark[];
    /** Сигнальные уровни K / alerts — сиреневая подсветка (+ дата в ленте) */
    signalLevels?: readonly ScalpingOrderbookLevelMark[];
    /**
     * @deprecated используй `visualLevels`
     * Визуальные уровни L — янтарная подсветка
     */
    visualLevelPrices?: readonly number[];
    /**
     * @deprecated используй `signalLevels`
     * Сигнальные уровни K / alerts — сиреневая подсветка
     */
    signalLevelPrices?: readonly number[];
    /**
     * Диапазон PnL позиции: заливка от avg до mark.
     * Приоритет выше айсберга/плотности: зелёный (плюс) / красный (минус).
     */
    positionPnlBand?: {
      /** Нижняя граница */
      lowPrice: number;
      /** Верхняя граница */
      highPrice: number;
      /** Тон: profit / loss */
      tone: 'profit' | 'loss';
    } | null;
    /** Цена под курсором — подсветка строки */
    hoverPrice?: number | null;
    /**
     * Рабочие лимитки (таблетка + qty + ✕).
     * `undefined` — рельс не резервируем; `[]` — рельс есть, заявок нет.
     */
    workingOrders?: readonly ScalpingOrderbookWorkingOrderMarker[];
    /** Нижняя полоса открытой позиции (средняя / лоты / PnL) */
    positionBar?: ScalpingOrderbookPositionBar | null;
    /** Единица объёма позиции в нижней полосе (лоты / деньги) */
    positionQtyUnit?: ScalpingOrderbookVolumeUnit;
    /**
     * Период среднего объёма/с над лентой сделок, сек.
     * По умолчанию {@link SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC}.
     */
    avgVolumeWindowSec?: number;
    /** Скорость реплея (1 = live); окна метрик × speed по event_time */
    replaySpeed?: number;
    /**
     * Сжатие лестницы (×1…×10): шаг = tick × compression.
     * Бейдж справа от «Ср. объём/с».
     */
    bookCompression?: number;
    /** Hover на кнопке ×N — белый текст вместо muted */
    hoverCompression?: boolean;
    /** Встроенный график открыт — подсветка кнопки TV */
    embeddedChartOpen?: boolean;
    /** Hover на кнопке TV */
    hoverChart?: boolean;
    /** Аккумулятивные объёмы — подсветка кнопки Σ */
    bookCumulativeVolumes?: boolean;
    /** Hover на кнопке Σ */
    hoverCumulative?: boolean;
    /**
     * Шапка ленты: «Ср. объём/с», «Объём/с», бейдж сжатия ×N.
     * На мобилке обычно выкл.
     */
    showTapeMetrics?: boolean;
    /**
     * Анимация сдвига шариков ленты (50 мс).
     * Мутируется при отрисовке; возвращаемое значение — нужна ли ещё отрисовка.
     */
    tapeAnim?: ScalpingOrderbookTapeAnimState;
    /**
     * Анимация объёмов уровней стакана (50 мс).
     * Мутируется при отрисовке.
     */
    bookAnim?: ScalpingOrderbookBookAnimState;
    /**
     * Dirty-redraw (2D): строки стакана + лента + кластеры/футер при том же отпечатке.
     * WebGL/overlay — игнор (полный кадр). Лента с tapeAnim не скипается.
     */
    bookDrawCache?: ScalpingOrderbookBookDrawCache;
    /**
     * Слой отрисовки: `full` — как сейчас; `overlay` — без непрозрачных заливок
     * (фон/полосы/шарики рисует WebGL), только текст и обводки.
     */
    renderLayer?: 'full' | 'overlay';
    /**
     * Сбор непрозрачной геометрии для WebGL (те же координаты, что fillRect/ellipse).
     * Имеет смысл вместе с `renderLayer: 'overlay'`.
     */
    geometrySink?: ScalpingOrderbookGeometrySink;
  },
): boolean {
  const {
    width,
    height,
    book,
    clusters,
    trades = [],
    clusterColumns: clusterColumnsOpt,
    showClusterColumns = false,
    clusterVisibleColumns: clusterVisibleColumnsOpt,
    clusterSectionColumns: clusterSectionColumnsOpt,
    clusterBucketMs: clusterBucketMsOpt,
    theme,
    emptyMessage,
    loading = false,
    centerPrice = null,
    volumeUnit = 'notional',
    bookVolumeUnit = volumeUnit,
    tapeVolumeUnit = volumeUnit,
    bookQtyFormat = 'compact',
    tapeQtyFormat = 'compact',
    volumeGoldMax: volumeGoldMaxOpt,
    largeVolume1: largeVolume1Opt = 0,
    largeVolume2: largeVolume2Opt = 0,
    ticksMinLots = 0,
    ticksHideFiltered = false,
    priceTick = null,
    icebergPrices = [],
    densityPrices = [],
    visualLevels = [],
    signalLevels = [],
    visualLevelPrices = [],
    signalLevelPrices = [],
    positionPnlBand = null,
    hoverPrice = null,
    workingOrders,
    positionBar = null,
    positionQtyUnit = 'lots',
    nowMs,
    avgVolumeWindowSec = SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC,
    replaySpeed = 1,
    bookCompression = SCALPING_ORDERBOOK_DEFAULT_COMPRESSION,
    hoverCompression = false,
    embeddedChartOpen = false,
    hoverChart = false,
    bookCumulativeVolumes = false,
    hoverCumulative = false,
    showTapeMetrics = true,
    tapeAnim,
    bookAnim,
    bookDrawCache,
    renderLayer = 'full',
    geometrySink,
  } = options;
  const compression = normalizeScalpingOrderbookCompression(bookCompression);
  const isOverlay = renderLayer === 'overlay';
  const resolvedVisualLevels: readonly ScalpingOrderbookLevelMark[] =
    visualLevels.length > 0
      ? visualLevels
      : visualLevelPrices.map((price) => ({ price }));
  const resolvedSignalLevels: readonly ScalpingOrderbookLevelMark[] =
    signalLevels.length > 0
      ? signalLevels
      : signalLevelPrices.map((price) => ({ price }));
  const visualLevelPricesResolved = scalpingOrderbookLevelMarkPrices(resolvedVisualLevels);
  const signalLevelPricesResolved = scalpingOrderbookLevelMarkPrices(resolvedSignalLevels);
  if (!(width > 0 && height > 0)) return false;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if ('textRendering' in ctx) {
    (ctx as CanvasRenderingContext2D & { textRendering?: string }).textRendering = 'geometricPrecision';
  }
  /** Dirty book только в чистом 2D (WebGL каждый кадр пересобирает quads). */
  const bookDirtyEnabled = Boolean(bookDrawCache) && !isOverlay && !geometrySink;

  const fillWidgetBg = () => {
    if (!isOverlay) {
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, width, height);
    }
  };

  if (emptyMessage || loading || !bookDirtyEnabled) {
    ctx.clearRect(0, 0, width, height);
    fillWidgetBg();
  }

  if (emptyMessage) {
    // Текст + иконка — HTML-оверлей в ScalpingOrderbookCanvas (как loading).
    if (bookDrawCache) resetScalpingOrderbookBookDrawCache(bookDrawCache);
    ctx.restore();
    return false;
  }

  if (loading) {
    if (bookDrawCache) resetScalpingOrderbookBookDrawCache(bookDrawCache);
    ctx.restore();
    return false;
  }

  const showOrderRail = workingOrders !== undefined;
  const showPositionBar =
    positionBar != null && Number.isFinite(positionBar.qty) && positionBar.qty !== 0;
  const clusterVisibleColumns = normalizeScalpingOrderbookClusterVisibleColumns(
    clusterVisibleColumnsOpt ?? SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
  );
  const clusterSectionColumns = normalizeScalpingOrderbookClusterVisibleColumns(
    clusterSectionColumnsOpt ?? SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
  );
  const layout = resolveScalpingOrderbookPaneLayout({
    width,
    height,
    showClusterColumns,
    clusterColumnCount: clusterSectionColumns,
    showOrderRail,
    showPositionBar,
  });
  const {
    clusterW,
    tapeW,
    bookW,
    bookLeft,
    tapeLeft,
    clusterLeft,
    footerH,
    ladderHeight,
    orderRailW,
    positionBarH,
  } = layout;

  const headerH = 0;
  const rowCount = resolveScalpingOrderbookRowCount(ladderHeight);
  const compressedTick = resolveScalpingOrderbookCompressedTick(book, priceTick, compression);
  const ladder = buildScalpingOrderbookLadder(
    book,
    rowCount,
    null,
    centerPrice,
    bookVolumeUnit,
    compressedTick,
    bookCumulativeVolumes,
  );
  const volumeGoldMax =
    volumeGoldMaxOpt != null && Number.isFinite(volumeGoldMaxOpt) && volumeGoldMaxOpt > 0
      ? volumeGoldMaxOpt
      : bookVolumeUnit === 'lots'
        ? SCALPING_ORDERBOOK_VOLUME_GOLD_MAX_LOTS
        : SCALPING_ORDERBOOK_VOLUME_GOLD_MAX_USD;
  const largeVolume1 =
    largeVolume1Opt != null && Number.isFinite(largeVolume1Opt) && largeVolume1Opt > 0
      ? largeVolume1Opt
      : 0;
  const largeVolume2 =
    largeVolume2Opt != null && Number.isFinite(largeVolume2Opt) && largeVolume2Opt > 0
      ? largeVolume2Opt
      : 0;
  const tapeClusters = ticksHideFiltered
    ? filterScalpingOrderbookClustersByMinLots(clusters, ticksMinLots, tapeVolumeUnit)
    : [...clusters];
  const tick = compressedTick != null && compressedTick > 0 ? compressedTick : 0;
  const priceSig = ladder.map((r) => r.price).join(',');

  // Eps по тику лестницы (с учётом compression): иначе ice/ордера на minstep
  // не попадают в сжатые строки (abs > priceTick/2).
  const workingOrderEps =
    tick > 0
      ? tick / 2
      : priceTick != null && Number.isFinite(priceTick) && priceTick > 0
        ? priceTick / 2
        : 1e-9;
  const stickyOrders = workingOrders ?? [];
  const stickyParts =
    orderRailW > 0 && stickyOrders.length > 0 && ladder.length > 0
      ? partitionScalpingOrderbookStickyWorkingOrders(ladder, stickyOrders, workingOrderEps)
      : { top: [] as ScalpingOrderbookWorkingOrderMarker[], bottom: [] as ScalpingOrderbookWorkingOrderMarker[] };
  const hasStickyOffLadder = stickyParts.top.length + stickyParts.bottom.length > 0;
  const nextStickySig = hasStickyOffLadder
    ? [...stickyParts.top, ...stickyParts.bottom]
        .map((o) => `${o.id}|${o.side}|${o.price}|${o.qty}`)
        .join(';')
    : '';
  /**
   * Dirty-redraw не чистит весь canvas. Sticky рисуется поверх; когда заявок
   * не стало (или сменился набор) — без clearRect призраки висят до скролла.
   */
  if (bookDrawCache && bookDrawCache.stickySig !== nextStickySig) {
    ctx.clearRect(0, 0, width, height);
    fillWidgetBg();
    resetScalpingOrderbookBookDrawCache(bookDrawCache);
    bookDrawCache.stickySig = nextStickySig;
  }

  const tapeLadderBodyH = Math.max(1, ladderHeight - headerH);
  /** Базовый minstep инструмента (1 пункт); сжатие лестницы на сетку не влияет. */
  const tapeGridTick =
    priceTick != null && Number.isFinite(priceTick) && priceTick > 0
      ? priceTick
      : tick > 0
        ? tick / compression
        : 0;
  const clusterBucketMs = clusterBucketMsOpt ?? SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS;
  const clusterColumnsForDraw =
    showClusterColumns && clusterW > 0 && tick > 0 && ladder.length > 0
      ? (() => {
          const visibleCount = resolveScalpingOrderbookClusterVisibleColumns(
            clusterW,
            clusterVisibleColumns,
          );
          const stored =
            clusterColumnsOpt != null
              ? clusterColumnsOpt
              : buildScalpingOrderbookClusterColumns(trades, {
                  tick,
                  bucketMs: clusterBucketMs,
                  maxColumns: SCALPING_ORDERBOOK_CLUSTER_DEFAULT_COLUMNS,
                  untilMs: nowMs > 0 ? nowMs : undefined,
                });
          return visibleCount > 0 ? stored.slice(-visibleCount) : [];
        })()
      : [];

  /**
   * Лента: skip только без tapeAnim (анимация всегда полный кадр панели).
   * Кластеры/футер: skip по clusterKey.
   */
  const nextTapeKey =
    bookDirtyEnabled && tapeW > 0
      ? scalpingOrderbookTapeDrawKey({
          geometry: `${tapeLeft}|${tapeW}|${ladderHeight}|${headerH}`,
          priceSig,
          clusters: tapeClusters,
          visualLevelPrices: visualLevelPricesResolved,
          signalLevelPrices: signalLevelPricesResolved,
          volumeUnit: tapeVolumeUnit,
          qtyFormat: tapeQtyFormat,
          gridTick: tapeGridTick,
          metricsUi: showTapeMetrics
            ? `${compression}|${hoverCompression ? 1 : 0}|${embeddedChartOpen ? 1 : 0}|${hoverChart ? 1 : 0}|${bookCumulativeVolumes ? 1 : 0}|${hoverCumulative ? 1 : 0}`
            : '',
        })
      : '';
  const nextClusterKey =
    bookDirtyEnabled && clusterColumnsForDraw.length > 0
      ? scalpingOrderbookClusterDrawKey({
          geometry: `${clusterLeft}|${clusterW}|${ladderHeight}|${footerH}`,
          priceSig,
          tick,
          bucketMs: clusterBucketMs,
          columns: clusterColumnsForDraw,
          icebergPrices,
          densityPrices,
          visualLevelPrices: visualLevelPricesResolved,
          signalLevelPrices: signalLevelPricesResolved,
          qtyFormat: bookQtyFormat,
        })
      : '';
  const tapeCanSkip =
    bookDirtyEnabled &&
    !tapeAnim &&
    tapeW > 0 &&
    Boolean(bookDrawCache) &&
    bookDrawCache!.tapeKey !== '' &&
    bookDrawCache!.tapeKey === nextTapeKey;
  const clusterCanSkip =
    bookDirtyEnabled &&
    clusterColumnsForDraw.length > 0 &&
    Boolean(bookDrawCache) &&
    bookDrawCache!.clusterKey !== '' &&
    bookDrawCache!.clusterKey === nextClusterKey;

  if (bookDirtyEnabled) {
    // Стакан — dirty rows в drawBook; лента/кластеры/футер — только если ключ сменился.
    if (clusterW > 0 && !clusterCanSkip) {
      ctx.clearRect(clusterLeft, 0, clusterW, ladderHeight);
      if (!isOverlay) {
        ctx.fillStyle = theme.bg;
        ctx.fillRect(clusterLeft, 0, clusterW, ladderHeight);
      }
    }
    if (tapeW > 0 && !tapeCanSkip) {
      ctx.clearRect(tapeLeft, 0, tapeW, ladderHeight);
      if (!isOverlay) {
        ctx.fillStyle = theme.bg;
        ctx.fillRect(tapeLeft, 0, tapeW, ladderHeight);
      }
    }
    if (footerH > 0 && !clusterCanSkip) {
      ctx.clearRect(0, ladderHeight, width, footerH);
      if (!isOverlay) {
        ctx.fillStyle = theme.bg;
        ctx.fillRect(0, ladderHeight, width, footerH);
      }
    }
  }

  if (clusterW > 0) {
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(clusterW + 0.5, 0);
    ctx.lineTo(clusterW + 0.5, height);
    ctx.stroke();
  }
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bookLeft - 0.5, 0);
  ctx.lineTo(bookLeft - 0.5, height);
  ctx.stroke();

  const bookAnimating = drawBook(ctx, {
    left: bookLeft,
    width: bookW,
    height: ladderHeight,
    headerH,
    ladder,
    theme,
    volumeGoldMax,
    largeVolume1,
    largeVolume2,
    qtyFormat: bookQtyFormat,
    icebergPrices,
    densityPrices,
    visualLevelPrices: visualLevelPricesResolved,
    signalLevelPrices: signalLevelPricesResolved,
    positionPnlBand,
    hoverPrice,
    workingOrders: stickyOrders,
    orderRailW,
    priceMatchEps: workingOrderEps,
    bookAnim,
    bookDrawCache: bookDirtyEnabled && !hasStickyOffLadder ? bookDrawCache : undefined,
    skipOpaqueFills: isOverlay,
    geometrySink,
  });
  if (orderRailW > 0 && stickyOrders.length > 0 && ladder.length > 0) {
    drawStickyWorkingOrders(ctx, {
      left: bookLeft,
      width: bookW,
      ladderHeight,
      ladder,
      workingOrders: stickyOrders,
      theme,
      qtyFormat: bookQtyFormat,
      orderRailW,
      priceMatchEps: workingOrderEps,
      skipOpaqueFills: isOverlay,
      geometrySink,
    });
  }

  let tapeAnimating = false;
  if (tapeW > 0 && !tapeCanSkip) {
    if (tapeGridTick > 0) {
      drawTapePriceGrid(ctx, {
        left: tapeLeft,
        width: tapeW,
        headerH,
        ladderBodyH: tapeLadderBodyH,
        ladder,
        priceTick: tapeGridTick,
        theme,
      });
    }
    drawTapeLevelBands(ctx, {
      left: tapeLeft,
      width: tapeW,
      headerH,
      ladderBodyH: tapeLadderBodyH,
      ladder,
      theme,
      visualLevels: resolvedVisualLevels,
      signalLevels: resolvedSignalLevels,
      priceMatchEps: workingOrderEps,
      skipOpaqueFills: isOverlay,
      geometrySink,
      paintDates: false,
    });
    tapeAnimating = drawTapeBubbles(ctx, {
      left: tapeLeft,
      width: tapeW,
      height: ladderHeight,
      headerH,
      clusters: tapeClusters,
      theme,
      ladder,
      ladderBodyH: tapeLadderBodyH,
      volumeUnit: tapeVolumeUnit,
      qtyFormat: tapeQtyFormat,
      minVolumeFilter: ticksMinLots,
      hideFilteredTicks: ticksHideFiltered,
      tapeAnim,
      skipOpaqueFills: isOverlay,
      geometrySink,
    });
    // Дата уровня поверх шариков (слева в ленте).
    drawTapeLevelBands(ctx, {
      left: tapeLeft,
      width: tapeW,
      headerH,
      ladderBodyH: tapeLadderBodyH,
      ladder,
      theme,
      visualLevels: resolvedVisualLevels,
      signalLevels: resolvedSignalLevels,
      priceMatchEps: workingOrderEps,
      skipOpaqueFills: true,
      paintFill: false,
      paintDates: true,
    });
    // Метрики поверх ленты (не сдвигаем шарики — иначе рассинхрон с рядами стакана).
    if (showTapeMetrics) {
      drawTapeVolumeMetrics(ctx, {
        left: tapeLeft,
        width: tapeW,
        height: SCALPING_ORDERBOOK_TAPE_METRICS_H,
        theme,
        rates: computeScalpingOrderbookVolumeRates({
          trades,
          clusters: tapeClusters,
          nowMs,
          avgWindowSec: avgVolumeWindowSec,
          volumeUnit: tapeVolumeUnit,
          replaySpeed,
        }),
        qtyFormat: tapeQtyFormat,
        leftPad: 4,
        rightPad: SCALPING_ORDERBOOK_SETTINGS_RIGHT_PAD,
        bookCompression: compression,
        hoverCompression,
        embeddedChartOpen,
        hoverChart,
        bookCumulativeVolumes,
        hoverCumulative,
      });
    }
  }

  if (clusterColumnsForDraw.length > 0 && !clusterCanSkip) {
    drawClusterColumns(ctx, {
      left: clusterLeft,
      width: clusterW,
      ladderHeight,
      footerH,
      columns: clusterColumnsForDraw,
      theme,
      ladder,
      tick,
      bucketMs: clusterBucketMs,
      icebergPrices,
      densityPrices,
      visualLevelPrices: visualLevelPricesResolved,
      signalLevelPrices: signalLevelPricesResolved,
      qtyFormat: bookQtyFormat,
    });
  }

  if (bookDrawCache && bookDirtyEnabled) {
    if (tapeW > 0 && !tapeAnimating) {
      bookDrawCache.tapeKey = nextTapeKey;
    } else if (tapeW > 0 && tapeAnimating) {
      bookDrawCache.tapeKey = '';
    }
    if (clusterColumnsForDraw.length > 0) {
      bookDrawCache.clusterKey = nextClusterKey;
    } else {
      bookDrawCache.clusterKey = '';
    }
  }

  if (showPositionBar && positionBar && positionBarH > 0) {
    drawPositionBar(ctx, {
      y: height - positionBarH,
      height: positionBarH,
      clusterLeft,
      clusterW,
      tapeLeft,
      tapeW,
      bookLeft,
      bookW,
      positionBar,
      qtyUnit: positionQtyUnit,
      theme,
      priceTick:
        priceTick != null && Number.isFinite(priceTick) && priceTick > 0 ? priceTick : tick,
    });
  }
  ctx.restore();
  return tapeAnimating || bookAnimating;
}

/**
 * Раскладка панелей: [кластеры?][лента][стакан].
 */
export function resolveScalpingOrderbookPaneLayout(opts: {
  /** Ширина виджета */
  width: number;
  /** Высота виджета */
  height: number;
  /** Включены ли столбики кластеров */
  showClusterColumns?: boolean;
  /**
   * Ширина секции кластеров в колонках (drag 1…10).
   * Зум колёсика передаётся отдельно как clusterVisibleColumns в draw.
   */
  clusterColumnCount?: number;
  /** Рельс лимитки (qty + ✕) справа от цены */
  showOrderRail?: boolean;
  /** Нижняя полоса позиции */
  showPositionBar?: boolean;
}): {
  clusterW: number;
  tapeW: number;
  bookW: number;
  clusterLeft: number;
  tapeLeft: number;
  bookLeft: number;
  footerH: number;
  ladderHeight: number;
  /** Ширина рельса лимитки внутри book */
  orderRailW: number;
  /** Высота полосы позиции */
  positionBarH: number;
} {
  const {
    width,
    height,
    showClusterColumns = false,
    clusterColumnCount = SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
    showOrderRail = false,
    showPositionBar = false,
  } = opts;
  const divider = 1;
  const footerH = showClusterColumns ? SCALPING_ORDERBOOK_CLUSTER_FOOTER_H : 0;
  const positionBarH = showPositionBar ? SCALPING_ORDERBOOK_POSITION_BAR_H : 0;
  const ladderHeight = Math.max(1, height - footerH - positionBarH);
  const orderRailW = showOrderRail ? SCALPING_ORDERBOOK_ORDER_RAIL_W : 0;
  const desiredBookW = SCALPING_ORDERBOOK_BOOK_WIDTH + orderRailW;

  const desiredClusterW = showClusterColumns
    ? resolveScalpingOrderbookClusterSectionWidth(clusterColumnCount)
    : 0;
  const minForBookAndTape = desiredBookW + SCALPING_ORDERBOOK_TAPE_MIN_WIDTH + divider;
  const clusterW =
    showClusterColumns && desiredClusterW > 0
      ? Math.min(
          desiredClusterW,
          Math.max(0, width - SCALPING_ORDERBOOK_TAPE_MIN_WIDTH - divider - 64),
        )
      : 0;

  const remainingAfterClusters =
    width - clusterW - (clusterW > 0 ? divider : 0);
  const bookW =
    remainingAfterClusters >= minForBookAndTape
      ? desiredBookW
      : Math.max(64 + orderRailW, remainingAfterClusters - SCALPING_ORDERBOOK_TAPE_MIN_WIDTH - divider);

  const tapeW = Math.max(
    0,
    width - bookW - divider - clusterW - (clusterW > 0 ? divider : 0),
  );
  const clusterLeft = 0;
  const tapeLeft = clusterW > 0 ? clusterW + divider : 0;
  const bookLeft = tapeLeft + tapeW + divider;

  return {
    clusterW,
    tapeW,
    bookW,
    clusterLeft,
    tapeLeft,
    bookLeft,
    footerH,
    ladderHeight,
    orderRailW,
    positionBarH,
  };
}

/** Прямоугольник ячейки объёма позиции (для hit-test / курсора). */
export interface ScalpingOrderbookPositionQtyCell {
  /** X левого края */
  left: number;
  /** Ширина */
  width: number;
  /** Y верхнего края полосы */
  top: number;
  /** Высота полосы */
  height: number;
}

/**
 * Геометрия ячейки объёма позиции (средняя | объём | PnL).
 */
export function resolveScalpingOrderbookPositionQtyCell(opts: {
  /** Ширина виджета */
  width: number;
  /** Высота виджета */
  height: number;
  /** Столбики кластеров слева */
  showClusterColumns?: boolean;
  /** Число видимых столбиков (зум) */
  clusterColumnCount?: number;
  /** Рельс лимитки справа */
  showOrderRail?: boolean;
  /** Полоса позиции видна */
  showPositionBar?: boolean;
}): ScalpingOrderbookPositionQtyCell | null {
  const {
    width,
    height,
    showClusterColumns = false,
    clusterColumnCount = SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
    showOrderRail = false,
    showPositionBar = false,
  } = opts;
  if (!showPositionBar || !(width > 0 && height > 0)) return null;
  const pane = resolveScalpingOrderbookPaneLayout({
    width,
    height,
    showClusterColumns,
    clusterColumnCount,
    showOrderRail,
    showPositionBar,
  });
  if (!(pane.positionBarH > 0)) return null;
  const top = height - pane.positionBarH;
  if (pane.clusterW > 0) {
    return {
      left: pane.tapeLeft,
      width: pane.tapeW,
      top,
      height: pane.positionBarH,
    };
  }
  const halfTape = Math.floor(pane.tapeW / 2);
  return {
    left: pane.tapeLeft + halfTape,
    width: Math.max(0, pane.tapeW - halfTape),
    top,
    height: pane.positionBarH,
  };
}

/**
 * Hit-test ячейки объёма позиции (клик — переключение лоты/деньги).
 */
export function resolveScalpingOrderbookPositionQtyHit(opts: {
  /** X относительно виджета */
  x: number;
  /** Y относительно виджета */
  y: number;
  /** Ширина виджета */
  width: number;
  /** Высота виджета */
  height: number;
  /** Столбики кластеров */
  showClusterColumns?: boolean;
  /** Рельс лимитки */
  showOrderRail?: boolean;
  /** Полоса позиции */
  showPositionBar?: boolean;
}): boolean {
  const cell = resolveScalpingOrderbookPositionQtyCell(opts);
  if (!cell || !(cell.width > 0 && cell.height > 0)) return false;
  return (
    opts.x >= cell.left &&
    opts.x < cell.left + cell.width &&
    opts.y >= cell.top &&
    opts.y < cell.top + cell.height
  );
}

/**
 * Подпись объёма позиции: лоты или нотионал (qty × avgPrice).
 */
export function formatScalpingOrderbookPositionQtyLabel(
  qty: number,
  avgPrice: number,
  unit: ScalpingOrderbookVolumeUnit = 'lots',
): string {
  const isShort = qty < 0;
  const absQty = Math.abs(qty);
  const value =
    unit === 'notional'
      ? Number.isFinite(avgPrice) && avgPrice > 0
        ? absQty * avgPrice
        : 0
      : absQty;
  const body = formatPositionBarLots(value);
  return `${isShort ? '−' : ''}${body}`;
}

/**
 * Нижняя полоса позиции: средняя | объём | PnL (под кластерами / лентой / стаканом).
 */
function drawPositionBar(
  ctx: CanvasRenderingContext2D,
  opts: {
    y: number;
    height: number;
    clusterLeft: number;
    clusterW: number;
    tapeLeft: number;
    tapeW: number;
    bookLeft: number;
    bookW: number;
    positionBar: ScalpingOrderbookPositionBar;
    qtyUnit?: ScalpingOrderbookVolumeUnit;
    theme: ScalpingOrderbookTheme;
    priceTick: number;
  },
): void {
  const {
    y,
    height: barH,
    clusterLeft,
    clusterW,
    tapeLeft,
    tapeW,
    bookLeft,
    bookW,
    positionBar,
    qtyUnit = 'lots',
    theme,
    priceTick,
  } = opts;
  if (!(barH > 0)) return;

  const isShort = positionBar.qty < 0;
  /** Ноль — как профит (зелёный), не нейтральный серый. */
  const pnlPositive = positionBar.pnl >= 0;
  const pnlNegative = positionBar.pnl < 0;
  const tickForAvg = priceTick > 0 ? priceTick : 0.0001;
  const priceDecimals = countScalpingOrderbookPriceDecimals(tickForAvg);
  const avgRounded = roundScalpingOrderbookPriceToTick(positionBar.avgPrice, tickForAvg);
  const avgLabel = formatScalpingOrderbookPrice(avgRounded, priceDecimals);
  const qtyLabel = formatScalpingOrderbookPositionQtyLabel(
    positionBar.qty,
    positionBar.avgPrice,
    qtyUnit,
  );
  const pnlLabel =
    positionBar.pnlLabel ??
    `${pnlNegative ? '−' : ''}${formatPositionBarPnl(Math.abs(positionBar.pnl))}`;

  // Soft-заливка (canvas-safe rgba); текст всегда белый
  const avgBg = theme.grid;
  const qtyBg = isShort ? theme.askBestBg : theme.bidBestBg;
  const pnlBg = pnlPositive ? theme.bidBestBg : pnlNegative ? theme.askBestBg : theme.grid;

  ctx.save();
  ctx.font = `bold ${SCALPING_ORDERBOOK_POSITION_BAR_FONT_PX}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cy = y + barH / 2;

  const cells: Array<{ left: number; width: number; bg: string; label: string }> = [];
  if (clusterW > 0) {
    cells.push({ left: clusterLeft, width: clusterW, bg: avgBg, label: avgLabel });
    cells.push({ left: tapeLeft, width: tapeW, bg: qtyBg, label: qtyLabel });
  } else {
    // Без кластеров: средняя+объём в ленте, PnL в стакане
    const halfTape = Math.floor(tapeW / 2);
    cells.push({ left: tapeLeft, width: halfTape, bg: avgBg, label: avgLabel });
    cells.push({
      left: tapeLeft + halfTape,
      width: Math.max(0, tapeW - halfTape),
      bg: qtyBg,
      label: qtyLabel,
    });
  }
  cells.push({ left: bookLeft, width: bookW, bg: pnlBg, label: pnlLabel });

  for (const cell of cells) {
    if (!(cell.width > 0)) continue;
    ctx.fillStyle = cell.bg;
    ctx.fillRect(cell.left, y, cell.width, barH);
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(cell.left + 0.5, y + 0.5, cell.width - 1, barH - 1);
    ctx.fillStyle = readCssVar('--bds-static-white', '#ffffff');
    ctx.fillText(cell.label, cell.left + cell.width / 2, cy);
  }
  ctx.restore();
}

/**
 * Число в полосе позиции: пробел как разделитель тысяч.
 */
function formatPositionBarLots(qty: number): string {
  const n = Math.round(qty);
  if (!(n >= 0)) return '0';
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/**
 * PnL в полосе: целое без знака (знак — в цвете/префиксе).
 */
function formatPositionBarPnl(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const n = Math.round(value);
  return Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/**
 * Рисует столбики кластеров (5 мин) слева от ленты.
 */
function drawClusterColumns(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    ladderHeight: number;
    footerH: number;
    columns: readonly ScalpingOrderbookClusterColumn[];
    theme: ScalpingOrderbookTheme;
    ladder: readonly ScalpingOrderbookLadderRow[];
    tick: number;
    /** ТФ бакета, мс (для формата времени в футере) */
    bucketMs?: number;
    /** Цены айсбергов — голубая заливка строк кластера */
    icebergPrices?: readonly number[];
    /** Цены плотностей — фиолетовая заливка строк кластера */
    densityPrices?: readonly number[];
    /** Визуальные уровни L — заливка строки кластера */
    visualLevelPrices?: readonly number[];
    /** Сигнальные уровни K — заливка строки кластера */
    signalLevelPrices?: readonly number[];
    /** Формат объёма в ячейках и футере колонок */
    qtyFormat?: ScalpingOrderbookQtyFormat;
  },
): void {
  const {
    left,
    width,
    ladderHeight,
    footerH,
    columns,
    theme,
    ladder,
    tick,
    bucketMs = SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS,
    icebergPrices = [],
    densityPrices = [],
    visualLevelPrices = [],
    signalLevelPrices = [],
    qtyFormat = 'exact',
  } = opts;
  if (!(width > 0) || !columns.length || !ladder.length) return;

  const stripW = SCALPING_ORDERBOOK_CLUSTER_CANDLE_STRIP_W;
  /** Колонки уже обрезаны снаружи по зуму — растягиваем на всю ширину секции. */
  const visible = columns;
  const colW = Math.max(1, Math.floor(width / visible.length));
  if (!visible.length || !(colW > 0)) return;

  const rowLayout = buildScalpingOrderbookRowLayout(0, ladderHeight, ladder.length);
  const tickKeyOf = (price: number) => Math.round(price / tick);
  const priceEps = tick > 0 ? tick / 2 : 1e-9;
  /** Индексы строк лестницы с айсбергом / плотностью / уровнями. */
  const icebergRowIdx = new Set<number>();
  const densityRowIdx = new Set<number>();
  const signalLevelRowIdx = new Set<number>();
  const visualLevelRowIdx = new Set<number>();
  if (
    icebergPrices.length ||
    densityPrices.length ||
    signalLevelPrices.length ||
    visualLevelPrices.length
  ) {
    for (let r = 0; r < ladder.length; r++) {
      const price = ladder[r]?.price;
      if (price == null || !Number.isFinite(price)) continue;
      if (isScalpingOrderbookMarkedPrice(price, icebergPrices, priceEps)) {
        icebergRowIdx.add(r);
      } else if (isScalpingOrderbookMarkedPrice(price, signalLevelPrices, priceEps)) {
        signalLevelRowIdx.add(r);
      } else if (isScalpingOrderbookMarkedPrice(price, visualLevelPrices, priceEps)) {
        visualLevelRowIdx.add(r);
      } else if (isScalpingOrderbookMarkedPrice(price, densityPrices, priceEps)) {
        densityRowIdx.add(r);
      }
    }
  }
  /** Ближайшая строка лестницы к цене (для тела/тени свечи на полную высоту ячейки). */
  const priceToRow = (price: number): { y: number; h: number } | null => {
    if (!ladder.length) return null;
    let bestIdx = 0;
    let bestDist = Math.abs(ladder[0]!.price - price);
    for (let i = 1; i < ladder.length; i++) {
      const dist = Math.abs(ladder[i]!.price - price);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    const row = rowLayout[bestIdx];
    if (!row) return null;
    return { y: row.y, h: row.h };
  };

  const font = '9px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const footerFont = '8px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const startX = left + Math.max(0, width - visible.length * colW);
  const textPad = 2;

  for (let i = 0; i < visible.length; i++) {
    const col = visible[i];
    const x = startX + i * colW;
    const cellsLeft = x + stripW + 1;
    const cellsW = Math.max(1, colW - stripW - 2);
    /** Отступ только у текста, заливка на всю ширину ячейки */
    const textInsetX = 3;

    // Правая граница колонки
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + colW - 0.5, 0);
    ctx.lineTo(x + colW - 0.5, ladderHeight + footerH);
    ctx.stroke();

    // Полоска свечи (open/close) слева — тело на полную высоту строк open/close
    drawClusterCandleStrip(ctx, {
      x,
      stripW,
      ladderHeight,
      open: col.open,
      close: col.close,
      high: col.high,
      low: col.low,
      priceToRow,
      theme,
    });

    // Макс. объём в этой колонке (для heat + акцент POC)
    let colMaxVol = 0;
    for (const [, cell] of col.cells) {
      const v = cell.buyQty + cell.sellQty;
      if (v > colMaxVol) colMaxVol = v;
    }

    /**
     * Одна ячейка → одна строка лестницы (ближайшая к tickKey * tick).
     * Иначе при грубом tick несколько строк получают одну и ту же заливку → «бордер на всю колонку».
     */
    const rowByTickKey = new Map<number, number>();
    for (let r = 0; r < ladder.length; r++) {
      const row = ladder[r];
      if (!row) continue;
      const key = tickKeyOf(row.price);
      const prev = rowByTickKey.get(key);
      if (prev == null) {
        rowByTickKey.set(key, r);
        continue;
      }
      const canonical = key * tick;
      const prevRow = ladder[prev];
      if (
        prevRow &&
        Math.abs(row.price - canonical) < Math.abs(prevRow.price - canonical)
      ) {
        rowByTickKey.set(key, r);
      }
    }

    const filledRowIdx = new Set<number>();
    /** Индексы строк с максимальным объёмом в колонке (POC). */
    const maxVolRowIdx = new Set<number>();
    const maxFont = 'bold 9px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

    // L/K — полоса на всю ширину колонки (как строка стакана), даже без сделок в ячейке.
    if (signalLevelRowIdx.size > 0 || visualLevelRowIdx.size > 0) {
      for (let r = 0; r < ladder.length; r++) {
        const layout = rowLayout[r];
        if (!layout) continue;
        if (signalLevelRowIdx.has(r)) {
          ctx.fillStyle = theme.signalLevelBg;
          ctx.fillRect(x + 1, layout.y, colW - 2, layout.h);
        } else if (visualLevelRowIdx.has(r)) {
          ctx.fillStyle = theme.visualLevelBg;
          ctx.fillRect(x + 1, layout.y, colW - 2, layout.h);
        }
      }
    }

    // Айс / плотность — только в колонках, где на этой цене были сделки (есть объём в ячейке).
    if (icebergRowIdx.size > 0 || densityRowIdx.size > 0) {
      for (let r = 0; r < ladder.length; r++) {
        const layout = rowLayout[r];
        const row = ladder[r];
        if (!layout || !row) continue;
        const isIce = icebergRowIdx.has(r);
        const isDens = densityRowIdx.has(r);
        if (!isIce && !isDens) continue;
        const cell = col.cells.get(tickKeyOf(row.price));
        const cellVol = cell ? cell.buyQty + cell.sellQty : 0;
        if (!(cellVol > 0)) continue;
        ctx.fillStyle = isIce ? theme.icebergBg : theme.densityBg;
        ctx.fillRect(cellsLeft, layout.y, cellsW, layout.h);
      }
    }

    for (const [key, cell] of col.cells) {
      const buy = Math.floor(cell.buyQty);
      const sell = Math.floor(cell.sellQty);
      if (!(buy > 0 || sell > 0)) continue;
      const r = rowByTickKey.get(key);
      if (r == null) continue;
      const layout = rowLayout[r];
      if (!layout) continue;
      filledRowIdx.add(r);

      const vol = buy + sell;
      const isIcebergRow = icebergRowIdx.has(r);
      const isDensityRow = densityRowIdx.has(r);
      const isLevelRow = signalLevelRowIdx.has(r) || visualLevelRowIdx.has(r);
      const isMax = colMaxVol > 0 && vol >= colMaxVol;
      // POC-рамку на айс/уровень не вешаем — только фон + цифра.
      if (isMax && !isIcebergRow && !isLevelRow) maxVolRowIdx.add(r);

      if (isIcebergRow || isLevelRow) {
        // Синий / L/K уже залиты выше; heat/buy-sell/POC поверх не кладём.
      } else {
        const heat = colMaxVol > 0 ? Math.min(1, vol / colMaxVol) : 0;
        const sideSoft = buy >= sell ? theme.tapeBuyBg : theme.tapeSellBg;
        const sideSolid = buy >= sell ? theme.bid : theme.ask;
        // Плотность: лёгкий heat поверх фиолетового; обычные ячейки — полный side heat.
        ctx.fillStyle = isDensityRow ? withAlpha(sideSoft, 0.72) : sideSoft;
        ctx.fillRect(cellsLeft, layout.y, cellsW, layout.h);
        if (isMax) {
          ctx.fillStyle = withAlpha(sideSolid, 0.55);
          ctx.fillRect(cellsLeft, layout.y, cellsW, layout.h);
          ctx.fillStyle = withAlpha(theme.volumeGold, 0.35);
          ctx.fillRect(cellsLeft, layout.y, cellsW, layout.h);
        } else if (heat > 0.55) {
          ctx.fillStyle = withAlpha(sideSolid, (heat - 0.55) * 0.5);
          ctx.fillRect(cellsLeft, layout.y, cellsW, layout.h);
        }
      }

      const label = formatScalpingOrderbookQtyByMode(vol, qtyFormat);
      if (!label) continue;
      ctx.fillStyle = readCssVar('--bds-static-white', '#ffffff');
      ctx.font = isMax && !isIcebergRow ? maxFont : font;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        label,
        Math.round(cellsLeft + textInsetX),
        Math.round(layout.y + layout.h / 2),
        Math.max(1, cellsW - textInsetX * 2),
      );
    }

    // Одна рамка на всю свечу: от верхней до нижней заполненной строки (пробелы внутри не рвут контур)
    if (
      filledRowIdx.size > 0 &&
      Number.isFinite(col.open) &&
      Number.isFinite(col.close) &&
      col.open > 0 &&
      col.close > 0
    ) {
      let minIdx = Number.POSITIVE_INFINITY;
      let maxIdx = Number.NEGATIVE_INFINITY;
      for (const idx of filledRowIdx) {
        if (idx < minIdx) minIdx = idx;
        if (idx > maxIdx) maxIdx = idx;
      }
      const top = rowLayout[minIdx]?.y;
      const bottomLayout = rowLayout[maxIdx];
      if (top != null && bottomLayout) {
        const candleColor = col.close >= col.open ? theme.bid : theme.ask;
        ctx.strokeStyle = candleColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(
          x + 0.5,
          top + 0.5,
          colW - 1,
          bottomLayout.y + bottomLayout.h - top - 1,
        );
      }
    }

    // Обводка POC поверх run-бордеров
    if (maxVolRowIdx.size > 0) {
      ctx.strokeStyle = theme.volumeGold;
      ctx.lineWidth = 1.5;
      for (const r of maxVolRowIdx) {
        const layout = rowLayout[r];
        if (!layout) continue;
        ctx.strokeRect(cellsLeft + 0.5, layout.y + 0.5, cellsW - 1, layout.h - 1);
      }
    }

    // Футер: итог / дельта / время
    const fy = ladderHeight;
    const rowH = footerH / 3;
    const totalBuy = Math.floor(col.totalBuy);
    const totalSell = Math.floor(col.totalSell);
    const delta = totalBuy - totalSell;

    ctx.fillStyle = theme.bg;
    ctx.fillRect(x + 1, fy, colW - 2, footerH);
    ctx.strokeStyle = theme.grid;
    ctx.beginPath();
    ctx.moveTo(x + 1, fy + 0.5);
    ctx.lineTo(x + colW - 1, fy + 0.5);
    ctx.stroke();

    ctx.font = footerFont;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const totalLabel = formatScalpingOrderbookQtyByMode(totalBuy + totalSell, qtyFormat);
    ctx.fillStyle = theme.muted;
    ctx.fillText(totalLabel || '0', x + textPad, fy + rowH * 0.5, colW - textPad * 2);

    const deltaBg = delta > 0 ? theme.tapeBuyBg : delta < 0 ? theme.tapeSellBg : theme.grid;
    ctx.fillStyle = deltaBg;
    ctx.fillRect(x + 1, fy + rowH, colW - 2, rowH);
    ctx.fillStyle = theme.fg;
    const deltaAbsLabel = formatScalpingOrderbookQtyByMode(Math.abs(delta), qtyFormat);
    const deltaLabel =
      delta > 0 ? `+${deltaAbsLabel}` : delta < 0 ? `-${deltaAbsLabel || '0'}` : '0';
    ctx.fillText(deltaLabel, x + textPad, fy + rowH * 1.5, colW - textPad * 2);

    const d = new Date(col.bucketStartMs);
    const pad = (n: number) => String(n).padStart(2, '0');
    const timeLabel =
      bucketMs < 60_000
        ? `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
        : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    ctx.fillStyle = theme.muted;
    ctx.fillText(timeLabel, x + textPad, fy + rowH * 2.5, colW - textPad * 2);
  }
}

/**
 * Полоска open→close слева от ячеек кластера.
 * Тело и тень по границам строк лестницы (не center→center).
 */
function drawClusterCandleStrip(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    stripW: number;
    ladderHeight: number;
    open: number;
    close: number;
    high: number;
    low: number;
    priceToRow: (price: number) => { y: number; h: number } | null;
    theme: ScalpingOrderbookTheme;
  },
): void {
  const { x, stripW, ladderHeight, open, close, high, low, priceToRow, theme } = opts;
  if (!(open > 0 && close > 0)) return;

  const rowOpen = priceToRow(open);
  const rowClose = priceToRow(close);
  const rowHigh = priceToRow(high);
  const rowLow = priceToRow(low);
  if (!rowOpen || !rowClose) return;

  const bull = close >= open;
  const bodyColor = bull ? theme.bid : theme.ask;
  const stripColor = bull ? theme.bid : theme.ask;

  // Фон полоски
  ctx.fillStyle = theme.bg;
  ctx.fillRect(x, 0, stripW, ladderHeight);

  // Тень high-low на полную высоту крайних строк
  if (rowHigh && rowLow) {
    const y1 = Math.min(rowHigh.y, rowLow.y);
    const y2 = Math.max(rowHigh.y + rowHigh.h, rowLow.y + rowLow.h);
    ctx.strokeStyle = stripColor;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + stripW / 2, y1);
    ctx.lineTo(x + stripW / 2, y2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Тело open-close: от верха верхней строки до низа нижней
  const bodyTop = Math.min(rowOpen.y, rowClose.y);
  const bodyBot = Math.max(rowOpen.y + rowOpen.h, rowClose.y + rowClose.h);
  const bodyH = Math.max(2, bodyBot - bodyTop);
  ctx.fillStyle = stripColor;
  ctx.fillRect(x + 0.5, bodyTop, stripW - 1, bodyH);

  // Левая обводка колонки цветом направления
  ctx.strokeStyle = bodyColor;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.moveTo(x + 0.5, 0);
  ctx.lineTo(x + 0.5, ladderHeight);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/**
 * Объём кластера для фильтра/отображения: лоты или деньги (quoteQty / notional).
 */
export function scalpingOrderbookClusterFilterVolume(
  cluster: ScalpingOrderbookTradeCluster,
  unit: ScalpingOrderbookVolumeUnit = 'lots',
): number {
  if (unit === 'notional') {
    if (Number.isFinite(cluster.quoteQty) && cluster.quoteQty > 0) return cluster.quoteQty;
    const markPrice = (cluster.minPrice + cluster.maxPrice) / 2;
    return scalpingOrderbookNotionalUsd(cluster.qty, markPrice);
  }
  return Number.isFinite(cluster.qty) && cluster.qty > 0 ? cluster.qty : 0;
}

/**
 * Оставляет кластеры с объёмом ≥ порога (лоты или деньги — по `unit`).
 */
export function filterScalpingOrderbookClustersByMinLots(
  clusters: readonly ScalpingOrderbookTradeCluster[],
  minVolume: number,
  unit: ScalpingOrderbookVolumeUnit = 'lots',
): ScalpingOrderbookTradeCluster[] {
  const min = Number.isFinite(minVolume) && minVolume > 0 ? minVolume : 0;
  if (!(min > 0)) return [...clusters];
  return clusters.filter((c) => scalpingOrderbookClusterFilterVolume(c, unit) >= min);
}

/**
 * Цена строки стакана под курсором (только зона книги справа, не лента).
 * Координаты — CSS-пиксели относительно виджета.
 */
/** Попадание указателя в ячейку цены лестницы. */
export interface ScalpingOrderbookPriceHit {
  /** Цена уровня */
  price: number;
  /** Сторона строки (bid / ask / empty) */
  side: ScalpingOrderbookLadderSide;
}

/**
 * Hit-test ячейки цены в зоне стакана (справа от ленты).
 * Учитывает {@link showClusterColumns} для смещения bookLeft.
 */
export function resolveScalpingOrderbookPriceAtPoint(opts: {
  /** X относительно виджета */
  x: number;
  /** Y относительно виджета */
  y: number;
  /** Ширина виджета */
  width: number;
  /** Высота виджета */
  height: number;
  /** Книга */
  book: ScalpingOrderbookBook | null;
  /** Центр лестницы */
  centerPrice?: number | null;
  /** Явный шаг */
  priceTick?: number | null;
  /** Единица объёма стакана */
  bookVolumeUnit?: ScalpingOrderbookVolumeUnit;
  /** Столбики кластеров слева (как на реплее) */
  showClusterColumns?: boolean;
  /** Число видимых столбиков (зум) */
  clusterColumnCount?: number;
  /** Рельс лимитки справа */
  showOrderRail?: boolean;
  /** Нижняя полоса позиции */
  showPositionBar?: boolean;
}): ScalpingOrderbookPriceHit | null {
  const {
    x,
    y,
    width,
    height,
    book,
    centerPrice = null,
    priceTick = null,
    bookVolumeUnit = 'lots',
    showClusterColumns = false,
    clusterColumnCount = SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
    showOrderRail = false,
    showPositionBar = false,
  } = opts;
  if (!(width > 0 && height > 0) || !(x >= 0 && y >= 0 && x <= width && y <= height)) {
    return null;
  }
  const pane = resolveScalpingOrderbookPaneLayout({
    width,
    height,
    showClusterColumns,
    clusterColumnCount,
    showOrderRail,
    showPositionBar,
  });
  const bookLeft = pane.bookLeft;
  if (x < bookLeft) return null;
  /** Клик по рельсу qty/✕ — не pick цены */
  const contentRight = bookLeft + pane.bookW - pane.orderRailW;
  if (showOrderRail && x >= contentRight) return null;
  if (pane.positionBarH > 0 && y >= height - pane.positionBarH) return null;

  const headerH = 0;
  const usable = Math.max(1, pane.ladderHeight - headerH);
  const rowCount = resolveScalpingOrderbookRowCount(usable);
  const ladder = buildScalpingOrderbookLadder(
    book,
    rowCount,
    null,
    centerPrice,
    bookVolumeUnit,
    priceTick,
  );
  if (!ladder.length) return null;
  const rowLayout = buildScalpingOrderbookRowLayout(headerH, pane.ladderHeight, ladder.length);
  for (let i = 0; i < ladder.length; i++) {
    const rowBox = rowLayout[i];
    const row = ladder[i];
    if (!rowBox || !row) continue;
    if (y >= rowBox.y && y < rowBox.y + rowBox.h) {
      if (!(row.price > 0)) return null;
      return { price: row.price, side: row.side };
    }
  }
  return null;
}

/**
 * Hit-test красного ✕ отмены лимитки в рельсе справа от цены.
 */
export function resolveScalpingOrderbookOrderCancelAtPoint(opts: {
  /** X относительно виджета */
  x: number;
  /** Y относительно виджета */
  y: number;
  /** Ширина виджета */
  width: number;
  /** Высота виджета */
  height: number;
  /** Книга */
  book: ScalpingOrderbookBook | null;
  /** Центр лестницы */
  centerPrice?: number | null;
  /** Явный шаг */
  priceTick?: number | null;
  /** Единица объёма стакана */
  bookVolumeUnit?: ScalpingOrderbookVolumeUnit;
  /** Столбики кластеров */
  showClusterColumns?: boolean;
  /** Число видимых столбиков (зум) */
  clusterColumnCount?: number;
  /** Нижняя полоса позиции */
  showPositionBar?: boolean;
  /** Рабочие лимитки */
  workingOrders: readonly ScalpingOrderbookWorkingOrderMarker[];
}): ScalpingOrderbookWorkingOrderMarker | null {
  const {
    x,
    y,
    width,
    height,
    book,
    centerPrice = null,
    priceTick = null,
    bookVolumeUnit = 'lots',
    showClusterColumns = false,
    clusterColumnCount = SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
    showPositionBar = false,
    workingOrders,
  } = opts;
  if (!workingOrders.length) return null;
  if (!(width > 0 && height > 0) || !(x >= 0 && y >= 0 && x <= width && y <= height)) {
    return null;
  }
  const pane = resolveScalpingOrderbookPaneLayout({
    width,
    height,
    showClusterColumns,
    clusterColumnCount,
    showOrderRail: true,
    showPositionBar,
  });
  if (!(pane.orderRailW > 0)) return null;
  if (pane.positionBarH > 0 && y >= height - pane.positionBarH) return null;
  const railLeft = pane.bookLeft + pane.bookW - pane.orderRailW;
  /** Зона ✕: после qty + gap */
  const cancelLeft =
    railLeft + WORKING_ORDER_RAIL_PAD + WORKING_ORDER_RAIL_QTY_W + WORKING_ORDER_RAIL_GAP;
  const cancelRight = cancelLeft + WORKING_ORDER_RAIL_CANCEL_W;
  if (x < cancelLeft || x > cancelRight) return null;

  const headerH = 0;
  const rowCount = resolveScalpingOrderbookRowCount(pane.ladderHeight);
  const ladder = buildScalpingOrderbookLadder(
    book,
    rowCount,
    null,
    centerPrice,
    bookVolumeUnit,
    priceTick,
  );
  if (!ladder.length) return null;
  const tick =
    priceTick != null && Number.isFinite(priceTick) && priceTick > 0
      ? priceTick
      : resolveScalpingOrderbookTick(book, null) ?? 0;
  const eps = tick > 0 ? tick / 2 : 1e-9;
  const cancelable = workingOrders.filter((o) => !o.draft);

  const stickyLayouts = layoutStickyWorkingOrderRows(
    pane.ladderHeight,
    partitionScalpingOrderbookStickyWorkingOrders(ladder, cancelable, eps),
  );
  for (let i = 0; i < stickyLayouts.length; i++) {
    const row = stickyLayouts[i];
    if (!row) continue;
    if (y >= row.y && y < row.y + row.h) return row.order;
  }

  const rowLayout = buildScalpingOrderbookRowLayout(headerH, pane.ladderHeight, ladder.length);
  for (let i = 0; i < ladder.length; i++) {
    const rowBox = rowLayout[i];
    const row = ladder[i];
    if (!rowBox || !row) continue;
    if (y >= rowBox.y && y < rowBox.y + rowBox.h) {
      return findScalpingOrderbookWorkingOrder(row.price, cancelable, eps);
    }
  }
  return null;
}

function trimZeros(raw: string): string {
  if (!raw.includes('.')) return raw;
  return raw.replace(/0+$/, '').replace(/\.$/, '');
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  maxWidth: number,
  lineHeight: number,
): void {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  const top = cy - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((l, i) => ctx.fillText(l, cx, top + i * lineHeight));
}

/**
 * Диапазон цен для оси Y ленты: по стакану, иначе по кластерам.
 * @deprecated лента берёт диапазон из лестницы стакана
 */
function resolveTapePriceRange(
  book: ScalpingOrderbookBook | null,
  clusters: readonly ScalpingOrderbookTradeCluster[],
): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  const levels = [
    ...(book?.bids ?? []).slice(0, SCALPING_ORDERBOOK_VISIBLE_LEVELS),
    ...(book?.asks ?? []).slice(0, SCALPING_ORDERBOOK_VISIBLE_LEVELS),
  ];
  for (const l of levels) {
    if (l.price < min) min = l.price;
    if (l.price > max) max = l.price;
  }
  if (!(max > min)) {
    for (const c of clusters) {
      if (c.minPrice < min) min = c.minPrice;
      if (c.maxPrice > max) max = c.maxPrice;
    }
  }
  if (!(max > min)) {
    return { min: 0, max: 1 };
  }
  const pad = (max - min) * 0.04;
  return { min: min - pad, max: max + pad };
}

/**
 * Y центра строки лестницы для цены (или null вне диапазона).
 */
export function priceToLadderRowCenterY(
  price: number,
  headerH: number,
  height: number,
  ladder: readonly ScalpingOrderbookLadderRow[],
): number | null {
  if (!ladder.length) return null;
  let bestIdx = 0;
  let bestDist = Math.abs(ladder[0].price - price);
  for (let i = 1; i < ladder.length; i++) {
    const dist = Math.abs(ladder[i].price - price);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  const layout = buildScalpingOrderbookRowLayout(headerH, height, ladder.length);
  const row = layout[bestIdx];
  if (!row) return null;
  return row.y + row.h / 2;
}

/** Ширина кликабельного бейджа сжатия (×N). */
export const SCALPING_ORDERBOOK_COMPRESSION_HIT_W = 28;

/**
 * Попадает ли точка в зону кластеров (столбики + футер) — для зума колёсиком / ПКМ ТФ.
 */
export function resolveScalpingOrderbookClusterPaneHit(opts: {
  x: number;
  y: number;
  width: number;
  height: number;
  showClusterColumns?: boolean;
  /** Ширина секции в колонках (drag) */
  clusterColumnCount?: number;
  showOrderRail?: boolean;
  showPositionBar?: boolean;
}): boolean {
  const {
    x,
    y,
    width,
    height,
    showClusterColumns = false,
    clusterColumnCount = SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
    showOrderRail = false,
    showPositionBar = false,
  } = opts;
  if (!showClusterColumns) return false;
  if (!(width > 0 && height > 0) || !(x >= 0 && y >= 0 && x <= width && y <= height)) {
    return false;
  }
  const pane = resolveScalpingOrderbookPaneLayout({
    width,
    height,
    showClusterColumns: true,
    clusterColumnCount,
    showOrderRail,
    showPositionBar,
  });
  if (!(pane.clusterW > 0)) return false;
  const bottom = pane.ladderHeight + pane.footerH;
  return (
    x >= pane.clusterLeft &&
    x < pane.clusterLeft + pane.clusterW &&
    y >= 0 &&
    y < bottom
  );
}

/**
 * Попадает ли точка в хитбокс drag-ресайза правого края зоны кластеров.
 */
export function resolveScalpingOrderbookClusterResizeHit(opts: {
  x: number;
  y: number;
  width: number;
  height: number;
  showClusterColumns?: boolean;
  /** Ширина секции в колонках (drag) */
  clusterColumnCount?: number;
  showOrderRail?: boolean;
  showPositionBar?: boolean;
  /** Полуширина зоны захвата, px */
  hitPx?: number;
}): boolean {
  const {
    x,
    y,
    width,
    height,
    showClusterColumns = false,
    clusterColumnCount = SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
    showOrderRail = false,
    showPositionBar = false,
    hitPx = SCALPING_ORDERBOOK_CLUSTER_RESIZE_HIT_PX,
  } = opts;
  if (!showClusterColumns) return false;
  if (!(width > 0 && height > 0) || !(x >= 0 && y >= 0 && x <= width && y <= height)) {
    return false;
  }
  const pane = resolveScalpingOrderbookPaneLayout({
    width,
    height,
    showClusterColumns: true,
    clusterColumnCount,
    showOrderRail,
    showPositionBar,
  });
  if (!(pane.clusterW > 0)) return false;
  const bottom = pane.ladderHeight + pane.footerH;
  if (!(y >= 0 && y < bottom)) return false;
  const edge = pane.clusterLeft + pane.clusterW;
  return Math.abs(x - edge) <= hitPx;
}

/**
 * Общий хитбокс кнопок шапки ленты (TV / Σ / ×N).
 */
function hitScalpingOrderbookTapeBadge(
  opts: {
    x: number;
    y: number;
    width: number;
    height: number;
    showClusterColumns?: boolean;
    clusterColumnCount?: number;
    showOrderRail?: boolean;
    showPositionBar?: boolean;
  },
  kind: 'chart' | 'cumulative' | 'compression',
): boolean {
  const {
    x,
    y,
    width,
    height,
    showClusterColumns = false,
    clusterColumnCount = SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
    showOrderRail = false,
    showPositionBar = false,
  } = opts;
  if (!(width > 0 && height > 0) || !(x >= 0 && y >= 0 && x <= width && y <= height)) {
    return false;
  }
  const pane = resolveScalpingOrderbookPaneLayout({
    width,
    height,
    showClusterColumns,
    clusterColumnCount,
    showOrderRail,
    showPositionBar,
  });
  if (!(pane.tapeW > 8)) return false;
  if (y > SCALPING_ORDERBOOK_TAPE_METRICS_H) return false;
  const leftPad = 4;
  const hit =
    kind === 'chart'
      ? resolveScalpingOrderbookChartBadgeRect({ tapeLeft: pane.tapeLeft, leftPad })
      : kind === 'cumulative'
        ? resolveScalpingOrderbookCumulativeBadgeRect({ tapeLeft: pane.tapeLeft, leftPad })
        : resolveScalpingOrderbookCompressionBadgeRect({
            tapeLeft: pane.tapeLeft,
            tapeW: pane.tapeW,
            metricsH: SCALPING_ORDERBOOK_TAPE_METRICS_H,
            leftPad,
          });
  return x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h;
}

/**
 * Хитбокс кнопки графика (TV) над ×N.
 */
export function resolveScalpingOrderbookChartControlHit(opts: {
  x: number;
  y: number;
  width: number;
  height: number;
  showClusterColumns?: boolean;
  clusterColumnCount?: number;
  showOrderRail?: boolean;
  showPositionBar?: boolean;
}): boolean {
  return hitScalpingOrderbookTapeBadge(opts, 'chart');
}

/**
 * Хитбокс кнопки аккумулятивных объёмов (Σ) рядом с TV.
 */
export function resolveScalpingOrderbookCumulativeControlHit(opts: {
  x: number;
  y: number;
  width: number;
  height: number;
  showClusterColumns?: boolean;
  clusterColumnCount?: number;
  showOrderRail?: boolean;
  showPositionBar?: boolean;
}): boolean {
  return hitScalpingOrderbookTapeBadge(opts, 'cumulative');
}

/**
 * Хитбокс бейджа сжатия ×N (координаты виджета).
 */
export function resolveScalpingOrderbookCompressionControlHit(opts: {
  x: number;
  y: number;
  width: number;
  height: number;
  showClusterColumns?: boolean;
  /** Число видимых столбиков (зум) */
  clusterColumnCount?: number;
  showOrderRail?: boolean;
  showPositionBar?: boolean;
}): boolean {
  return hitScalpingOrderbookTapeBadge(opts, 'compression');
}

/** Отступ над/между кнопками TV и ×N, px. */
export const SCALPING_ORDERBOOK_COMPRESSION_PAD_Y = 4;
/** Высота зоны кнопки TV / ×N (текст + хитбокс), px. */
export const SCALPING_ORDERBOOK_COMPRESSION_H = 16;
/** Ширина кликабельной кнопки графика (TV). */
export const SCALPING_ORDERBOOK_CHART_HIT_W = 28;
/** Ширина кликабельной кнопки аккумулятивных объёмов (Σ). */
export const SCALPING_ORDERBOOK_CUMULATIVE_HIT_W = 22;
/** Зазор между TV и Σ, px. */
export const SCALPING_ORDERBOOK_CUMULATIVE_GAP = 4;

/**
 * Прямоугольник кнопки графика (TV): слева сверху, над ×N.
 */
export function resolveScalpingOrderbookChartBadgeRect(opts: {
  tapeLeft: number;
  leftPad: number;
}): { x: number; y: number; w: number; h: number } {
  const padL = Math.max(2, opts.leftPad);
  return {
    x: opts.tapeLeft + padL,
    y: SCALPING_ORDERBOOK_COMPRESSION_PAD_Y,
    w: SCALPING_ORDERBOOK_CHART_HIT_W,
    h: SCALPING_ORDERBOOK_COMPRESSION_H,
  };
}

/**
 * Прямоугольник кнопки Σ: справа от TV, в одном ряду.
 */
export function resolveScalpingOrderbookCumulativeBadgeRect(opts: {
  tapeLeft: number;
  leftPad: number;
}): { x: number; y: number; w: number; h: number } {
  const chart = resolveScalpingOrderbookChartBadgeRect(opts);
  return {
    x: chart.x + chart.w + SCALPING_ORDERBOOK_CUMULATIVE_GAP,
    y: chart.y,
    w: SCALPING_ORDERBOOK_CUMULATIVE_HIT_W,
    h: chart.h,
  };
}

/**
 * Прямоугольник кнопки ×N: слева под кнопкой TV, над «Ср. объём/с».
 */
export function resolveScalpingOrderbookCompressionBadgeRect(opts: {
  tapeLeft: number;
  tapeW: number;
  metricsH: number;
  leftPad: number;
  /** Отступ справа (кнопка настроек) — оставлен для совместимости */
  rightPad?: number;
}): { x: number; y: number; w: number; h: number } {
  const { tapeLeft, leftPad } = opts;
  void opts.tapeW;
  void opts.metricsH;
  void opts.rightPad;
  const padL = Math.max(2, leftPad);
  const w = SCALPING_ORDERBOOK_COMPRESSION_HIT_W;
  const h = SCALPING_ORDERBOOK_COMPRESSION_H;
  const x = tapeLeft + padL;
  const y =
    SCALPING_ORDERBOOK_COMPRESSION_PAD_Y +
    SCALPING_ORDERBOOK_COMPRESSION_H +
    SCALPING_ORDERBOOK_COMPRESSION_PAD_Y;
  return { x, y, w, h };
}

/**
 * Шапка метрик над секцией сделок: ср. объём/с, сжатие ×N, объём за последнюю секунду.
 */
function drawTapeVolumeMetrics(
  ctx: CanvasRenderingContext2D,
  opts: {
    /** Левый край ленты */
    left: number;
    /** Ширина */
    width: number;
    /** Высота шапки */
    height: number;
    /** Тема */
    theme: ScalpingOrderbookTheme;
    /** Метрики */
    rates: {
      volumePerSec: number;
      avgVolumePerSec: number;
      avgWindowSec: number;
    };
    /** Формат чисел */
    qtyFormat: ScalpingOrderbookQtyFormat;
    /** Отступ слева */
    leftPad?: number;
    /** Отступ справа под кнопку настроек */
    rightPad?: number;
    /** Сжатие лестницы (×1…×10) */
    bookCompression?: number;
    /** Hover на ×N */
    hoverCompression?: boolean;
    /** Встроенный график открыт */
    embeddedChartOpen?: boolean;
    /** Hover на кнопке TV */
    hoverChart?: boolean;
    /** Аккумулятивные объёмы включены */
    bookCumulativeVolumes?: boolean;
    /** Hover на кнопке Σ */
    hoverCumulative?: boolean;
  },
): void {
  const {
    left,
    width,
    height,
    theme,
    rates,
    qtyFormat,
    leftPad = 4,
    rightPad = SCALPING_ORDERBOOK_SETTINGS_RIGHT_PAD,
    bookCompression = SCALPING_ORDERBOOK_DEFAULT_COMPRESSION,
    hoverCompression = false,
    embeddedChartOpen = false,
    hoverChart = false,
    bookCumulativeVolumes = false,
    hoverCumulative = false,
  } = opts;
  if (!(width > 8) || !(height > 0)) return;

  const compression = normalizeScalpingOrderbookCompression(bookCompression);

  ctx.save();
  // Только текст/кнопки поверх шариков — без заливки «панели».

  const padL = Math.max(2, leftPad);
  const padR = Math.max(0, rightPad);
  // «Ср. объём/с» / «Объём/с» временно скрыты — оставляем только TV, Σ и ×N.
  void rates;
  void qtyFormat;
  void height;

  const chartBadge = resolveScalpingOrderbookChartBadgeRect({
    tapeLeft: left,
    leftPad: padL,
  });
  const cumulativeBadge = resolveScalpingOrderbookCumulativeBadgeRect({
    tapeLeft: left,
    leftPad: padL,
  });
  const badge = resolveScalpingOrderbookCompressionBadgeRect({
    tapeLeft: left,
    tapeW: width,
    metricsH: SCALPING_ORDERBOOK_TAPE_METRICS_H,
    leftPad: padL,
    rightPad: padR,
  });

  ctx.font = '14px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = embeddedChartOpen ? theme.primary : hoverChart ? theme.fg : theme.muted;
  ctx.fillText('TV', chartBadge.x, chartBadge.y + chartBadge.h / 2);

  ctx.fillStyle = bookCumulativeVolumes
    ? theme.primary
    : hoverCumulative
      ? theme.fg
      : theme.muted;
  ctx.fillText('Σ', cumulativeBadge.x, cumulativeBadge.y + cumulativeBadge.h / 2);

  ctx.fillStyle = hoverCompression ? theme.fg : theme.muted;
  ctx.fillText(`×${compression}`, badge.x, badge.y + badge.h / 2);
  ctx.restore();
}

/**
 * Заливка строк L/K в ленте принтов + дата уровня слева.
 */
function drawTapeLevelBands(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    headerH: number;
    ladderBodyH: number;
    ladder: readonly ScalpingOrderbookLadderRow[];
    theme: ScalpingOrderbookTheme;
    visualLevels: readonly ScalpingOrderbookLevelMark[];
    signalLevels: readonly ScalpingOrderbookLevelMark[];
    priceMatchEps: number;
    skipOpaqueFills?: boolean;
    geometrySink?: ScalpingOrderbookGeometrySink;
    /** Рисовать заливку строки (по умолчанию да) */
    paintFill?: boolean;
    /** Рисовать дату (по умолчанию да) */
    paintDates?: boolean;
  },
): void {
  const {
    left,
    width,
    headerH,
    ladderBodyH,
    ladder,
    theme,
    visualLevels,
    signalLevels,
    priceMatchEps,
    skipOpaqueFills = false,
    geometrySink,
    paintFill = true,
    paintDates = true,
  } = opts;
  if (!(width > 0) || !(ladderBodyH > 0) || !ladder.length) return;
  if (!visualLevels.length && !signalLevels.length) return;
  if (!paintFill && !paintDates) return;

  const layoutHeight = headerH + ladderBodyH;
  const rowLayout = buildScalpingOrderbookRowLayout(headerH, layoutHeight, ladder.length);
  const eps = priceMatchEps > 0 ? priceMatchEps : 1e-9;
  const font = '9px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const textPad = 3;

  type TapeLevelRow = {
    layout: { y: number; h: number };
    bg: string;
    dateColor: string;
    dateLabel: string;
  };
  const rows: TapeLevelRow[] = [];

  for (let i = 0; i < ladder.length; i++) {
    const row = ladder[i];
    const layout = rowLayout[i];
    if (!row || !layout || layout.h <= 0) continue;
    const signal = signalLevels.find(
      (mark) => Number.isFinite(mark.price) && Math.abs(mark.price - row.price) <= eps,
    );
    if (signal) {
      rows.push({
        layout,
        bg: theme.signalLevelBg,
        dateColor: DEFAULT_SIGNAL_LEVEL_DATE,
        dateLabel: formatScalpingOrderbookLevelDate(signal.createdAtMs),
      });
      continue;
    }
    const visual = visualLevels.find(
      (mark) => Number.isFinite(mark.price) && Math.abs(mark.price - row.price) <= eps,
    );
    if (visual) {
      rows.push({
        layout,
        bg: theme.visualLevelBg,
        dateColor: DEFAULT_VISUAL_LEVEL_DATE,
        dateLabel: formatScalpingOrderbookLevelDate(visual.createdAtMs),
      });
    }
  }
  if (!rows.length) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, headerH, width, ladderBodyH);
  ctx.clip();

  if (paintFill) {
    for (const item of rows) {
      const { y, h } = item.layout;
      if (!skipOpaqueFills) {
        ctx.fillStyle = item.bg;
        ctx.fillRect(left, y, width, h);
      } else if (geometrySink) {
        geometrySink.pushQuad(left, y, width, h, item.bg);
      }
    }
  }

  if (paintDates) {
    ctx.font = font;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const item of rows) {
      if (!item.dateLabel) continue;
      const cy = item.layout.y + item.layout.h / 2;
      ctx.fillStyle = item.dateColor;
      ctx.fillText(
        item.dateLabel,
        left + width - textPad,
        Math.round(cy),
        Math.max(1, width - textPad * 2),
      );
    }
  }

  ctx.restore();
}

/**
 * Горизонтальная сетка цены только в ленте принтов:
 * каждые 10 пунктов — слабая линия, каждые 50 — жирнее.
 */
function drawTapePriceGrid(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    /** Высота шапки — как у стакана, чтобы Y совпадал */
    headerH: number;
    /** Высота лестницы, px */
    ladderBodyH: number;
    ladder: readonly ScalpingOrderbookLadderRow[];
    /** Шаг цены инструмента (1 пункт = minstep) */
    priceTick: number;
    theme: ScalpingOrderbookTheme;
  },
): void {
  const { left, width, headerH, ladderBodyH, ladder, priceTick, theme } = opts;
  if (!(width > 0) || !(ladderBodyH > 0) || !ladder.length || !(priceTick > 0)) return;

  const layoutHeight = headerH + ladderBodyH;
  const rowLayout = buildScalpingOrderbookRowLayout(headerH, layoutHeight, ladder.length);
  const minorPoints = SCALPING_ORDERBOOK_TAPE_GRID_MINOR_POINTS;
  const majorPoints = SCALPING_ORDERBOOK_TAPE_GRID_MAJOR_POINTS;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, headerH, width, ladderBodyH);
  ctx.clip();

  for (let i = 0; i < ladder.length; i++) {
    const row = ladder[i];
    const layout = rowLayout[i];
    if (!row || !layout) continue;
    const key = Math.round(row.price / priceTick);
    if (key % minorPoints !== 0) continue;
    const isMajor = key % majorPoints === 0;
    const y = Math.round(layout.y + layout.h / 2) + 0.5;
    ctx.strokeStyle = isMajor ? withAlpha(theme.grid, 0.9) : withAlpha(theme.grid, 0.4);
    ctx.lineWidth = isMajor ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(left + width, y);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Лента: шарики стоят на месте; сдвиг влево при новой сделке — плавно за
 * {@link SCALPING_ORDERBOOK_TAPE_SHIFT_MS}.
 * Центры соседних по времени сделок соединены серой линией (как грани секций).
 * Цвет шарика = сторона, подпись = объём.
 * @returns true — анимация ещё идёт, нужна следующая отрисовка
 */
function drawTapeBubbles(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    height: number;
    /** Высота шапки — как у стакана, чтобы Y совпадал */
    headerH: number;
    clusters: readonly ScalpingOrderbookTradeCluster[];
    theme: ScalpingOrderbookTheme;
    /** Лестница стакана — для Y тиков по центру строки */
    ladder: readonly ScalpingOrderbookLadderRow[];
    /** Высота лестницы (на всю область виджета), px */
    ladderBodyH: number;
    /** Единица объёма на шариках */
    volumeUnit: ScalpingOrderbookVolumeUnit;
    /** Формат числа на шариках */
    qtyFormat?: ScalpingOrderbookQtyFormat;
    /** Состояние анимации (на canvas) */
    tapeAnim?: ScalpingOrderbookTapeAnimState;
    /** Не заливать шарики (WebGL overlay) */
    skipOpaqueFills?: boolean;
    /** Сбор заливок шариков для WebGL */
    geometrySink?: ScalpingOrderbookGeometrySink;
    /** Показывать объём тиков от (ниже — фильтр) */
    minVolumeFilter?: number;
    /**
     * Скрывать тики ниже порога.
     * false — рисовать кружок/овал обычного размера без цифр.
     */
    hideFilteredTicks?: boolean;
  },
): boolean {
  const {
    left,
    width,
    headerH,
    clusters,
    theme,
    ladder,
    ladderBodyH,
    volumeUnit,
    qtyFormat = 'compact',
    minVolumeFilter = 0,
    hideFilteredTicks = false,
    tapeAnim,
    skipOpaqueFills = false,
    geometrySink,
  } = opts;
  const layoutHeight = headerH + ladderBodyH;

  if (!(width > 8) || !ladder.length || clusters.length === 0) return false;

  type TapeItem = {
    cluster: ScalpingOrderbookTradeCluster;
    /** Подпись объёма внутри шарика */
    label: string;
    rx: number;
    ry: number;
    cy: number;
  };

  // Старые → новые: новый шарик справа; предыдущие сдвигаются влево только при добавлении
  const visible = [...clusters].sort(compareScalpingOrderbookTapeClusters);

  const fontSizePx = 11;
  const tapeFont = `${fontSizePx}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  ctx.font = tapeFont;
  /** Зазор от глифа до обводки — минимальный, радиус растёт с шириной цифр */
  const padInside = 1.5;
  const volumeFilter =
    Number.isFinite(minVolumeFilter) && minVolumeFilter > 0 ? minVolumeFilter : 0;
  /** Ширина «обычного» шарика без цифр (как одна цифра). */
  const normalTextW = ctx.measureText('0').width;

  const items: TapeItem[] = [];
  for (const c of visible) {
    const markPrice =
      c.qty > 0 && c.quoteQty > 0 ? c.quoteQty / c.qty : (c.minPrice + c.maxPrice) / 2;
    const displayQty =
      volumeUnit === 'lots'
        ? Math.floor(c.qty > 0 ? c.qty : 0)
        : c.quoteQty > 0
          ? Math.floor(c.quoteQty)
          : scalpingOrderbookNotionalUsd(c.qty, markPrice);
    if (!(displayQty > 0)) continue;
    const filterVolume = scalpingOrderbookClusterFilterVolume(c, volumeUnit);
    const belowFilter = volumeFilter > 0 && filterVolume < volumeFilter;
    if (belowFilter && hideFilteredTicks) continue;
    const cy = priceToLadderRowCenterY(markPrice, headerH, layoutHeight, ladder);
    if (cy == null) continue;
    const label = belowFilter ? '' : formatScalpingOrderbookQtyByMode(displayQty, qtyFormat);
    const textW = belowFilter ? normalTextW : ctx.measureText(label || '0').width;
    // Овал: rx по тексту, ry докрывает min/max цены кластера (свип 12.3275→12.335 и т.п.).
    const { rx, ry } = resolveScalpingOrderbookTapeBubbleRadii({
      textW,
      fontSizePx,
      padInside,
      centerY: cy,
      minPriceY: priceToLadderRowCenterY(c.minPrice, headerH, layoutHeight, ladder),
      maxPriceY: priceToLadderRowCenterY(c.maxPrice, headerH, layoutHeight, ladder),
    });
    items.push({ cluster: c, label, rx, ry, cy });
  }
  if (!items.length) return false;

  const innerPad = 4;
  /** Доля ширины шарика, на которую следующий накладывается (~50%). */
  const overlapRatio = 0.5;
  const laneRight = left + width;

  // Раскладка справа налево: новейший у правого края; затем chrono: старые → новые.
  type PlacedTapeItem = TapeItem & { /** Центр шарика по X */ x: number };
  const placedNewestFirst: PlacedTapeItem[] = [];
  let cursorX = laneRight - innerPad;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const x = cursorX - item.rx;
    if (x + item.rx < left) break;
    placedNewestFirst.push({ ...item, x });
    // Шаг влево = ширина × (1 − overlap): при 50% центр текущего = правый край следующего
    cursorX = x + item.rx - item.rx * 2 * (1 - overlapRatio);
  }
  if (!placedNewestFirst.length) return false;
  const placed = placedNewestFirst.slice().reverse();

  let animating = false;
  if (tapeAnim) {
    /** Стена времени — сдвиг 50 мс не зависит от playhead реплея. */
    const frameNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const liveKeys = new Set<string>();
    const moveEps = 0.25;
    for (let i = 0; i < placed.length; i++) {
      const item = placed[i];
      const key = scalpingOrderbookTapeClusterKey(item.cluster);
      liveKeys.add(key);
      const targetX = item.x;
      const targetCy = item.cy;
      let tr = tapeAnim.transitions.get(key);
      const prev = tapeAnim.positions.get(key);

      if (tr && (Math.abs(tr.toX - targetX) > moveEps || Math.abs(tr.toCy - targetCy) > moveEps)) {
        const elapsed = frameNow - tr.startMs;
        const p = easeScalpingOrderbookSmooth(elapsed / SCALPING_ORDERBOOK_SMOOTH_MS);
        const curX = tr.fromX + (tr.toX - tr.fromX) * p;
        const curCy = tr.fromCy + (tr.toCy - tr.fromCy) * p;
        tr = {
          fromX: curX,
          toX: targetX,
          fromCy: curCy,
          toCy: targetCy,
          startMs: frameNow,
        };
        tapeAnim.transitions.set(key, tr);
      } else if (
        !tr &&
        prev &&
        (Math.abs(prev.x - targetX) > moveEps || Math.abs(prev.cy - targetCy) > moveEps)
      ) {
        tr = {
          fromX: prev.x,
          toX: targetX,
          fromCy: prev.cy,
          toCy: targetCy,
          startMs: frameNow,
        };
        tapeAnim.transitions.set(key, tr);
      }

      if (tr) {
        const t = (frameNow - tr.startMs) / SCALPING_ORDERBOOK_SMOOTH_MS;
        if (t >= 1) {
          item.x = tr.toX;
          item.cy = tr.toCy;
          tapeAnim.transitions.delete(key);
        } else {
          const e = easeScalpingOrderbookSmooth(t);
          item.x = tr.fromX + (tr.toX - tr.fromX) * e;
          item.cy = tr.fromCy + (tr.toCy - tr.fromCy) * e;
          animating = true;
        }
      }
      tapeAnim.positions.set(key, { x: item.x, cy: item.cy });
    }
    for (const key of [...tapeAnim.positions.keys()]) {
      if (!liveKeys.has(key)) {
        tapeAnim.positions.delete(key);
        tapeAnim.transitions.delete(key);
      }
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, headerH, width, ladderBodyH);
  ctx.clip();
  ctx.globalAlpha = 1;
  geometrySink?.setCircleClip?.(left, headerH, width, ladderBodyH);

  // Линия пути сделок под шариками — тот же цвет, что грани секций.
  if (placed.length >= 2) {
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(placed[0].x, placed[0].cy);
    for (let i = 1; i < placed.length; i++) {
      ctx.lineTo(placed[i].x, placed[i].cy);
    }
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = tapeFont;

  for (const item of placed) {
    const bubbleColor = item.cluster.side === 'buy' ? theme.tapeBuyBg : theme.tapeSellBg;
    ctx.strokeStyle = readCssVar('--bds-static-black', '#000000');
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(item.x, item.cy, item.rx, item.ry, 0, 0, Math.PI * 2);
    if (!skipOpaqueFills) {
      // Непрозрачная подложка = фон стакана, чтобы soft не смешивался с нижними шариками
      ctx.fillStyle = theme.bg;
      ctx.fill();
      ctx.fillStyle = bubbleColor;
      ctx.fill();
    } else if (geometrySink) {
      geometrySink.pushCircle(item.x, item.cy, item.rx, item.ry, theme.bg);
      geometrySink.pushCircle(item.x, item.cy, item.rx, item.ry, bubbleColor);
    }
    ctx.stroke();

    if (item.label) {
      ctx.fillStyle = readCssVar('--bds-static-white', '#ffffff');
      // +0.5: monospace middle baseline визуально чуть выше центра шарика
      ctx.fillText(item.label, item.x, item.cy + 0.5);
    }
  }

  ctx.restore();
  return animating;
}

/**
 * Лестница стакана. При bookAnim — объёмы плавно за {@link SCALPING_ORDERBOOK_SMOOTH_MS}.
 * @returns true — анимация объёмов ещё идёт
 */
function drawBook(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    height: number;
    headerH: number;
    ladder: readonly ScalpingOrderbookLadderRow[];
    theme: ScalpingOrderbookTheme;
    /** Порог полной золотой полосы */
    volumeGoldMax: number;
    /** Порог крупного объёма 1 (0 — выкл.) */
    largeVolume1?: number;
    /** Порог крупного объёма 2 (0 — выкл.) */
    largeVolume2?: number;
    /** Формат числа объёма */
    qtyFormat?: ScalpingOrderbookQtyFormat;
    /** Цены айсбергов */
    icebergPrices?: readonly number[];
    /** Цены плотностей */
    densityPrices?: readonly number[];
    /** Визуальные уровни L */
    visualLevelPrices?: readonly number[];
    /** Сигнальные уровни K */
    signalLevelPrices?: readonly number[];
    /** Диапазон PnL позиции */
    positionPnlBand?: {
      lowPrice: number;
      highPrice: number;
      tone: 'profit' | 'loss';
    } | null;
    /** Цена под курсором */
    hoverPrice?: number | null;
    /** Рабочие лимитки */
    workingOrders?: readonly ScalpingOrderbookWorkingOrderMarker[];
    /** Ширина рельса qty+✕ */
    orderRailW?: number;
    /** Допуск сравнения цены с айсбергом / плотностью / позицией */
    priceMatchEps?: number;
    /** Анимация объёмов */
    bookAnim?: ScalpingOrderbookBookAnimState;
    /** Dirty-redraw строк (2D) */
    bookDrawCache?: ScalpingOrderbookBookDrawCache;
    /** Не заливать фоны/полосы (WebGL overlay) */
    skipOpaqueFills?: boolean;
    /** Сбор фонов/полос для WebGL */
    geometrySink?: ScalpingOrderbookGeometrySink;
  },
): boolean {
  const {
    left,
    width,
    height,
    headerH,
    ladder,
    theme,
    volumeGoldMax,
    largeVolume1 = 0,
    largeVolume2 = 0,
    qtyFormat = 'compact',
    icebergPrices = [],
    densityPrices = [],
    visualLevelPrices = [],
    signalLevelPrices = [],
    positionPnlBand = null,
    hoverPrice = null,
    workingOrders = [],
    orderRailW = 0,
    priceMatchEps,
    bookAnim,
    bookDrawCache,
    skipOpaqueFills = false,
    geometrySink,
  } = opts;
  /** Внешний отступ справа от сегмента цены (перед рельсом) */
  const padRight = 2;
  /** Внутренний отступ в сегменте цены (одинаковый слева и справа от текста) */
  const priceColPad = 4;
  const rowLayout = buildScalpingOrderbookRowLayout(headerH, height, ladder.length);
  const tick = inferScalpingOrderbookFillTick(ladder.map((r) => r.price));
  const priceDecimals = countScalpingOrderbookPriceDecimals(tick);
  const eps =
    priceMatchEps != null && Number.isFinite(priceMatchEps) && priceMatchEps > 0
      ? priceMatchEps
      : tick > 0
        ? tick / 2
        : 1e-9;

  const contentW = Math.max(0, width - Math.max(0, orderRailW));
  /** Общий шрифт лестницы — после рельса лимитки его нужно восстановить (save/restore в drawLevelRow). */
  const bookFont = '11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.font = bookFont;

  const layoutKey = [
    left,
    width,
    height,
    headerH,
    ladder.length,
    priceDecimals,
    volumeGoldMax,
    largeVolume1,
    largeVolume2,
    qtyFormat,
    orderRailW,
    theme.bg,
    theme.fg,
    theme.bid,
    theme.ask,
    theme.bidBg,
    theme.askBg,
    theme.bidBestBg,
    theme.askBestBg,
    theme.icebergBg,
    theme.densityBg,
    theme.visualLevelBg,
    theme.signalLevelBg,
  ].join('|');
  const priceSig = ladder.map((r) => r.price).join(',');
  const canReusePriceCol =
    bookDrawCache != null &&
    bookDrawCache.layoutKey === layoutKey &&
    bookDrawCache.priceSig === priceSig &&
    bookDrawCache.priceColW > 0;

  let priceColW: number;
  if (canReusePriceCol) {
    priceColW = bookDrawCache.priceColW;
  } else {
    let maxPriceTextW = 0;
    for (let i = 0; i < ladder.length; i++) {
      const label = formatScalpingOrderbookPrice(ladder[i].price, priceDecimals);
      const w = ctx.measureText(label).width;
      if (w > maxPriceTextW) maxPriceTextW = w;
    }
    priceColW = Math.min(
      Math.max(0, contentW - padRight),
      Math.max(priceColPad * 2 + 8, priceColPad * 2 + maxPriceTextW),
    );
  }
  /** Зона объёма: вся оставшаяся ширина слева от цены (полная полоска = полная зона). */
  const volumeColW = Math.max(0, contentW - padRight - priceColW);

  let animating = false;
  const frameNow =
    bookAnim && typeof performance !== 'undefined' ? performance.now() : Date.now();
  const liveKeys = bookAnim ? new Set<string>() : null;
  const useDirty = bookDrawCache != null && !skipOpaqueFills && !geometrySink;
  const layoutChanged = !useDirty || bookDrawCache.layoutKey !== layoutKey;
  const fullBookW = Math.max(width, contentW + Math.max(0, orderRailW));

  const clearBookRow = (y: number, h: number) => {
    ctx.clearRect(left, y, fullBookW, h);
    ctx.fillStyle = theme.bg;
    ctx.fillRect(left, y, fullBookW, h);
  };

  if (!useDirty || layoutChanged) {
    ctx.clearRect(left, 0, fullBookW, height);
    if (!skipOpaqueFills) {
      ctx.fillStyle = theme.bg;
      ctx.fillRect(left, 0, fullBookW, height);
    }
    if (bookDrawCache) {
      bookDrawCache.rowKeys.length = 0;
    }
  }

  const nextRowKeys: string[] = useDirty ? new Array(ladder.length) : [];

  for (let i = 0; i < ladder.length; i++) {
    const row = ladder[i];
    const layout = rowLayout[i];
    if (!layout || layout.h <= 0) break;
    const positionTone = resolveScalpingOrderbookPositionPnlTone(row.price, positionPnlBand, eps);
    // Айс важнее тона позиции: иначе avg/PnL-полоса прячет синюю подсветку (CNYRUB_TOM tape).
    const isIceberg = isScalpingOrderbookMarkedPrice(row.price, icebergPrices, eps);
    const isSignalLevel =
      !isIceberg && isScalpingOrderbookMarkedPrice(row.price, signalLevelPrices, eps);
    const isVisualLevel =
      !isIceberg &&
      !isSignalLevel &&
      isScalpingOrderbookMarkedPrice(row.price, visualLevelPrices, eps);
    const isDensity =
      !isIceberg &&
      !isSignalLevel &&
      !isVisualLevel &&
      !positionTone &&
      isScalpingOrderbookMarkedPrice(row.price, densityPrices, eps);
    const isHover =
      hoverPrice != null && Number.isFinite(hoverPrice) && Math.abs(row.price - hoverPrice) <= eps;
    const order = findScalpingOrderbookWorkingOrder(row.price, workingOrders, eps);
    let barQty = row.qty;
    if (bookAnim) {
      const key = scalpingOrderbookBookLevelKey(row.price);
      if (key) liveKeys!.add(key);
      const animated = resolveScalpingOrderbookAnimatedQty(bookAnim, row.price, row.qty, frameNow);
      barQty = animated.qty;
      if (animated.animating) animating = true;
    }
    const rowKey = useDirty
      ? scalpingOrderbookBookRowDrawKey({
          price: row.price,
          qty: row.qty,
          barQty,
          side: row.side,
          isBest: row.isBest,
          isIceberg,
          isDensity,
          isVisualLevel,
          isSignalLevel,
          positionTone,
          isHover,
          orderId: order?.id != null ? String(order.id) : '',
          orderQty: order?.qty ?? 0,
          y: layout.y,
          h: layout.h,
        })
      : '';
    if (useDirty) {
      nextRowKeys[i] = rowKey;
      if (!layoutChanged && bookDrawCache.rowKeys[i] === rowKey) {
        continue;
      }
      clearBookRow(layout.y, layout.h);
    }
    drawLevelRow(ctx, {
      left,
      width: contentW,
      y: layout.y,
      rowH: layout.h,
      price: row.price,
      qty: row.qty,
      barQty,
      side: row.side,
      theme,
      padRight,
      volumeColW,
      priceColW,
      priceColPad,
      priceDecimals,
      volumeGoldMax,
      largeVolume1,
      largeVolume2,
      qtyFormat,
      isIceberg,
      isDensity,
      isVisualLevel,
      isSignalLevel,
      positionTone,
      isBest: row.isBest,
      isHover,
      workingOrder: order,
      orderRailLeft: left + contentW,
      orderRailW,
      skipOpaqueFills,
      geometrySink,
    });
  }

  if (bookDrawCache) {
    bookDrawCache.layoutKey = layoutKey;
    bookDrawCache.priceSig = priceSig;
    bookDrawCache.priceColW = priceColW;
    if (useDirty) {
      bookDrawCache.rowKeys = nextRowKeys;
    } else {
      bookDrawCache.rowKeys.length = 0;
    }
  }

  if (bookAnim && liveKeys) {
    for (const key of [...bookAnim.qtys.keys()]) {
      if (!liveKeys.has(key)) {
        bookAnim.qtys.delete(key);
        bookAnim.transitions.delete(key);
      }
    }
  }
  return animating;
}

/**
 * Совпадает ли цена уровня с одной из отмеченных цен (с допуском).
 */
function isScalpingOrderbookMarkedPrice(
  price: number,
  markedPrices: readonly number[],
  eps: number,
): boolean {
  if (!markedPrices.length || !Number.isFinite(price)) return false;
  for (let i = 0; i < markedPrices.length; i++) {
    const marked = markedPrices[i];
    if (Number.isFinite(marked) && Math.abs(marked - price) <= eps) return true;
  }
  return false;
}

/**
 * Рабочая лимитка на цене: сумма qty по стороне (buy приоритетнее sell).
 */
function findScalpingOrderbookWorkingOrder(
  price: number,
  orders: readonly ScalpingOrderbookWorkingOrderMarker[],
  eps: number,
): ScalpingOrderbookWorkingOrderMarker | null {
  if (!orders.length || !Number.isFinite(price)) return null;
  let buy: ScalpingOrderbookWorkingOrderMarker | null = null;
  let sell: ScalpingOrderbookWorkingOrderMarker | null = null;
  for (let i = 0; i < orders.length; i++) {
    const o = orders[i];
    if (!o || !(o.qty > 0) || !Number.isFinite(o.price)) continue;
    if (Math.abs(o.price - price) > eps) continue;
    if (o.side === 'buy') {
      buy = buy
        ? { ...buy, qty: buy.qty + o.qty, draft: buy.draft || o.draft }
        : { ...o };
    } else {
      sell = sell
        ? { ...sell, qty: sell.qty + o.qty, draft: sell.draft || o.draft }
        : { ...o };
    }
  }
  return buy ?? sell;
}

/**
 * Есть ли у лимитки совпадающий ряд на видимой лестнице.
 */
function isScalpingOrderbookWorkingOrderOnLadder(
  price: number,
  ladder: readonly { price: number }[],
  eps: number,
): boolean {
  if (!ladder.length || !Number.isFinite(price)) return false;
  for (let i = 0; i < ladder.length; i++) {
    const row = ladder[i];
    if (row && Math.abs(row.price - price) <= eps) return true;
  }
  return false;
}

/**
 * Лимитки строго вне видимого окна лестницы → sticky сверху / снизу.
 * Внутри диапазона [bottom; top] — только на совпадающей строке, без sticky.
 */
export function partitionScalpingOrderbookStickyWorkingOrders(
  ladder: readonly { price: number }[],
  orders: readonly ScalpingOrderbookWorkingOrderMarker[],
  eps: number,
): {
  /** Выше верхней строки (price desc: дальние сверху) */
  top: ScalpingOrderbookWorkingOrderMarker[];
  /** Ниже нижней строки (price desc: ближние у края лестницы) */
  bottom: ScalpingOrderbookWorkingOrderMarker[];
} {
  if (!ladder.length || !orders.length) return { top: [], bottom: [] };
  const topPrice = ladder[0]?.price;
  const bottomPrice = ladder[ladder.length - 1]?.price;
  if (!(Number.isFinite(topPrice) && Number.isFinite(bottomPrice))) {
    return { top: [], bottom: [] };
  }
  const top: ScalpingOrderbookWorkingOrderMarker[] = [];
  const bottom: ScalpingOrderbookWorkingOrderMarker[] = [];
  const matchEps = Number.isFinite(eps) && eps > 0 ? eps : 1e-9;
  for (let i = 0; i < orders.length; i++) {
    const o = orders[i];
    if (!o || !(o.qty > 0) || !Number.isFinite(o.price)) continue;
    /** Уже на видимой строке — рисуется в лестнице, sticky не нужен. */
    if (isScalpingOrderbookWorkingOrderOnLadder(o.price, ladder, matchEps)) continue;
    /** Внутри видимого ценового окна — не sticky (даже без точного ряда). */
    if (o.price <= topPrice + matchEps && o.price >= bottomPrice - matchEps) continue;
    if (o.price > topPrice + matchEps) top.push(o);
    else if (o.price < bottomPrice - matchEps) bottom.push(o);
  }
  top.sort((a, b) => b.price - a.price);
  bottom.sort((a, b) => b.price - a.price);
  return {
    top: top.slice(0, SCALPING_ORDERBOOK_STICKY_WORKING_ORDERS_MAX),
    bottom: bottom.slice(0, SCALPING_ORDERBOOK_STICKY_WORKING_ORDERS_MAX),
  };
}

/** Раскладка sticky-строк лимиток у краёв лестницы. */
interface StickyWorkingOrderRowLayout {
  /** Заявка */
  order: ScalpingOrderbookWorkingOrderMarker;
  /** Y верхнего края */
  y: number;
  /** Высота */
  h: number;
}

/**
 * Раскладка sticky-лимиток: сверху — сверху вниз, снизу — от края лестницы вниз.
 */
function layoutStickyWorkingOrderRows(
  ladderHeight: number,
  parts: {
    top: readonly ScalpingOrderbookWorkingOrderMarker[];
    bottom: readonly ScalpingOrderbookWorkingOrderMarker[];
  },
  rowH: number = SCALPING_ORDERBOOK_ROW_HEIGHT,
): StickyWorkingOrderRowLayout[] {
  const h = Math.max(1, Math.floor(rowH));
  const out: StickyWorkingOrderRowLayout[] = [];
  for (let i = 0; i < parts.top.length; i++) {
    const order = parts.top[i];
    if (!order) continue;
    out.push({ order, y: i * h, h });
  }
  for (let i = 0; i < parts.bottom.length; i++) {
    const order = parts.bottom[i];
    if (!order) continue;
    out.push({ order, y: ladderHeight - (i + 1) * h, h });
  }
  return out.filter((row) => row.y >= 0 && row.y + row.h <= ladderHeight + 0.5);
}

/**
 * Sticky-оверлей живых лимиток у верхнего/нижнего края видимого стакана.
 */
function drawStickyWorkingOrders(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    ladderHeight: number;
    ladder: readonly { price: number }[];
    workingOrders: readonly ScalpingOrderbookWorkingOrderMarker[];
    theme: ScalpingOrderbookTheme;
    qtyFormat: ScalpingOrderbookQtyFormat;
    orderRailW: number;
    priceMatchEps: number;
    /** Не заливать фон (WebGL overlay) */
    skipOpaqueFills?: boolean;
    /** Сбор фона для WebGL */
    geometrySink?: ScalpingOrderbookGeometrySink;
  },
): void {
  const {
    left,
    width,
    ladderHeight,
    ladder,
    workingOrders,
    theme,
    qtyFormat,
    orderRailW,
    priceMatchEps,
    skipOpaqueFills = false,
    geometrySink,
  } = opts;
  if (!(width > 0) || !(ladderHeight > 0) || !(orderRailW > 0)) return;
  const parts = partitionScalpingOrderbookStickyWorkingOrders(
    ladder,
    workingOrders,
    priceMatchEps,
  );
  const layouts = layoutStickyWorkingOrderRows(ladderHeight, parts);
  if (!layouts.length) return;

  const contentW = Math.max(0, width - orderRailW);
  const tick = inferScalpingOrderbookFillTick(ladder.map((r) => r.price));
  const priceDecimals = countScalpingOrderbookPriceDecimals(tick);
  const railLeft = left + contentW;

  for (let i = 0; i < layouts.length; i++) {
    const row = layouts[i];
    if (!row) continue;
    const { order, y, h } = row;
    const bg = order.side === 'buy' ? theme.bidBestBg : theme.askBestBg;
    /** Фон лимитки на всю ширину (цена + рельс qty/✕) */
    if (!skipOpaqueFills) {
      ctx.fillStyle = bg;
      ctx.fillRect(left, y, width, h);
    } else if (geometrySink) {
      geometrySink.pushQuad(left, y, width, h, bg);
    }
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, y + 0.5);
    ctx.lineTo(left + width, y + 0.5);
    ctx.stroke();

    ctx.fillStyle = readCssVar('--bds-static-white', '#ffffff');
    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      formatScalpingOrderbookPrice(order.price, priceDecimals),
      left + contentW - 4,
      y + h / 2,
    );

    drawWorkingOrderRail(ctx, {
      left: railLeft,
      width: orderRailW,
      y,
      rowH: h,
      qty: order.qty,
      qtyFormat,
      draft: order.draft === true,
    });
  }
}

/**
 * Тон PnL на цене уровня (диапазон avg↔mark с допуском тика).
 */
function resolveScalpingOrderbookPositionPnlTone(
  price: number,
  band: { lowPrice: number; highPrice: number; tone: 'profit' | 'loss' } | null | undefined,
  eps: number,
): 'profit' | 'loss' | null {
  if (!band || !Number.isFinite(price)) return null;
  if (!Number.isFinite(band.lowPrice) || !Number.isFinite(band.highPrice)) return null;
  const pad = Number.isFinite(eps) && eps > 0 ? eps : 0;
  if (price < band.lowPrice - pad || price > band.highPrice + pad) return null;
  return band.tone;
}

function drawLevelRow(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    y: number;
    rowH: number;
    price: number;
    /** Объём для подписи (без задержки) */
    qty: number;
    /**
     * Объём для жёлтой/крупной полосы (плавный lerp).
     * Если не задан — равен qty.
     */
    barQty?: number;
    side: ScalpingOrderbookLadderSide;
    theme: ScalpingOrderbookTheme;
    padRight: number;
    /** Ширина зоны объёма (≤6 знаков), прижата к цене */
    volumeColW: number;
    /** Ширина колонки цены справа (общая для лестницы) */
    priceColW: number;
    /** Внутренний отступ в сегменте цены (слева и справа от текста) */
    priceColPad: number;
    /** Фиксированные знаки после запятой (по тику) */
    priceDecimals: number;
    /** Порог полной золотой полосы */
    volumeGoldMax: number;
    /** Порог крупного объёма 1 (0 — выкл.) */
    largeVolume1?: number;
    /** Порог крупного объёма 2 (0 — выкл.) */
    largeVolume2?: number;
    /** Формат числа объёма */
    qtyFormat?: ScalpingOrderbookQtyFormat;
    /** Уровень совпал с айсбергом */
    isIceberg?: boolean;
    /** Уровень совпал с плотностью */
    isDensity?: boolean;
    /** Визуальный уровень L */
    isVisualLevel?: boolean;
    /** Сигнальный уровень K */
    isSignalLevel?: boolean;
    /** Уровень в диапазоне PnL позиции */
    positionTone?: 'profit' | 'loss' | null;
    /** Лучший bid/ask */
    isBest?: boolean;
    /** Строка под курсором */
    isHover?: boolean;
    /** Рабочая лимитка на уровне */
    workingOrder?: ScalpingOrderbookWorkingOrderMarker | null;
    /** X левого края рельса qty+✕ */
    orderRailLeft?: number;
    /** Ширина рельса */
    orderRailW?: number;
    /** Не заливать фоны/полосы (WebGL overlay) */
    skipOpaqueFills?: boolean;
    /** Сбор фонов/полос для WebGL */
    geometrySink?: ScalpingOrderbookGeometrySink;
  },
): void {
  const {
    left,
    width,
    y,
    rowH,
    price,
    qty,
    barQty: barQtyOpt,
    side,
    theme,
    padRight,
    volumeColW,
    priceColW,
    priceColPad,
    priceDecimals,
    volumeGoldMax,
    largeVolume1 = 0,
    largeVolume2 = 0,
    qtyFormat = 'compact',
    isIceberg = false,
    isDensity = false,
    isVisualLevel = false,
    isSignalLevel = false,
    positionTone = null,
    isBest = false,
    isHover = false,
    workingOrder = null,
    orderRailLeft = 0,
    orderRailW = 0,
    skipOpaqueFills = false,
    geometrySink,
  } = opts;
  const hasQty = Number.isFinite(qty) && qty > 0;
  const barQty =
    barQtyOpt != null && Number.isFinite(barQtyOpt) ? Math.max(0, barQtyOpt) : qty;
  const hasBarQty = Number.isFinite(barQty) && barQty > 0;
  const yDraw = Math.floor(y);
  const rowHDraw = rowH;
  const cy = yDraw + rowHDraw / 2;
  const priceLabel = formatScalpingOrderbookPrice(price, priceDecimals);
  const priceColRight = left + width - padRight;
  const priceColLeft = Math.max(left, priceColRight - Math.max(0, priceColW));
  const innerPad = Math.max(0, Math.min(priceColPad, (priceColRight - priceColLeft) / 2));
  /** Текст цены: одинаковый внутренний отступ слева и справа внутри сегмента */
  const priceTextRight = priceColRight - innerPad;
  /** Золото и объём — на всю зону слева от цены */
  const barRight = priceColLeft;
  const barMaxW = Math.min(Math.max(0, volumeColW), Math.max(0, barRight - left));
  const barLeft = barRight - barMaxW;
  const hasWorkingOrder = workingOrder != null && workingOrder.qty > 0;
  /** Полная ширина строки стакана включая рельс qty/✕ */
  const fullRowW = Math.max(
    width,
    Math.max(0, orderRailLeft + orderRailW - left),
  );

  // Обычная цена — сегмент цены; best — объём + цена + рельс;
  // при PnL позиции: цена profit/loss; объём не заливаем, кроме best (bid/ask).
  const priceFillW = Math.max(0, priceColRight - priceColLeft);
  const volumeFillW = Math.max(0, priceColLeft - left);
  const railFillLeft = priceColRight;
  const railFillW = Math.max(0, left + fullRowW - priceColRight);
  const paintQuad = (x: number, yw: number, w: number, h: number, color: string) => {
    if (!(w > 0) || !(h > 0)) return;
    if (!skipOpaqueFills) {
      ctx.fillStyle = color;
      ctx.fillRect(x, yw, w, h);
    } else if (geometrySink) {
      geometrySink.pushQuad(x, yw, w, h, color);
    }
  };
  const sideFill =
    side === 'bid'
      ? isBest
        ? theme.bidBestBg
        : theme.bidBg
      : side === 'ask'
        ? isBest
          ? theme.askBestBg
          : theme.askBg
        : null;
  if (hasWorkingOrder && workingOrder) {
    paintQuad(
      left,
      yDraw,
      fullRowW,
      rowHDraw,
      workingOrder.side === 'buy' ? theme.bidBestBg : theme.askBestBg,
    );
  } else if (isIceberg) {
    // Только сегмент цены — не заливаем объём и не вылезаем за колонку (padRight / рельс).
    paintQuad(priceColLeft, yDraw, priceFillW, rowHDraw, theme.icebergBg);
  } else if (isSignalLevel) {
    // L/K: вся строка (объём + цена + рельс), как в CScalp.
    paintQuad(left, yDraw, fullRowW, rowHDraw, theme.signalLevelBg);
  } else if (isVisualLevel) {
    paintQuad(left, yDraw, fullRowW, rowHDraw, theme.visualLevelBg);
  } else if (positionTone === 'profit' || positionTone === 'loss') {
    if (isBest && sideFill != null) {
      paintQuad(left, yDraw, volumeFillW, rowHDraw, sideFill);
      paintQuad(railFillLeft, yDraw, railFillW, rowHDraw, sideFill);
    }
    paintQuad(
      priceColLeft,
      yDraw,
      priceFillW,
      rowHDraw,
      positionTone === 'profit' ? theme.positionLongBg : theme.positionShortBg,
    );
  } else if (isDensity) {
    paintQuad(priceColLeft, yDraw, priceFillW, rowHDraw, theme.densityBg);
  } else if (isBest && sideFill != null) {
    paintQuad(left, yDraw, fullRowW, rowHDraw, sideFill);
  } else if (sideFill != null) {
    paintQuad(priceColLeft, yDraw, priceFillW, rowHDraw, sideFill);
  }

  if (isHover && !hasWorkingOrder) {
    paintQuad(left, yDraw, width, rowHDraw, 'rgba(255, 255, 255, 0.14)');
  }

  // Крупный объём 2 → 1 / золотая полоса — по barQty (плавно); цифры — по qty без задержки.
  // На L/K полосу не кладём — сплошная заливка строки.
  if (hasBarQty && barMaxW > 0 && !isSignalLevel && !isVisualLevel) {
    if (largeVolume2 > 0 && barQty >= largeVolume2) {
      paintQuad(barLeft, yDraw, barMaxW, rowHDraw, theme.largeVolume2);
    } else if (largeVolume1 > 0 && barQty >= largeVolume1) {
      paintQuad(barLeft, yDraw, barMaxW, rowHDraw, theme.largeVolume1);
    } else if (volumeGoldMax > 0) {
      const t = Math.min(1, barQty / volumeGoldMax);
      const goldW = Math.max(t > 0 ? 1 : 0, t * barMaxW);
      if (goldW > 0) {
        paintQuad(barRight - goldW, yDraw, goldW, rowHDraw, theme.volumeGold);
      }
    }
  }

  // Объём у правого края зоны объёма (к цене); цена справа
  const textY = Math.round(cy);
  ctx.textBaseline = 'middle';
  if (hasQty) {
    /** Белый поверх золотой полосы — иначе объём выглядит мыльнее цены */
    ctx.fillStyle = readCssVar('--bds-static-white', '#ffffff');
    ctx.textAlign = 'right';
    ctx.fillText(formatScalpingOrderbookQtyByMode(qty, qtyFormat), Math.round(barRight - 2), textY);
  }

  ctx.fillStyle =
    isHover ||
    hasWorkingOrder ||
    isBest ||
    positionTone != null ||
    isSignalLevel ||
    isVisualLevel
      ? readCssVar('--bds-static-white', '#ffffff')
      : readCssVar('--foreground', '#dbdbdb');
  ctx.textAlign = 'right';
  ctx.fillText(priceLabel, Math.round(priceTextRight), textY);

  // UX лимитки: qty + ✕ в рельсе (фон без обводки)
  if (hasWorkingOrder && workingOrder && orderRailW > 0) {
    ctx.save();
    drawWorkingOrderRail(ctx, {
      left: orderRailLeft,
      width: orderRailW,
      y: yDraw,
      rowH: rowHDraw,
      qty: workingOrder.qty,
      qtyFormat,
      draft: workingOrder.draft === true,
    });
    ctx.restore();
  }
}

/**
 * Объём лимитки (белый текст без плашки) + ✕ отмены (справа от цены).
 * Драфт — блеклый объём без ✕ до подтверждения биржи.
 */
function drawWorkingOrderRail(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    y: number;
    rowH: number;
    qty: number;
    qtyFormat: ScalpingOrderbookQtyFormat;
    /** Оптимистичный драфт до ответа API */
    draft?: boolean;
  },
): void {
  const { left, width, y, rowH, qty, qtyFormat, draft = false } = opts;
  if (!(width > 0) || !(rowH > 0)) return;
  const qtyW = WORKING_ORDER_RAIL_QTY_W;
  const cancelW = WORKING_ORDER_RAIL_CANCEL_W;
  const gap = WORKING_ORDER_RAIL_GAP;
  const qtyLeft = left + WORKING_ORDER_RAIL_PAD;
  const cancelX = qtyLeft + qtyW + gap;
  const label = formatScalpingOrderbookQtyByMode(qty, qtyFormat);
  /** Как у объёма/цены в строке лестницы */
  const textY = Math.round(y + rowH / 2);

  ctx.save();
  if (draft) {
    ctx.globalAlpha = 0.38;
  }

  ctx.fillStyle = readCssVar('--bds-static-white', '#ffffff');
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  /** Qty вплотную к ✕ — без центрирования в широкой ячейке */
  ctx.fillText(label, cancelX - gap, textY);

  if (!draft) {
    ctx.fillStyle = 'var(--tmp-ef4444)';
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('×', cancelX + cancelW / 2, textY);
  }
  ctx.restore();
}
