// @ts-nocheck
import dayjs from 'dayjs';
import isoWeek from 'dayjs/plugin/isoWeek';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

import type { TWChartPositionOverlay } from '@/components/TWChart';

import {
  BACKTESTING_TEST3_SR_CLUSTER_PCT,
  BACKTESTING_TEST3_SWING_K,
  BACKTESTING_TEST3_WEEK_SPAN_MIN_GAP_SEC,
} from './backtesting-test3-config';
import type { BacktestingTest3Candle } from './backtesting-test3-atrp';

import { readCssVar } from '../../lib/css-color';
dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(isoWeek);

const MSK = 'Europe/Moscow';

/** Идентификатор периода для уровней / наклонок */
export type BacktestingTest3PeriodId = 'prev_day' | 'curr_day' | 'prev_week' | 'curr_week';

/** Диапазон периода (МСК) */
export interface BacktestingTest3PeriodRange {
  /** Id периода */
  id: BacktestingTest3PeriodId;
  /** Начало (unix, включительно) */
  fromSec: number;
  /** Конец (unix, исключительно) */
  toSec: number;
  /** Короткая подпись */
  label: string;
  /** Цвет хай/лой лучей */
  levelColor: string;
}

/** Точка наклонки / регрессии */
export interface BacktestingTest3TrendlinePoint {
  /** Unix time (сек) */
  time: number;
  /** Цена */
  price: number;
}

/** Наклонная линия для TWChart */
export interface BacktestingTest3TrendlineOverlay {
  /** Стабильный id */
  id: string;
  /** Две точки линии */
  points: BacktestingTest3TrendlinePoint[];
  /** Подпись (не рисуется TV, для отладки) */
  text?: string;
  /** Цвет линии */
  lineColor?: string;
  /** Тикер ячейки multi-chart */
  chartTicker?: string;
  /**
   * Не продлевать луч правее (unix sec): конец свечи с close-пробоем (close time).
   * На самой свече пробития луч ещё рисуется; фитиль не обрезает.
   */
  drawUntilSec?: number;
}

/** Swing-пивот */
export interface BacktestingTest3SwingPivot {
  /** Индекс в массиве свечей */
  index: number;
  /** Unix time */
  time: number;
  /** Цена экстремума */
  price: number;
  /** Тип */
  kind: 'high' | 'low';
}

/** Уровень с временем появления экстремума */
export interface BacktestingTest3PriceLevel {
  /** Цена */
  price: number;
  /** Unix time бара, где экстремум впервые появился */
  time: number;
}

/** Хай/лой по периодам */
export interface BacktestingTest3PeriodExtremes {
  /** Период */
  period: BacktestingTest3PeriodRange;
  /** High периода */
  high: BacktestingTest3PriceLevel | null;
  /** Low периода */
  low: BacktestingTest3PriceLevel | null;
}

/** Ложный пробой наклонки (тень за линией, закрытие вернулось) */
export interface BacktestingTest3TrendlineFakeout {
  /** Стабильный id маркера */
  id: string;
  /** Unix time свечи ложного пробоя */
  time: number;
  /** Цена экстремума свечи (high / low) */
  price: number;
  /** high = пробой сопротивления, low = поддержки */
  kind: 'high' | 'low';
  /** Id наклонки (`…-high-tl` / `…-low-tl`) */
  trendlineId: string;
  /** Цвет маркера = цвет наклонки */
  lineColor: string;
  /** Тикер ячейки multi-chart */
  chartTicker?: string;
}

/** Результат расчёта уровней */
export interface BacktestingTest3ChartLevels {
  /** Бейджи хай/лой на шкале цены (без линии) */
  positionOverlays: TWChartPositionOverlay[];
  /** Лучи хай/лой от свечи появления + наклонки swing / регрессия */
  trendlineOverlays: BacktestingTest3TrendlineOverlay[];
  /** Ложные пробои swing-наклонок */
  trendlineFakeouts: BacktestingTest3TrendlineFakeout[];
  /** Экстремумы по периодам */
  periodExtremes: BacktestingTest3PeriodExtremes[];
  /** PDH (для совместимости) */
  pdh: BacktestingTest3PriceLevel | null;
  /** PDL */
  pdl: BacktestingTest3PriceLevel | null;
  /** Week high (текущая) */
  wh: BacktestingTest3PriceLevel | null;
  /** Week low (текущая) */
  wl: BacktestingTest3PriceLevel | null;
}

/**
 * Диапазоны: предыдущий/текущий день, предыдущая и текущая ISO-неделя (МСК).
 * Горизонтали WH/WL — только curr_week; недельные наклонки — curr_week + prev_week.
 */
export function resolvePeriodRanges(nowSec: number = Math.floor(Date.now() / 1000)): BacktestingTest3PeriodRange[] {
  const nowMsk = dayjs.unix(nowSec).tz(MSK);
  const todayStart = nowMsk.startOf('day').unix();
  const tomorrowStart = nowMsk.add(1, 'day').startOf('day').unix();
  const prevDayStart = nowMsk.subtract(1, 'day').startOf('day').unix();
  const weekStart = nowMsk.startOf('isoWeek').unix();
  const prevWeekStart = nowMsk.startOf('isoWeek').subtract(1, 'week').unix();
  const endExclusive = Math.max(nowSec + 1, todayStart + 1);

  return [
    {
      id: 'prev_day',
      fromSec: prevDayStart,
      toSec: todayStart,
      label: 'PD',
      levelColor: 'var(--tmp-fbbf24)',
    },
    {
      id: 'curr_day',
      fromSec: todayStart,
      toSec: Math.min(tomorrowStart, endExclusive),
      label: 'CD',
      levelColor: 'var(--tmp-f59e0b)',
    },
    {
      id: 'prev_week',
      fromSec: prevWeekStart,
      toSec: weekStart,
      label: 'PW',
      levelColor: 'var(--tmp-c4b5fd)',
    },
    {
      id: 'curr_week',
      fromSec: weekStart,
      toSec: endExclusive,
      label: 'CW',
      levelColor: 'var(--tmp-a78bfa)',
    },
  ];
}

