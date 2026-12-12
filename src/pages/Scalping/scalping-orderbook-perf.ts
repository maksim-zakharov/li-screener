// @ts-nocheck
/**
 * Счётчики производительности стакана (book/trade Hz, paint Hz/ms, page FPS).
 * Вкл: localStorage `scalping-orderbook-perf=1` или `?obPerf=1`.
 */

/** Ключ localStorage. */
export const SCALPING_ORDERBOOK_PERF_STORAGE_KEY = 'scalping-orderbook-perf';

/** Глобально: схлопывание сделок ленты (пачка за кадр). */
export const SCALPING_ORDERBOOK_BATCH_TAPE_STORAGE_KEY = 'scalping-orderbook-batch-tape';

/** Глобально: схлопывание кадров книги стакана. */
export const SCALPING_ORDERBOOK_COALESCE_BOOK_STORAGE_KEY = 'scalping-orderbook-coalesce-book';

/** Глобально: TV-график под каждым стаканом (board / оверлей Perf). */
export const SCALPING_ORDERBOOK_BOARD_CHARTS_STORAGE_KEY = 'scalping-orderbook-board-charts';

/** Глобально: движок встроенного графика (TV / канвас). */
export const SCALPING_ORDERBOOK_BOARD_CHART_ENGINE_STORAGE_KEY =
  'scalping-orderbook-board-chart-engine';

/** Глобально: WebGL-отрисовка всех стаканов. */
export const SCALPING_ORDERBOOK_BOARD_WEBGL_STORAGE_KEY = 'scalping-orderbook-board-webgl';

/** Глобально: выключить анимации стакана (лента / объёмы / recenter). */
export const SCALPING_ORDERBOOK_DISABLE_ANIM_STORAGE_KEY = 'scalping-orderbook-disable-anim';

/** Движок встроенного графика под стаканом. */
export type ScalpingOrderbookBoardChartEngine = 'tradingview' | 'canvas';

/** Query-параметр для быстрого включения. */
export const SCALPING_ORDERBOOK_PERF_QUERY = 'obPerf';

/** Окно схлопывания книги (мс): за окно в отрисовку уходит только последний снимок. */
export const SCALPING_ORDERBOOK_BOOK_COALESCE_MS = 50;

/** Окно агрегации Hz (мс). */
const PERF_WINDOW_MS = 1000;

/** Метрики одного виджета (последнее завершённое окно). */
export interface ScalpingOrderbookPerfTickerStats {
  /** Идентификатор (обычно тикер). */
  id: string;
  /** Кадры стакана в секунду. */
  bookHz: number;
  /** Сделки в секунду. */
  tradeHz: number;
  /** Вызовы paint в секунду. */
  paintHz: number;
  /** Среднее время paint за окно (мс). */
  paintMsAvg: number;
  /** Макс. paint за окно (мс). */
  paintMsMax: number;
}

/** Снимок для оверлея. */
export interface ScalpingOrderbookPerfSnapshot {
  /** Включены ли замеры. */
  enabled: boolean;
  /** Page FPS (rAF оверлея). */
  pageFps: number;
  /** Сумма book Hz по тикерам. */
  bookHzSum: number;
  /** Сумма trade Hz. */
  tradeHzSum: number;
  /** Сумма paint Hz. */
  paintHzSum: number;
  /** Среднее paint ms по тикерам (взвешенное по paintHz). */
  paintMsAvg: number;
  /** Макс. paint ms среди тикеров. */
  paintMsMax: number;
  /** По тикерам (сортировка по id). */
  tickers: ScalpingOrderbookPerfTickerStats[];
  /** Время снимка. */
  updatedAtMs: number;
}

interface TickerBucket {
  /** Счётчик book в текущем окне. */
  bookCount: number;
  /** Счётчик trade. */
  tradeCount: number;
  /** Счётчик paint. */
  paintCount: number;
  /** Сумма paint ms. */
  paintMsSum: number;
  /** Макс paint ms. */
  paintMsMax: number;
  /** Старт окна. */
  windowStartMs: number;
  /** Последние опубликованные ставки. */
  published: ScalpingOrderbookPerfTickerStats;
}