/**
 * Находит swing high/low с окном k.
 */
export function findSwingPivots(
  candles: BacktestingTest3Candle[],
  k: number = BACKTESTING_TEST3_SWING_K,
): BacktestingTest3SwingPivot[] {
  if (candles.length < k * 2 + 1 || k < 1) {
    return [];
  }
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const pivots: BacktestingTest3SwingPivot[] = [];

  for (let i = k; i < sorted.length - k; i += 1) {
    const candle = sorted[i];
    let isHigh = true;
    let isLow = true;
    for (let j = 1; j <= k; j += 1) {
      if (sorted[i - j].high >= candle.high || sorted[i + j].high > candle.high) {
        isHigh = false;
      }
      if (sorted[i - j].low <= candle.low || sorted[i + j].low < candle.low) {
        isLow = false;
      }
      if (!isHigh && !isLow) {
        break;
      }
    }
    if (isHigh) {
      pivots.push({ index: i, time: candle.time, price: candle.high, kind: 'high' });
    }
    if (isLow) {
      pivots.push({ index: i, time: candle.time, price: candle.low, kind: 'low' });
    }
  }

  return pivots;
}

/**
 * Фильтрует пивоты, попавшие в период [from, to).
 */
export function filterPivotsInPeriod(
  pivots: BacktestingTest3SwingPivot[],
  fromSec: number,
  toSec: number,
): BacktestingTest3SwingPivot[] {
  return pivots.filter((p) => p.time >= fromSec && p.time < toSec);
}

/**
 * Кластеризует близкие уровни одного типа.
 * Цена и время — кончик экстремума (max high / min low), не среднее.
 */
export function clusterSrLevels(
  pivots: BacktestingTest3SwingPivot[],
  clusterPct: number = BACKTESTING_TEST3_SR_CLUSTER_PCT,
  maxLevels: number = BACKTESTING_TEST3_MAX_SR_LEVELS_PER_PERIOD,
): { price: number; kind: 'high' | 'low'; time: number }[] {
  if (!pivots.length) {
    return [];
  }

  const sortedByTime = [...pivots].sort((a, b) => a.time - b.time);
  const clusters: {
    price: number;
    kind: 'high' | 'low';
    count: number;
    /** Время свечи с кончиком экстремума */
    tipTime: number;
    /** Время последнего касания кластера (для отбора свежих) */
    lastTime: number;
  }[] = [];

  for (const pivot of sortedByTime) {
    const existing = clusters.find(
      (c) =>
        c.kind === pivot.kind &&
        Math.abs(c.price - pivot.price) / Math.max(c.price, pivot.price) <= clusterPct / 100,
    );
    if (existing) {
      existing.count += 1;
      existing.lastTime = pivot.time;
      const isBetterTip =
        pivot.kind === 'high' ? pivot.price > existing.price : pivot.price < existing.price;
      if (isBetterTip) {
        existing.price = pivot.price;
        existing.tipTime = pivot.time;
      }
    } else {
      clusters.push({
        price: pivot.price,
        kind: pivot.kind,
        count: 1,
        tipTime: pivot.time,
        lastTime: pivot.time,
      });
    }
  }

  return clusters
    .sort((a, b) => b.lastTime - a.lastTime)
    .slice(0, maxLevels)
    .map((c) => ({ price: c.price, kind: c.kind, time: c.tipTime }));
}

/** Режим выбора точек наклонки. */
export type BacktestingTest3SwingTrendlineMode = 'recent' | 'span';

/**
 * Геометрия наклонки в индексах свечей (как LWC без ночных гэпов).
 * Без обоих якорей в серии — null (тогда fallback по unix-времени).
 */
export function resolveTrendlineBarGeometry(
  p1: BacktestingTest3TrendlinePoint,
  p2: BacktestingTest3TrendlinePoint,
  candles: readonly BacktestingTest3Candle[],
): { i1: number; i2: number; slopePerBar: number } | null {
  if (!(p2.time > p1.time) || candles.length < 2) {
    return null;
  }
  let i1 = -1;
  let i2 = -1;
  for (let i = 0; i < candles.length; i += 1) {
    const t = candles[i]?.time;
    if (t === p1.time) i1 = i;
    if (t === p2.time) i2 = i;
  }
  if (i1 < 0 || i2 <= i1) {
    return null;
  }
  const slopePerBar = (p2.price - p1.price) / (i2 - i1);
  if (!Number.isFinite(slopePerBar)) {
    return null;
  }
  return { i1, i2, slopePerBar };
}

/** Длительность M15 по умолчанию (наклонки строятся на 15m). */
const TRENDLINE_DEFAULT_BAR_SEC = 900;

/** Макс. gap до следующего бара той же серии (не дыра сессии/дня). */
const TRENDLINE_MAX_BAR_GAP_SEC = 6 * 3600;

/**
 * Время закрытия свечи: open следующего бара или open + 15m.
 */
function resolveTrendlineCandleCloseSec(
  candles: readonly BacktestingTest3Candle[],
  index: number,
): number {
  const candle = candles[index];
  if (!candle) return 0;
  const next = candles[index + 1];
  if (next && next.time > candle.time) {
    const gap = next.time - candle.time;
    if (gap <= TRENDLINE_MAX_BAR_GAP_SEC) {
      return next.time;
    }
  }
  return candle.time + TRENDLINE_DEFAULT_BAR_SEC;
}

/**
 * asOf для clip наклонки: close последней свечи серии (стабилен внутри ТФ).
 * Не использовать Date.now() — иначе points[1].time меняется каждую секунду → redraw.
 */
export function resolveLastCandleAsOfSec(
  candles: readonly BacktestingTest3Candle[],
  fallbackSec: number = Math.floor(Date.now() / 1000),
): number {
  if (!candles.length) {
    return fallbackSec;
  }
  const closeSec = resolveTrendlineCandleCloseSec(candles, candles.length - 1);
  return closeSec > 0 ? closeSec : fallbackSec;
}

/**
 * Конец первой закрытой свечи с close за линией после p2 (до asOf), иначе null.
 * Пробой подтверждается только после закрытия свечи (без look-ahead на close).
 * Возвращает close-time свечи пробития — луч рисуется через неё включительно.
 * Фитиль не считается пробоем. Цена линии — по индексам баров.
 */
export function findTrendlineCloseBreakSec(
  p1: BacktestingTest3TrendlinePoint,
  p2: BacktestingTest3TrendlinePoint,
  candles: readonly BacktestingTest3Candle[],
  asOfSec: number,
  kind: 'high' | 'low',
): number | null {
  if (!(p2.time > p1.time) || !(asOfSec > p2.time)) {
    return null;
  }
  const geo = resolveTrendlineBarGeometry(p1, p2, candles);
  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i];
    if (!candle || candle.time <= p2.time) continue;
    const closeSec = resolveTrendlineCandleCloseSec(candles, i);
    /** Пока свеча не закрылась — close ещё неизвестен, линия жива */
    if (closeSec > asOfSec) break;
    const linePrice = geo
      ? p1.price + geo.slopePerBar * (i - geo.i1)
      : trendlinePriceAt(p1, p2, candle.time);
    if (kind === 'high' && candle.close > linePrice) {
      return closeSec;
    }
    if (kind === 'low' && candle.close < linePrice) {
      return closeSec;
    }
  }
  return null;
}

/**
 * Пробой наклонки закрытием после p2: подтверждён, когда asOf >= close свечи пробоя.
 * high-tl: close выше линии; low-tl: close ниже. Фитиль — не пробой.
 * На интервале самой свечи пробития линия ещё считается живой (вход по M5).
 */
export function isTrendlineBrokenByClose(
  p1: BacktestingTest3TrendlinePoint,
  p2: BacktestingTest3TrendlinePoint,
  candles: readonly BacktestingTest3Candle[],
  asOfSec: number,
  kind: 'high' | 'low',
): boolean {
  return findTrendlineCloseBreakSec(p1, p2, candles, asOfSec, kind) != null;
}

/**
 * Правый край отрисовки: min(asOf, конец свечи close-пробоя), не левее p2.
 */
export function resolveTrendlineDrawUntilSec(
  p1: BacktestingTest3TrendlinePoint,
  p2: BacktestingTest3TrendlinePoint,
  candles: readonly BacktestingTest3Candle[],
  asOfSec: number,
  kind: 'high' | 'low',
): number {
  const breakSec = findTrendlineCloseBreakSec(p1, p2, candles, asOfSec, kind);
  if (breakSec != null) {
    return breakSec;
  }
  return asOfSec;
}

/**
 * Обрезает луч наклонки до asOf / drawUntilSec (для TV: без extendRight).
 * Якорь p2 сохраняется в points[1], если end ещё не дальше p2; иначе points[1] = конец луча.
 * Для стабильного fingerprint передавайте asOfSec = resolveLastCandleAsOfSec(candles), не Date.now().
 */
export function clipTrendlineOverlayForDraw(
  overlay: BacktestingTest3TrendlineOverlay,
  asOfSec: number,
  candles: readonly BacktestingTest3Candle[] = [],
): BacktestingTest3TrendlineOverlay & { extendRight: false } {
  const p1 = overlay.points[0];
  const p2 = overlay.points[1];
  if (!p1 || !p2) {
    return { ...overlay, extendRight: false };
  }
  let endSec = asOfSec;
  if (overlay.drawUntilSec != null) {
    endSec = Math.min(endSec, overlay.drawUntilSec);
  }
  if (!(endSec > p2.time)) {
    return { ...overlay, points: [p1, p2], extendRight: false };
  }
  return {
    ...overlay,
    points: [p1, { time: endSec, price: trendlinePriceAt(p1, p2, endSec, candles) }],
    extendRight: false,
  };
}

/** Span-пара: origin + якорь 2 + суффикс id (`''` ближняя, `'far-'` дальняя). */
interface SwingSpanPairPick {
  /** Первая точка (пик / дно). */
  origin: BacktestingTest3SwingPivot;
  /** Вторая точка (LH / HL). */
  anchor: BacktestingTest3SwingPivot;
  /** Вставка в id: `…-high-tl` или `…-far-high-tl`. */
  idInfix: '' | 'far-';
}

/**
 * Кандидаты LH после пика (span): цена ниже, мин. зазор, якорь ≤ asOf.
 */
function collectDescendingHighCandidates(
  highs: BacktestingTest3SwingPivot[],
  peakIdx: number,
  asOfSec: number,
): BacktestingTest3SwingPivot[] {
  const peak = highs[peakIdx];
  if (!peak) return [];
  const out: BacktestingTest3SwingPivot[] = [];
  for (let j = peakIdx + 1; j < highs.length; j += 1) {
    const candidate = highs[j];
    if (!candidate) continue;
    if (!(candidate.time <= asOfSec)) continue;
    if (!(candidate.price < peak.price)) continue;
    if (candidate.time - peak.time < BACKTESTING_TEST3_WEEK_SPAN_MIN_GAP_SEC) continue;
    out.push(candidate);
  }
  return out;
}