type PerfListener = (snapshot: ScalpingOrderbookPerfSnapshot) => void;

const buckets = new Map<string, TickerBucket>();
const listeners = new Set<PerfListener>();

let enabledCache: boolean | null = null;
let batchTapeCache: boolean | null = null;
const batchTapeListeners = new Set<(enabled: boolean) => void>();
let coalesceBookCache: boolean | null = null;
const coalesceBookListeners = new Set<(enabled: boolean) => void>();
let boardChartsCache: boolean | null = null;
const boardChartsListeners = new Set<(enabled: boolean) => void>();
let boardChartEngineCache: ScalpingOrderbookBoardChartEngine | null = null;
const boardChartEngineListeners = new Set<(engine: ScalpingOrderbookBoardChartEngine) => void>();
let boardWebGlCache: boolean | null = null;
const boardWebGlListeners = new Set<(enabled: boolean) => void>();
let disableAnimCache: boolean | null = null;
const disableAnimListeners = new Set<(enabled: boolean) => void>();
let pageFps = 0;
let pageFrameCount = 0;
let pageWindowStartMs = 0;
let pageRafId = 0;
let notifyTimer = 0;

/**
 * Читает флаг включения (URL или localStorage).
 */
export function isScalpingOrderbookPerfEnabled(): boolean {
  if (enabledCache != null) return enabledCache;
  if (typeof window === 'undefined') {
    enabledCache = false;
    return false;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get(SCALPING_ORDERBOOK_PERF_QUERY) === '1') {
      enabledCache = true;
      return true;
    }
    enabledCache = window.localStorage.getItem(SCALPING_ORDERBOOK_PERF_STORAGE_KEY) === '1';
    return enabledCache;
  } catch {
    enabledCache = false;
    return false;
  }
}

/**
 * Вкл/выкл оверлей и запись метрик. Persist в localStorage.
 */