/**
 * Кандидаты HL после дна (span): цена выше, мин. зазор, якорь ≤ asOf.
 */
function collectAscendingLowCandidates(
  lows: BacktestingTest3SwingPivot[],
  troughIdx: number,
  asOfSec: number,
): BacktestingTest3SwingPivot[] {
  const trough = lows[troughIdx];
  if (!trough) return [];
  const out: BacktestingTest3SwingPivot[] = [];
  for (let j = troughIdx + 1; j < lows.length; j += 1) {
    const candidate = lows[j];
    if (!candidate) continue;
    if (!(candidate.time <= asOfSec)) continue;
    if (!(candidate.price > trough.price)) continue;
    if (candidate.time - trough.time < BACKTESTING_TEST3_WEEK_SPAN_MIN_GAP_SEC) continue;
    out.push(candidate);
  }
  return out;
}

/**
 * Ближняя + дальняя (непробитая, иначе просто дальняя) от одного origin.
 * Если якоря совпали — одна линия без `far-`.
 */
function pickNearAndFarSpanPairs(
  origin: BacktestingTest3SwingPivot,
  candidates: readonly BacktestingTest3SwingPivot[],
  candles: readonly BacktestingTest3Candle[],
  asOfSec: number,
  kind: 'high' | 'low',
): SwingSpanPairPick[] {
  if (!candidates.length) {
    return [];
  }
  const nearest = candidates[0]!;
  const p1 = { time: origin.time, price: origin.price };
  let farPool = candidates;
  if (candles.length > 0 && Number.isFinite(asOfSec)) {
    const unbroken = candidates.filter(
      (candidate) =>
        !isTrendlineBrokenByClose(
          p1,
          { time: candidate.time, price: candidate.price },
          candles,
          asOfSec,
          kind,
        ),
    );
    if (unbroken.length > 0) {
      farPool = unbroken;
    }
  }
  const farthest = farPool[farPool.length - 1]!;
  if (farthest.time === nearest.time && farthest.price === nearest.price) {
    return [{ origin, anchor: nearest, idInfix: '' }];
  }
  return [
    { origin, anchor: nearest, idInfix: '' },
    { origin, anchor: farthest, idInfix: 'far-' },
  ];
}

/**
 * Пары для сопротивления: recent — два последних high;
 * span — пик → ближняя LH и дальняя непробитая LH.
 */
function pickDescendingHighPairs(
  highs: BacktestingTest3SwingPivot[],
  mode: BacktestingTest3SwingTrendlineMode,
  candles: readonly BacktestingTest3Candle[] = [],
  asOfSec: number = Number.POSITIVE_INFINITY,
): SwingSpanPairPick[] {
  if (highs.length < 2) {
    return [];
  }
  if (mode === 'recent') {
    const a = highs[highs.length - 2]!;
    const b = highs[highs.length - 1]!;
    return b.price < a.price ? [{ origin: a, anchor: b, idInfix: '' }] : [];
  }
  let peakIdx = 0;
  for (let i = 1; i < highs.length; i += 1) {
    if (highs[i]!.price > highs[peakIdx]!.price) {
      peakIdx = i;
    }
  }
  const peak = highs[peakIdx]!;
  const candidates = collectDescendingHighCandidates(highs, peakIdx, asOfSec);
  return pickNearAndFarSpanPairs(peak, candidates, candles, asOfSec, 'high');
}

/**
 * Пары для поддержки: recent — два последних low;
 * span — дно → ближняя HL и дальняя непробитая HL.
 */
function pickAscendingLowPairs(
  lows: BacktestingTest3SwingPivot[],
  mode: BacktestingTest3SwingTrendlineMode,
  candles: readonly BacktestingTest3Candle[] = [],
  asOfSec: number = Number.POSITIVE_INFINITY,
): SwingSpanPairPick[] {
  if (lows.length < 2) {
    return [];
  }
  if (mode === 'recent') {
    const a = lows[lows.length - 2]!;
    const b = lows[lows.length - 1]!;
    return b.price > a.price ? [{ origin: a, anchor: b, idInfix: '' }] : [];
  }
  let troughIdx = 0;
  for (let i = 1; i < lows.length; i += 1) {
    if (lows[i]!.price < lows[troughIdx]!.price) {
      troughIdx = i;
    }
  }
  const trough = lows[troughIdx]!;
  const candidates = collectAscendingLowCandidates(lows, troughIdx, asOfSec);
  return pickNearAndFarSpanPairs(trough, candidates, candles, asOfSec, 'low');
}

/**
 * Цвет наклонки по периоду (не по mode): неделя фиолет/жёлтый, день красный/зелёный.
 */
function swingTrendlineColor(idPrefix: string, kind: 'high' | 'low'): string {
  const isWeek = idPrefix.includes('week');
  if (kind === 'high') {
    return isWeek ? readCssVar('--tmp-c084fc', '#c084fc') : readCssVar('--tmp-f87171', '#f87171');
  }
  return isWeek ? readCssVar('--tmp-facc15', '#facc15') : readCssVar('--tmp-4ade80', '#4ade80');
}

/**
 * Наклонка по swing high (снижение) или low (рост).
 * `recent` — два последних свинга (одна линия);
 * `span` — от экстремума две линии: ближайшая LH/HL и дальняя непробитая
 * (`…-high-tl` / `…-far-high-tl`; если якорь один — только без `far-`).
 * Луч обрезается по drawUntilSec (конец свечи close-пробоя), не бесконечно.
 */
export function buildSwingTrendlines(
  pivots: BacktestingTest3SwingPivot[],
  idPrefix: string = 'swing',
  mode: BacktestingTest3SwingTrendlineMode = 'recent',
  candles: readonly BacktestingTest3Candle[] = [],
  asOfSec: number = Number.POSITIVE_INFINITY,
): BacktestingTest3TrendlineOverlay[] {
  const highs = pivots.filter((p) => p.kind === 'high').sort((a, b) => a.time - b.time);
  const lows = pivots.filter((p) => p.kind === 'low').sort((a, b) => a.time - b.time);
  const lines: BacktestingTest3TrendlineOverlay[] = [];

  for (const pick of pickDescendingHighPairs(highs, mode, candles, asOfSec)) {
    const p1 = { time: pick.origin.time, price: pick.origin.price };
    const p2 = { time: pick.anchor.time, price: pick.anchor.price };
    const line: BacktestingTest3TrendlineOverlay = {
      id: `${idPrefix}-${pick.idInfix}high-tl`,
      lineColor: swingTrendlineColor(idPrefix, 'high'),
      points: [p1, p2],
    };
    if (candles.length > 0 && Number.isFinite(asOfSec)) {
      line.drawUntilSec = resolveTrendlineDrawUntilSec(p1, p2, candles, asOfSec, 'high');
    }
    lines.push(line);
  }

  for (const pick of pickAscendingLowPairs(lows, mode, candles, asOfSec)) {
    const p1 = { time: pick.origin.time, price: pick.origin.price };
    const p2 = { time: pick.anchor.time, price: pick.anchor.price };
    const line: BacktestingTest3TrendlineOverlay = {
      id: `${idPrefix}-${pick.idInfix}low-tl`,
      lineColor: swingTrendlineColor(idPrefix, 'low'),
      points: [p1, p2],
    };
    if (candles.length > 0 && Number.isFinite(asOfSec)) {
      line.drawUntilSec = resolveTrendlineDrawUntilSec(p1, p2, candles, asOfSec, 'low');
    }
    lines.push(line);
  }

  return lines;
}

/**
 * Цена наклонки в момент `time`.
 * Если переданы свечи с обоими якорями — интерполяция по индексу бара (как на графике);
 * иначе линейно по unix-времени.
 */
export function trendlinePriceAt(
  p1: BacktestingTest3TrendlinePoint,
  p2: BacktestingTest3TrendlinePoint,
  time: number,
  candles?: readonly BacktestingTest3Candle[],
): number {
  if (candles && candles.length >= 2) {
    const geo = resolveTrendlineBarGeometry(p1, p2, candles);
    if (geo) {
      const barIndex = resolveBarIndexForTime(candles, time);
      if (barIndex != null) {
        return p1.price + geo.slopePerBar * (barIndex - geo.i1);
      }
    }
  }
  const dt = p2.time - p1.time;
  if (!(dt > 0) || !Number.isFinite(p1.price) || !Number.isFinite(p2.price)) {
    return p1.price;
  }
  const slope = (p2.price - p1.price) / dt;
  return p1.price + slope * (time - p1.time);
}

/**
 * Индекс бара для `time` (дробный между соседними / экстраполяция за край).
 */
function resolveBarIndexForTime(
  candles: readonly BacktestingTest3Candle[],
  time: number,
): number | null {
  if (!candles.length) return null;
  for (let i = 0; i < candles.length; i += 1) {
    const t = candles[i]?.time;
    if (t == null) continue;
    if (t === time) return i;
    if (t > time) {
      if (i === 0) return 0;
      const prev = candles[i - 1]!;
      const dt = t - prev.time;
      if (!(dt > 0)) return i - 1;
      return i - 1 + (time - prev.time) / dt;
    }
  }
  const last = candles.length - 1;
  if (last < 1) return last;
  const a = candles[last - 1]!;
  const b = candles[last]!;
  const dt = b.time - a.time;
  if (!(dt > 0)) return last;
  return last + (time - b.time) / dt;
}

/**
 * Ложные пробои наклонки: тень пересекла линию, закрытие на «своей» стороне.
 * high-tl (сопротивление): high выше линии и close ниже.
 * low-tl (поддержка): low ниже линии и close выше.
 *
 * Сканируем всю отрисованную линию после первой точки (включая участок между
 * якорями): касания между p1 и p2 тоже ложные пробои. Якорные свечи p1/p2
 * пропускаем. Подтверждённый пробой закрытием не останавливает поиск —
 * иначе один шум на 15m гасит все последующие FK.
 */
export function findTrendlineFakeouts(
  line: BacktestingTest3TrendlineOverlay,
  candles: BacktestingTest3Candle[],
): BacktestingTest3TrendlineFakeout[] {
  const p1 = line.points[0];
  const p2 = line.points[1];
  if (!p1 || !p2) {
    return [];
  }
  const isHigh = line.id.endsWith('-high-tl');
  const isLow = line.id.endsWith('-low-tl');
  if (!isHigh && !isLow) {
    return [];
  }

  const anchorTimes = new Set([p1.time, p2.time]);
  const lineColor = line.lineColor?.trim() || (isHigh ? readCssVar('--tmp-c084fc', '#c084fc') : readCssVar('--tmp-facc15', '#facc15'));
  const results: BacktestingTest3TrendlineFakeout[] = [];
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const geo = resolveTrendlineBarGeometry(p1, p2, sorted);
  for (let i = 0; i < sorted.length; i += 1) {
    const candle = sorted[i]!;
    if (candle.time <= p1.time || anchorTimes.has(candle.time)) {
      continue;
    }
    const linePrice = geo
      ? p1.price + geo.slopePerBar * (i - geo.i1)
      : trendlinePriceAt(p1, p2, candle.time);
    if (!(linePrice > 0) || !Number.isFinite(linePrice)) {
      continue;
    }

    if (isHigh) {
      if (candle.high > linePrice && candle.close < linePrice) {
        results.push({
          id: `${line.id}-fk-${candle.time}`,
          time: candle.time,
          price: candle.high,
          kind: 'high',
          trendlineId: line.id,
          lineColor,
        });
      }
      continue;
    }

    if (candle.low < linePrice && candle.close > linePrice) {
      results.push({
        id: `${line.id}-fk-${candle.time}`,
        time: candle.time,
        price: candle.low,
        kind: 'low',
        trendlineId: line.id,
        lineColor,
      });
    }
  }
  return results;
}