export function setScalpingOrderbookPerfEnabled(enabled: boolean): void {
  enabledCache = enabled;
  if (typeof window !== 'undefined') {
    try {
      if (enabled) {
        window.localStorage.setItem(SCALPING_ORDERBOOK_PERF_STORAGE_KEY, '1');
      } else {
        window.localStorage.removeItem(SCALPING_ORDERBOOK_PERF_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }
  if (!enabled) {
    stopPageFpsLoop();
    buckets.clear();
    pageFps = 0;
  } else if (typeof window !== 'undefined') {
    startPageFpsLoop();
  }
  emitSnapshot();
}

/**
 * Глобальный режим: копить сделки ленты и один раз рисовать за кадр экрана.
 */
export function isScalpingOrderbookBatchTapeEnabled(): boolean {
  if (batchTapeCache != null) return batchTapeCache;
  try {
    if (typeof localStorage === 'undefined') {
      batchTapeCache = false;
      return false;
    }
    batchTapeCache = localStorage.getItem(SCALPING_ORDERBOOK_BATCH_TAPE_STORAGE_KEY) === '1';
    return batchTapeCache;
  } catch {
    batchTapeCache = false;
    return false;
  }
}

/**
 * Вкл/выкл схлопывание ленты для всех стаканов вкладки. Persist в localStorage.
 */
export function setScalpingOrderbookBatchTapeEnabled(enabled: boolean): void {
  batchTapeCache = enabled;
  try {
    if (typeof localStorage !== 'undefined') {
      if (enabled) {
        localStorage.setItem(SCALPING_ORDERBOOK_BATCH_TAPE_STORAGE_KEY, '1');
      } else {
        localStorage.removeItem(SCALPING_ORDERBOOK_BATCH_TAPE_STORAGE_KEY);
      }
    }
  } catch {
    // ignore
  }
  for (const listener of batchTapeListeners) {
    listener(enabled);
  }
}

/**
 * Подписка на смену глобального флага схлопывания ленты.
 */
export function subscribeScalpingOrderbookBatchTape(listener: (enabled: boolean) => void): () => void {
  batchTapeListeners.add(listener);
  listener(isScalpingOrderbookBatchTapeEnabled());
  return () => {
    batchTapeListeners.delete(listener);
  };
}

/**
 * Сброс кэша флага схлопывания ленты (тесты).
 */
export function resetScalpingOrderbookBatchTapeCache(): void {
  batchTapeCache = null;
}

/**
 * Глобальный режим: за окно {@link SCALPING_ORDERBOOK_BOOK_COALESCE_MS} — только последний снимок книги.
 */
export function isScalpingOrderbookCoalesceBookEnabled(): boolean {
  if (coalesceBookCache != null) return coalesceBookCache;
  try {
    if (typeof localStorage === 'undefined') {
      coalesceBookCache = false;
      return false;
    }
    coalesceBookCache =
      localStorage.getItem(SCALPING_ORDERBOOK_COALESCE_BOOK_STORAGE_KEY) === '1';
    return coalesceBookCache;
  } catch {
    coalesceBookCache = false;
    return false;
  }
}

/**
 * Вкл/выкл схлопывание книги для всех стаканов вкладки. Persist в localStorage.
 */
export function setScalpingOrderbookCoalesceBookEnabled(enabled: boolean): void {
  coalesceBookCache = enabled;
  try {
    if (typeof localStorage !== 'undefined') {
      if (enabled) {
        localStorage.setItem(SCALPING_ORDERBOOK_COALESCE_BOOK_STORAGE_KEY, '1');
      } else {
        localStorage.removeItem(SCALPING_ORDERBOOK_COALESCE_BOOK_STORAGE_KEY);
      }
    }
  } catch {
    // ignore
  }
  for (const listener of coalesceBookListeners) {
    listener(enabled);
  }
}

/**
 * Подписка на смену глобального флага схлопывания книги.
 */
export function subscribeScalpingOrderbookCoalesceBook(
  listener: (enabled: boolean) => void,
): () => void {
  coalesceBookListeners.add(listener);
  listener(isScalpingOrderbookCoalesceBookEnabled());
  return () => {
    coalesceBookListeners.delete(listener);
  };
}

/**
 * Сброс кэша флага схлопывания книги (тесты).
 */
export function resetScalpingOrderbookCoalesceBookCache(): void {
  coalesceBookCache = null;
}

/**
 * Глобальный режим: TV-график под всеми стаканами вкладки.
 */
export function isScalpingOrderbookBoardChartsEnabled(): boolean {
  if (boardChartsCache != null) return boardChartsCache;
  try {
    if (typeof localStorage === 'undefined') {
      boardChartsCache = false;
      return false;
    }
    boardChartsCache =
      localStorage.getItem(SCALPING_ORDERBOOK_BOARD_CHARTS_STORAGE_KEY) === '1';
    return boardChartsCache;
  } catch {
    boardChartsCache = false;
    return false;
  }
}

/**
 * Вкл/выкл графики под всеми стаканами. Persist в localStorage.
 */
export function setScalpingOrderbookBoardChartsEnabled(enabled: boolean): void {
  boardChartsCache = enabled;
  try {
    if (typeof localStorage !== 'undefined') {
      if (enabled) {
        localStorage.setItem(SCALPING_ORDERBOOK_BOARD_CHARTS_STORAGE_KEY, '1');
      } else {
        localStorage.removeItem(SCALPING_ORDERBOOK_BOARD_CHARTS_STORAGE_KEY);
      }
    }
  } catch {
    // ignore
  }
  for (const listener of boardChartsListeners) {
    listener(enabled);
  }
}

/**
 * Подписка на смену глобального флага графиков под стаканами.
 */
export function subscribeScalpingOrderbookBoardCharts(
  listener: (enabled: boolean) => void,
): () => void {
  boardChartsListeners.add(listener);
  listener(isScalpingOrderbookBoardChartsEnabled());
  return () => {
    boardChartsListeners.delete(listener);
  };
}

/**
 * Сброс кэша флага графиков (тесты).
 */
export function resetScalpingOrderbookBoardChartsCache(): void {
  boardChartsCache = null;
}

/**
 * Нормализует значение движка графика.
 */
export function normalizeScalpingOrderbookBoardChartEngine(
  raw: unknown,
): ScalpingOrderbookBoardChartEngine {
  return raw === 'canvas' ? 'canvas' : 'tradingview';
}

/**
 * Движок встроенного графика под стаканами (TV по умолчанию).
 */
export function getScalpingOrderbookBoardChartEngine(): ScalpingOrderbookBoardChartEngine {
  if (boardChartEngineCache != null) return boardChartEngineCache;
  try {
    if (typeof localStorage === 'undefined') {
      boardChartEngineCache = 'tradingview';
      return boardChartEngineCache;
    }
    boardChartEngineCache = normalizeScalpingOrderbookBoardChartEngine(
      localStorage.getItem(SCALPING_ORDERBOOK_BOARD_CHART_ENGINE_STORAGE_KEY),
    );
    return boardChartEngineCache;
  } catch {
    boardChartEngineCache = 'tradingview';
    return boardChartEngineCache;
  }
}

/**
 * Выбор TV / канвас для встроенных графиков. Persist в localStorage.
 */
export function setScalpingOrderbookBoardChartEngine(
  engine: ScalpingOrderbookBoardChartEngine,
): void {
  const next = normalizeScalpingOrderbookBoardChartEngine(engine);
  boardChartEngineCache = next;
  try {
    if (typeof localStorage !== 'undefined') {
      if (next === 'canvas') {
        localStorage.setItem(SCALPING_ORDERBOOK_BOARD_CHART_ENGINE_STORAGE_KEY, 'canvas');
      } else {
        localStorage.removeItem(SCALPING_ORDERBOOK_BOARD_CHART_ENGINE_STORAGE_KEY);
      }
    }
  } catch {
    // ignore
  }
  for (const listener of boardChartEngineListeners) {
    listener(next);
  }
}

/**
 * Подписка на смену движка встроенного графика.
 */
export function subscribeScalpingOrderbookBoardChartEngine(
  listener: (engine: ScalpingOrderbookBoardChartEngine) => void,
): () => void {
  boardChartEngineListeners.add(listener);
  listener(getScalpingOrderbookBoardChartEngine());
  return () => {
    boardChartEngineListeners.delete(listener);
  };
}

/**
 * Сброс кэша движка графика (тесты).
 */
export function resetScalpingOrderbookBoardChartEngineCache(): void {
  boardChartEngineCache = null;
}

/**
 * Глобальный режим: WebGL-отрисовка всех стаканов вкладки.
 */
export function isScalpingOrderbookBoardWebGlEnabled(): boolean {
  if (boardWebGlCache != null) return boardWebGlCache;
  try {
    if (typeof localStorage === 'undefined') {
      boardWebGlCache = false;
      return false;
    }
    boardWebGlCache =
      localStorage.getItem(SCALPING_ORDERBOOK_BOARD_WEBGL_STORAGE_KEY) === '1';
    return boardWebGlCache;
  } catch {
    boardWebGlCache = false;
    return false;
  }
}

/**
 * Вкл/выкл WebGL для всех стаканов. Persist в localStorage.
 */
export function setScalpingOrderbookBoardWebGlEnabled(enabled: boolean): void {
  boardWebGlCache = enabled;
  try {
    if (typeof localStorage !== 'undefined') {
      if (enabled) {
        localStorage.setItem(SCALPING_ORDERBOOK_BOARD_WEBGL_STORAGE_KEY, '1');
      } else {
        localStorage.removeItem(SCALPING_ORDERBOOK_BOARD_WEBGL_STORAGE_KEY);
      }
    }
  } catch {
    // ignore
  }
  for (const listener of boardWebGlListeners) {
    listener(enabled);
  }
}

/**
 * Подписка на смену глобального флага WebGL.
 */
export function subscribeScalpingOrderbookBoardWebGl(
  listener: (enabled: boolean) => void,
): () => void {
  boardWebGlListeners.add(listener);
  listener(isScalpingOrderbookBoardWebGlEnabled());
  return () => {
    boardWebGlListeners.delete(listener);
  };
}

/**
 * Сброс кэша флага WebGL (тесты).
 */
export function resetScalpingOrderbookBoardWebGlCache(): void {
  boardWebGlCache = null;
}

/**
 * Выключены ли анимации стакана (лента, объёмы книги, плавный recenter).
 */
export function isScalpingOrderbookAnimDisabled(): boolean {
  if (disableAnimCache != null) return disableAnimCache;
  try {
    if (typeof localStorage === 'undefined') {
      disableAnimCache = false;
      return false;
    }
    disableAnimCache =
      localStorage.getItem(SCALPING_ORDERBOOK_DISABLE_ANIM_STORAGE_KEY) === '1';
    return disableAnimCache;
  } catch {
    disableAnimCache = false;
    return false;
  }
}

/**
 * Вкл/выкл анимации стакана. Persist в localStorage.
 */
export function setScalpingOrderbookAnimDisabled(disabled: boolean): void {
  disableAnimCache = disabled;
  try {
    if (typeof localStorage !== 'undefined') {
      if (disabled) {
        localStorage.setItem(SCALPING_ORDERBOOK_DISABLE_ANIM_STORAGE_KEY, '1');
      } else {
        localStorage.removeItem(SCALPING_ORDERBOOK_DISABLE_ANIM_STORAGE_KEY);
      }
    }
  } catch {
    // ignore
  }
  for (const listener of disableAnimListeners) {
    listener(disabled);
  }
}

/**
 * Подписка на смену флага анимаций стакана.
 */
export function subscribeScalpingOrderbookAnimDisabled(
  listener: (disabled: boolean) => void,
): () => void {
  disableAnimListeners.add(listener);
  listener(isScalpingOrderbookAnimDisabled());
  return () => {
    disableAnimListeners.delete(listener);
  };
}

/**
 * Сброс кэша флага анимаций (тесты).
 */
export function resetScalpingOrderbookAnimDisabledCache(): void {
  disableAnimCache = null;
}

/**
 * Подписка на обновления снимка (~4 Hz при активности).
 */
export function subscribeScalpingOrderbookPerf(listener: PerfListener): () => void {
  listeners.add(listener);
  listener(getScalpingOrderbookPerfSnapshot());
  if (isScalpingOrderbookPerfEnabled()) {
    startPageFpsLoop();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopPageFpsLoop();
    }
  };
}

/**
 * Текущий снимок.
 */
export function getScalpingOrderbookPerfSnapshot(): ScalpingOrderbookPerfSnapshot {
  const tickers = [...buckets.values()]
    .map((b) => b.published)
    .filter((t) => t.id)
    .sort((a, b) => a.id.localeCompare(b.id));
  let bookHzSum = 0;
  let tradeHzSum = 0;
  let paintHzSum = 0;
  let paintMsWeighted = 0;
  let paintMsMax = 0;
  for (const t of tickers) {
    bookHzSum += t.bookHz;
    tradeHzSum += t.tradeHz;
    paintHzSum += t.paintHz;
    paintMsWeighted += t.paintMsAvg * t.paintHz;
    if (t.paintMsMax > paintMsMax) paintMsMax = t.paintMsMax;
  }
  return {
    enabled: isScalpingOrderbookPerfEnabled(),
    pageFps,
    bookHzSum: round1(bookHzSum),
    tradeHzSum: round1(tradeHzSum),
    paintHzSum: round1(paintHzSum),
    paintMsAvg: paintHzSum > 0 ? round1(paintMsWeighted / paintHzSum) : 0,
    paintMsMax: round1(paintMsMax),
    tickers,
    updatedAtMs: Date.now(),
  };
}

/**
 * Кадр стакана с WS.
 */
export function recordScalpingOrderbookBook(id: string): void {
  if (!isScalpingOrderbookPerfEnabled() || !id) return;
  const bucket = ensureBucket(id);
  rollBucketIfNeeded(bucket);
  bucket.bookCount += 1;
  scheduleEmit();
}

/**
 * Сделка (лента / alltrades).
 */
export function recordScalpingOrderbookTrade(id: string): void {
  if (!isScalpingOrderbookPerfEnabled() || !id) return;
  const bucket = ensureBucket(id);
  rollBucketIfNeeded(bucket);
  bucket.tradeCount += 1;
  scheduleEmit();
}

/**
 * Один вызов canvas paint.
 */
export function recordScalpingOrderbookPaint(id: string, durationMs: number): void {
  if (!isScalpingOrderbookPerfEnabled() || !id) return;
  const bucket = ensureBucket(id);
  rollBucketIfNeeded(bucket);
  bucket.paintCount += 1;
  const ms = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
  bucket.paintMsSum += ms;
  if (ms > bucket.paintMsMax) bucket.paintMsMax = ms;
  scheduleEmit();
}

/**
 * Сброс кэша флага (тесты / смена URL без reload).
 */
export function resetScalpingOrderbookPerfEnabledCache(): void {
  enabledCache = null;
}

function ensureBucket(id: string): TickerBucket {
  let bucket = buckets.get(id);
  if (bucket) return bucket;
  const now = performance.now();
  bucket = {
    bookCount: 0,
    tradeCount: 0,
    paintCount: 0,
    paintMsSum: 0,
    paintMsMax: 0,
    windowStartMs: now,
    published: {
      id,
      bookHz: 0,
      tradeHz: 0,
      paintHz: 0,
      paintMsAvg: 0,
      paintMsMax: 0,
    },
  };
  buckets.set(id, bucket);
  return bucket;
}

function rollBucketIfNeeded(bucket: TickerBucket): void {
  const now = performance.now();
  const elapsed = now - bucket.windowStartMs;
  if (elapsed < PERF_WINDOW_MS) return;
  const sec = elapsed / 1000;
  bucket.published = {
    id: bucket.published.id,
    bookHz: round1(bucket.bookCount / sec),
    tradeHz: round1(bucket.tradeCount / sec),
    paintHz: round1(bucket.paintCount / sec),
    paintMsAvg: bucket.paintCount > 0 ? round1(bucket.paintMsSum / bucket.paintCount) : 0,
    paintMsMax: round1(bucket.paintMsMax),
  };
  bucket.bookCount = 0;
  bucket.tradeCount = 0;
  bucket.paintCount = 0;
  bucket.paintMsSum = 0;
  bucket.paintMsMax = 0;
  bucket.windowStartMs = now;
}

function scheduleEmit(): void {
  if (notifyTimer || listeners.size === 0 || typeof window === 'undefined') return;
  notifyTimer = window.setTimeout(() => {
    notifyTimer = 0;
    emitSnapshot();
  }, 250);
}

function emitSnapshot(): void {
  if (listeners.size === 0) return;
  const snapshot = getScalpingOrderbookPerfSnapshot();
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function startPageFpsLoop(): void {
  if (typeof window === 'undefined' || pageRafId) return;
  pageFrameCount = 0;
  pageWindowStartMs = performance.now();
  const tick = () => {
    pageRafId = 0;
    if (!isScalpingOrderbookPerfEnabled()) return;
    pageFrameCount += 1;
    const now = performance.now();
    const elapsed = now - pageWindowStartMs;
    if (elapsed >= PERF_WINDOW_MS) {
      pageFps = round1((pageFrameCount * 1000) / elapsed);
      pageFrameCount = 0;
      pageWindowStartMs = now;
      emitSnapshot();
    }
    pageRafId = window.requestAnimationFrame(tick);
  };
  pageRafId = window.requestAnimationFrame(tick);
}

function stopPageFpsLoop(): void {
  if (pageRafId) {
    cancelAnimationFrame(pageRafId);
    pageRafId = 0;
  }
  if (notifyTimer) {
    clearTimeout(notifyTimer);
    notifyTimer = 0;
  }
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