/**
 * Экстремум high/low в диапазоне [fromSec, toSec) по 15m (первое появление).
 */
export function findExtremumLevel(
  candles: BacktestingTest3Candle[],
  fromSec: number,
  toSec: number,
  kind: 'high' | 'low',
): BacktestingTest3PriceLevel | null {
  if (!(toSec > fromSec)) {
    return null;
  }
  const inRange = candles
    .filter((c) => c.time >= fromSec && c.time < toSec)
    .sort((a, b) => a.time - b.time);
  if (!inRange.length) {
    return null;
  }

  let best = inRange[0];
  for (const candle of inRange) {
    if (kind === 'high') {
      if (candle.high > best.high) {
        best = candle;
      }
    } else if (candle.low < best.low) {
      best = candle;
    }
  }

  const price = kind === 'high' ? best.high : best.low;
  if (!(price > 0)) {
    return null;
  }
  return { price, time: best.time };
}

/**
 * Тело свечи пересекает уровень: min(O,C) < price < max(O,C).
 * Тень не считается.
 */
export function candleBodyIntersectsLevel(
  candle: Pick<BacktestingTest3Candle, 'open' | 'close'>,
  levelPrice: number,
): boolean {
  if (!(levelPrice > 0) || !Number.isFinite(candle.open) || !Number.isFinite(candle.close)) {
    return false;
  }
  const bodyHigh = Math.max(candle.open, candle.close);
  const bodyLow = Math.min(candle.open, candle.close);
  return bodyLow < levelPrice && bodyHigh > levelPrice;
}

/**
 * Уровень пробит, если после бара появления есть свеча с пересечением уровня телом.
 */
export function isLevelBrokenByBody(
  level: BacktestingTest3PriceLevel,
  candles: BacktestingTest3Candle[],
): boolean {
  return candles.some((c) => c.time > level.time && candleBodyIntersectsLevel(c, level.price));
}

/**
 * Горизонтальная линия от бара появления экстремума до now (с продлением вправо в TV).
 */
export function buildLevelRay(
  id: string,
  level: BacktestingTest3PriceLevel,
  endTime: number,
  lineColor: string,
  text: string,
): BacktestingTest3TrendlineOverlay {
  const end = Math.max(endTime, level.time + 900);
  return {
    id,
    text,
    lineColor,
    points: [
      { time: level.time, price: level.price },
      { time: end, price: level.price },
    ],
  };
}

/**
 * Хай/лой по всем периодам (день/неделя × текущий/предыдущий), если есть данные.
 */
export function computePeriodExtremes(
  m15Candles: BacktestingTest3Candle[],
  nowSec: number = Math.floor(Date.now() / 1000),
  periods: BacktestingTest3PeriodRange[] = resolvePeriodRanges(nowSec),
): BacktestingTest3PeriodExtremes[] {
  return periods.map((period) => ({
    period,
    high: findExtremumLevel(m15Candles, period.fromSec, period.toSec, 'high'),
    low: findExtremumLevel(m15Candles, period.fromSec, period.toSec, 'low'),
  }));
}

/**
 * @deprecated используйте computePeriodExtremes
 * Хай/лой прошлого дня и текущей недели (совместимость с тестами).
 */
export function computeDayAndWeekLevels(
  dailyCandles: BacktestingTest3Candle[],
  m15Candles: BacktestingTest3Candle[] = [],
  nowSec: number = Math.floor(Date.now() / 1000),
): {
  pdh: BacktestingTest3PriceLevel | null;
  pdl: BacktestingTest3PriceLevel | null;
  wh: BacktestingTest3PriceLevel | null;
  wl: BacktestingTest3PriceLevel | null;
} {
  const extremes = computePeriodExtremes(m15Candles, nowSec);
  const byId = new Map(extremes.map((e) => [e.period.id, e]));
  let pdh = byId.get('prev_day')?.high ?? null;
  let pdl = byId.get('prev_day')?.low ?? null;
  let wh = byId.get('curr_week')?.high ?? null;
  let wl = byId.get('curr_week')?.low ?? null;

  /** Fallback на дневные свечи, если 15m пустые */
  if ((!pdh || !pdl) && dailyCandles.length) {
    const sortedDaily = [...dailyCandles].sort((a, b) => a.time - b.time);
    const todayStart = dayjs.unix(nowSec).tz(MSK).startOf('day').unix();
    const completedDays = sortedDaily.filter((c) => c.time < todayStart);
    const prevDay = completedDays.length ? completedDays[completedDays.length - 1] : null;
    if (prevDay) {
      if (!pdh && prevDay.high > 0) {
        pdh = { price: prevDay.high, time: prevDay.time };
      }
      if (!pdl && prevDay.low > 0) {
        pdl = { price: prevDay.low, time: prevDay.time };
      }
    }
  }

  return { pdh, pdl, wh, wl };
}

/**
 * Два уровня считаются дубликатами: близкая цена (и при необходимости то же время).
 * Близкая цена без учёта времени — чтобы не двоить день/неделю и S/R на одной высоте.
 * При совпадении периодных H/L подписи склеиваются (см. mergeHorizontalLevelLabels).
 */
export function isDuplicateHorizontalLevel(
  a: BacktestingTest3PriceLevel,
  b: BacktestingTest3PriceLevel,
  clusterPct: number = BACKTESTING_TEST3_SR_CLUSTER_PCT,
  timeSlackSec: number = 900,
): boolean {
  if (!(a.price > 0) || !(b.price > 0)) {
    return false;
  }
  const priceClose = Math.abs(a.price - b.price) / Math.max(a.price, b.price) <= clusterPct / 100;
  if (!priceClose) {
    /** Одна свеча — два уровня разной высоты (хай и «почти хай» S/R) */
    const timeClose = Math.abs(a.time - b.time) <= timeSlackSec;
    if (!timeClose) {
      return false;
    }
    /** С той же точки: считаем дублем, если разница < 0.25% */
    return Math.abs(a.price - b.price) / Math.max(a.price, b.price) <= 0.25 / 100;
  }
  return true;
}

/**
 * Склеивает подписи совпавших уровней: «CDH / WH».
 */
export function mergeHorizontalLevelLabels(existing: string, incoming: string): string {
  const parts = existing
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  const next = incoming.trim();
  if (!next || parts.includes(next)) {
    return existing;
  }
  return [...parts, next].join(' / ');
}

/**
 * Формат цены для подписи хай/лой на графике.
 */
export function formatHighLowLevelPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) {
    return '';
  }
  if (price >= 1000) {
    return price.toFixed(2);
  }
  if (price >= 100) {
    return price.toFixed(3);
  }
  if (price >= 10) {
    return price.toFixed(4);
  }
  return price.toFixed(5);
}

/**
 * Подпись уровня с ценой: «PDH 11.4520», «CDH / WH 12.3400».
 */
export function formatHighLowLevelLabel(baseLabel: string, price: number): string {
  const base = baseLabel.trim();
  const priceText = formatHighLowLevelPrice(price);
  if (!base) {
    return priceText;
  }
  if (!priceText) {
    return base;
  }
  return `${base} ${priceText}`;
}

/**
 * Подпись хая периода на графике.
 */
function highLabelForPeriod(id: BacktestingTest3PeriodId): string {
  switch (id) {
    case 'prev_day':
      return 'PDH';
    case 'curr_day':
      return 'CDH';
    case 'prev_week':
      return 'PWH';
    case 'curr_week':
      return 'WH';
    default:
      return 'H';
  }
}

/**
 * Подпись лоя периода на графике.
 */
function lowLabelForPeriod(id: BacktestingTest3PeriodId): string {
  switch (id) {
    case 'prev_day':
      return 'PDL';
    case 'curr_day':
      return 'CDL';
    case 'prev_week':
      return 'PWL';
    case 'curr_week':
      return 'WL';
    default:
      return 'L';
  }
}

/**
 * Id периода из id кандидата (`curr_day-low` → `curr_day`).
 */
function periodIdFromCandidateId(id: string): BacktestingTest3PeriodId | null {
  if (id.startsWith('prev_day')) {
    return 'prev_day';
  }
  if (id.startsWith('curr_day')) {
    return 'curr_day';
  }
  if (id.startsWith('prev_week')) {
    return 'prev_week';
  }
  if (id.startsWith('curr_week')) {
    return 'curr_week';
  }
  return null;
}

/**
 * Можно ли склеивать два периодных H/L: CDH/WH в один день — да; PDL/CDL — нет.
 */
export function canMergePeriodLevelLabels(
  existingId: string,
  incomingId: string,
  existingLevel?: BacktestingTest3PriceLevel,
  incomingLevel?: BacktestingTest3PriceLevel,
): boolean {
  const a = periodIdFromCandidateId(existingId);
  const b = periodIdFromCandidateId(incomingId);
  if (a == null || b == null) {
    return true;
  }
  if (a === b) {
    return true;
  }
  /** Вчера и сегодня — разные уровни, даже при почти равной цене */
  if ((a === 'prev_day' && b === 'curr_day') || (a === 'curr_day' && b === 'prev_day')) {
    return false;
  }
  /**
   * CD + CW: склеиваем только если экстремум в один календарный день МСК.
   * Иначе CDL≈WL вчерашнего лоя даёт подпись CDL на вчерашней цене.
   */
  if (
    ((a === 'curr_day' && b === 'curr_week') || (a === 'curr_week' && b === 'curr_day')) &&
    existingLevel &&
    incomingLevel
  ) {
    const dayA = dayjs.unix(existingLevel.time).tz(MSK).startOf('day').unix();
    const dayB = dayjs.unix(incomingLevel.time).tz(MSK).startOf('day').unix();
    return dayA === dayB;
  }
  return true;
}

/**
 * Собирает горизонтальные и наклонные оверлеи за предыдущий/текущий день и неделю.
 * @param fakeoutCandles свечи для FK (лучше 5m); по умолчанию — m15
 */
export function buildChartLevels(
  dailyCandles: BacktestingTest3Candle[],
  m15Candles: BacktestingTest3Candle[],
  nowSec: number = Math.floor(Date.now() / 1000),
  fakeoutCandles: BacktestingTest3Candle[] = m15Candles,
): BacktestingTest3ChartLevels {
  const periods = resolvePeriodRanges(nowSec);
  const periodExtremes = computePeriodExtremes(m15Candles, nowSec, periods);
  const positionOverlays: TWChartPositionOverlay[] = [];
  const trendlineOverlays: BacktestingTest3TrendlineOverlay[] = [];

  interface HorizontalCandidate {
    /** Id луча */
    id: string;
    /** Уровень */
    level: BacktestingTest3PriceLevel;
    /** Цвет */
    lineColor: string;
    /** Подпись */
    text: string;
    /** Приоритет: меньше — важнее (период H/L важнее S/R) */
    priority: number;
  }

  const candidates: HorizontalCandidate[] = [];

  for (const { period, high, low } of periodExtremes) {
    /** WH/WL только за текущую неделю; prev_week — только для наклонок */
    if (period.id === 'prev_week') {
      continue;
    }
    /** Периодные H/L всегда рисуем — это факт дня/недели, не S/R */
    if (high) {
      candidates.push({
        id: `${period.id}-high`,
        level: high,
        lineColor: period.levelColor,
        text: highLabelForPeriod(period.id),
        priority: 1,
      });
    }
    if (low) {
      candidates.push({
        id: `${period.id}-low`,
        level: low,
        lineColor: period.levelColor,
        text: lowLabelForPeriod(period.id),
        priority: 1,
      });
    }
  }

  /** Fallback дневных экстремумов, если 15m не покрыли prev_day */
  const { pdh, pdl, wh, wl } = computeDayAndWeekLevels(dailyCandles, m15Candles, nowSec);
  if (pdh && !periodExtremes.find((e) => e.period.id === 'prev_day')?.high) {
    candidates.push({
      id: 'prev_day-high-fallback',
      level: pdh,
      lineColor: 'var(--tmp-fbbf24)',
      text: 'PDH',
      priority: 1,
    });
  }
  if (pdl && !periodExtremes.find((e) => e.period.id === 'prev_day')?.low) {
    candidates.push({
      id: 'prev_day-low-fallback',
      level: pdl,
      lineColor: 'var(--tmp-fbbf24)',
      text: 'PDL',
      priority: 1,
    });
  }

  const allPivots = findSwingPivots(m15Candles);
  /** Все актуальные (непробитые телом) S/R за текущую неделю */
  const currWeek = periods.find((p) => p.id === 'curr_week');
  const srFrom = currWeek?.fromSec ?? periods[0]?.fromSec ?? 0;
  const srTo = currWeek?.toSec ?? nowSec + 1;
  const srPivots = filterPivotsInPeriod(allPivots, srFrom, srTo);
  const srLevels = clusterSrLevels(srPivots, BACKTESTING_TEST3_SR_CLUSTER_PCT, Number.POSITIVE_INFINITY).filter(
    (level) => !isLevelBrokenByBody({ price: level.price, time: level.time }, m15Candles),
  );

  for (const level of srLevels) {
    const priceLevel = { price: level.price, time: level.time };
    const isRes = level.kind === 'high';
    candidates.push({
      id: `sr-${isRes ? 'r' : 's'}-${level.time}`,
      level: priceLevel,
      lineColor: isRes ? 'var(--tmp-fb7185)' : 'var(--tmp-34d399)',
      text: isRes ? 'R' : 'S',
      priority: 2,
    });
  }

  candidates.sort((a, b) => a.priority - b.priority || a.level.time - b.level.time);
  const accepted: HorizontalCandidate[] = [];
  for (const candidate of candidates) {
    const existing = accepted.find((a) => isDuplicateHorizontalLevel(a.level, candidate.level));
    if (existing) {
      /** День и неделя на одной цене — оба лейбла; S/R на той же цене отбрасываем */
      if (existing.priority === 1 && candidate.priority === 1) {
        if (!canMergePeriodLevelLabels(existing.id, candidate.id, existing.level, candidate.level)) {
          accepted.push({ ...candidate });
          continue;
        }
        existing.text = mergeHorizontalLevelLabels(existing.text, candidate.text);
        /**
         * При склейке CD+CW оставляем более раннюю точку появления (луч от первого касания).
         * Цену берём ту же (дубликат по цене).
         */
        if (candidate.level.time < existing.level.time) {
          existing.level = candidate.level;
          existing.id = candidate.id;
          existing.lineColor = candidate.lineColor;
        }
      }
      continue;
    }
    accepted.push({ ...candidate });
  }

  for (const candidate of accepted) {
    const labelWithPrice = formatHighLowLevelLabel(candidate.text, candidate.level.price);
    /** Бейдж на шкале цены (линия скрыта). */
    positionOverlays.push({
      id: candidate.id,
      price: candidate.level.price,
      text: '',
      quantity: labelWithPrice,
      lineColor: candidate.lineColor,
      labelOnly: true,
    });
    /** Луч от свечи, на которой посчитан экстремум. */
    trendlineOverlays.push(
      buildLevelRay(candidate.id, candidate.level, nowSec, candidate.lineColor, ''),
    );
  }

  /**
   * Наклонки: curr_day + prev_week + curr_week — span (ближняя + дальняя непробитая LH/HL).
   * prev_week нужен в пн/вт, иначе структура прошлой ISO-недели пропадает.
   */
  const swingTrendlines: BacktestingTest3TrendlineOverlay[] = [];
  for (const period of periods) {
    if (period.id === 'prev_day') continue;
    const periodPivots = filterPivotsInPeriod(allPivots, period.fromSec, period.toSec);
    /** Close-пробой для обрезки луча — по 15m (как якоря свингов). */
    swingTrendlines.push(
      ...buildSwingTrendlines(periodPivots, period.id, 'span', m15Candles, nowSec),
    );
  }
  trendlineOverlays.push(...swingTrendlines);

  const trendlineFakeouts = swingTrendlines.flatMap((line) =>
    findTrendlineFakeouts(line, fakeoutCandles),
  );

  return {
    positionOverlays,
    trendlineOverlays,
    trendlineFakeouts,
    periodExtremes,
    pdh,
    pdl,
    wh,
    wl,
  };
}
