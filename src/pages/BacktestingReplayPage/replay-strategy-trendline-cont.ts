// @ts-nocheck
/**
 * Стратегия «Наклонка RR≥1»:
 * дневные и недельные swing-наклонки (curr_day + prev_week + curr_week span);
 * вход от касания уже сформированной линии (без FK-подтверждения close);
 * стоп за прошлым касанием / p2; тейк — круглое 0.05 с добором до RR≥1;
 * повторные касания той же линии — игнор (без усреднения), пока позиция открыта.
 */

import type { BacktestingTest3Candle } from '../BacktestingTest3Page/backtesting-test3-atrp';
import { BACKTESTING_TEST3_SWING_K } from '../BacktestingTest3Page/backtesting-test3-config';
import {
  buildSwingTrendlines,
  filterPivotsInPeriod,
  findSwingPivots,
  isTrendlineBrokenByClose,
  resolvePeriodRanges,
  trendlinePriceAt,
  type BacktestingTest3TrendlineOverlay,
} from '../BacktestingTest3Page/backtesting-test3-levels';
import {
  IMBALANCE_MIN_TP_PTS,
  IMBALANCE_ROUND_STEP,
  calcImbalanceRr,
  nearestImbalanceRoundTp,
} from './replay-strategy-imbalance';

/** Какие наклонки торгуем (high / low / обе). */
export type TrendlineContLineFilter = 'both' | 'high' | 'low';

/** Период наклонки в стратегии. */
export type TrendlineContPeriod = 'curr_day' | 'curr_week';

/** Касание линии на 5m. */
export interface TrendlineContTouch {
  /** Open time бара, sec */
  time: number;
  /** Экстремум касания (high для resistance / low для support) */
  price: number;
}

/** Дефолт пункта (CNYRUB), если minstep не передан. */
export const TRENDLINE_CONT_DEFAULT_POINT = 0.0005;
/** Дефолт шага круглого тейка (CNYRUB). */
export const TRENDLINE_CONT_DEFAULT_ROUND_STEP = IMBALANCE_ROUND_STEP;
/** Запас стопа за прошлым касанием, пункты. */
export const TRENDLINE_CONT_STOP_PAD_PTS = 1;
/** Мин. planned RR для первого входа (пресет «Наклонка»). */
export const TRENDLINE_CONT_MIN_RR = 1;
/** Target RR пресета «Наклонка RR2» (YTD best). */
export const TRENDLINE_CONT_RR2 = 2;
/**
 * Часы MSK без входа (пресет RR2 Skip).
 */
export const TRENDLINE_CONT_SKIP_HOURS_MSK: readonly number[] = [12, 14, 17];
/** Пауза после полного выхода, ms. */
export const TRENDLINE_CONT_BUSY_MS = 5 * 60 * 1000;
/** ТФ касания / входа, sec. */
export const TRENDLINE_CONT_FK_SEC = 5 * 60;
/** ТФ свингов, sec. */
export const TRENDLINE_CONT_SWING_SEC = 15 * 60;
/**
 * Макс. входов в позицию (включая первый).
 * 1 = без усреднения: повторные касания той же линии пропускаются.
 */
export const TRENDLINE_CONT_MAX_ADDS = 1;
/** Запас шагов тейка при доборе RR (SI с round=250 и большим риском). */
const TRENDLINE_CONT_MAX_TP_STEPS = 200;

/**
 * Шаг цены и круглый тейк по minstep / уровню цены.
 * SI (~80k, minstep=1) → round 250; GOLD (minstep=0.1) → 1; CNYRUB → 0.05.
 */
export function resolveTrendlineContInstrumentParams(
  minstep: number | null | undefined,
  refPrice: number = 0,
): { point: number; roundStep: number } {
  const point =
    minstep != null && Number.isFinite(minstep) && minstep > 0
      ? minstep
      : TRENDLINE_CONT_DEFAULT_POINT;
  if (point < 0.01) {
    return { point, roundStep: TRENDLINE_CONT_DEFAULT_ROUND_STEP };
  }
  if (point < 1) {
    return { point, roundStep: 1 };
  }
  if (refPrice >= 10_000) {
    return { point, roundStep: 250 };
  }
  if (refPrice >= 1_000) {
    return { point, roundStep: 10 };
  }
  return { point, roundStep: Math.max(point, 1) };
}

/** Сигнал касания / входа / усреднения. */
export interface TrendlineContSignal {
  /** Id (line + touch time) */
  id: string;
  /** buy / sell */
  side: 'buy' | 'sell';
  /** Время входа = open 5m бара касания, ms */
  entryMs: number;
  /** Цена входа = цена наклонки в момент касания */
  entry: number;
  /** Стоп за прошлым касанием */
  stop: number;
  /** Тейк (круглый от entry; при усреднении пересчитается) */
  tp: number;
  /** Planned RR от этого касания */
  rr: number;
  /** Id наклонки (`curr_day-low-tl` / `curr_week-high-tl` …) */
  lineId: string;
  /** Период наклонки */
  period: TrendlineContPeriod;
  /** Экстремум касания (для следующего стопа) */
  touchPrice: number;
}

/** Состояние стратегии. */
export interface TrendlineContState {
  /** 15m история */
  m15: BacktestingTest3Candle[];
  /** 5m история */
  m5: BacktestingTest3Candle[];
  /** Начало торгового дня, unix sec */
  dayStartSec: number;
  /** Конец дня (exclusive), unix sec */
  dayEndSec: number;
  /** Фильтр линий (both / только high / только low) */
  lineFilter: TrendlineContLineFilter;
  /** Target RR: тейк добирается до этого значения */
  minRr: number;
  /** Часы MSK, в которые новые касания не торгуем (пусто = без фильтра) */
  skipHoursMsk: readonly number[];
  /** Шаг цены инструмента (minstep) */
  point: number;
  /** Шаг круглого тейка */
  roundStep: number;
  /** Предрасчитанные касания дня */
  signals: TrendlineContSignal[];
  /** Индекс следующего сигнала */
  nextSignalIdx: number;
  /** Занято до, ms (после полного выхода) */
  busyUntilMs: number;
  /** Свечи загружены */
  ready: boolean;
  /** Активная линия позиции */
  openLineId: string | null;
  /** Число входов в текущей позиции (усреднения) */
  openAdds: number;
  /**
   * До этого ms не проверяем TP (после усреднения тейк мог сузиться —
   * не закрывать на том же 5m баре).
   */
  suppressTpUntilMs: number;
}

/**
 * Пустое состояние.
 */
export function createTrendlineContState(): TrendlineContState {
  return {
    m15: [],
    m5: [],
    dayStartSec: 0,
    dayEndSec: 0,
    lineFilter: 'both',
    minRr: TRENDLINE_CONT_MIN_RR,
    skipHoursMsk: [],
    point: TRENDLINE_CONT_DEFAULT_POINT,
    roundStep: TRENDLINE_CONT_DEFAULT_ROUND_STEP,
    signals: [],
    nextSignalIdx: 0,
    busyUntilMs: Number.NEGATIVE_INFINITY,
    ready: false,
    openLineId: null,
    openAdds: 0,
    suppressTpUntilMs: Number.NEGATIVE_INFINITY,
  };
}

/**
 * Сброс курсора (свечи/сигналы сохраняются).
 */
export function resetTrendlineContRuntime(state: TrendlineContState): void {
  state.nextSignalIdx = 0;
  state.busyUntilMs = Number.NEGATIVE_INFINITY;
  state.openLineId = null;
  state.openAdds = 0;
  state.suppressTpUntilMs = Number.NEGATIVE_INFINITY;
}

/**
 * Полный сброс.
 */
export function resetTrendlineContState(state: TrendlineContState): void {
  state.m15 = [];
  state.m5 = [];
  state.dayStartSec = 0;
  state.dayEndSec = 0;
  state.lineFilter = 'both';
  state.minRr = TRENDLINE_CONT_MIN_RR;
  state.skipHoursMsk = [];
  state.point = TRENDLINE_CONT_DEFAULT_POINT;
  state.roundStep = TRENDLINE_CONT_DEFAULT_ROUND_STEP;
  state.signals = [];
  state.nextSignalIdx = 0;
  state.busyUntilMs = Number.NEGATIVE_INFINITY;
  state.ready = false;
  state.openLineId = null;
  state.openAdds = 0;
  state.suppressTpUntilMs = Number.NEGATIVE_INFINITY;
}

/**
 * Час суток MSK (0–23) из unix ms.
 */
export function trendlineContMskHour(entryMs: number): number {
  return new Date(entryMs + 3 * 3600 * 1000).getUTCHours();
}

/**
 * Разрешён ли вход в этот час MSK.
 */
export function isTrendlineContEntryHourAllowed(
  entryMs: number,
  skipHoursMsk: readonly number[] = [],
): boolean {
  if (!skipHoursMsk.length) return true;
  const hour = trendlineContMskHour(entryMs);
  return !skipHoursMsk.includes(hour);
}

/**
 * Задаёт свечи дня и пересчитывает сигналы.
 */
export function setTrendlineContCandles(
  state: TrendlineContState,
  m15: readonly BacktestingTest3Candle[],
  m5: readonly BacktestingTest3Candle[],
  dayStartSec: number,
  dayEndSec: number,
  lineFilter: TrendlineContLineFilter = 'both',
  minRr: number = TRENDLINE_CONT_MIN_RR,
  skipHoursMsk: readonly number[] = [],
  point: number = TRENDLINE_CONT_DEFAULT_POINT,
  roundStep: number = TRENDLINE_CONT_DEFAULT_ROUND_STEP,
): void {
  state.m15 = [...m15].sort((a, b) => a.time - b.time);
  state.m5 = [...m5].sort((a, b) => a.time - b.time);
  state.dayStartSec = dayStartSec;
  state.dayEndSec = dayEndSec;
  state.lineFilter = lineFilter;
  state.minRr = minRr;
  state.skipHoursMsk = skipHoursMsk;
  state.point = point > 0 ? point : TRENDLINE_CONT_DEFAULT_POINT;
  state.roundStep = roundStep > 0 ? roundStep : TRENDLINE_CONT_DEFAULT_ROUND_STEP;
  state.signals = buildTrendlineContSignals(
    state.m15,
    state.m5,
    dayStartSec,
    dayEndSec,
    minRr,
    lineFilter,
    skipHoursMsk,
    state.point,
    state.roundStep,
  );
  state.nextSignalIdx = 0;
  state.busyUntilMs = Number.NEGATIVE_INFINITY;
  state.openLineId = null;
  state.openAdds = 0;
  state.suppressTpUntilMs = Number.NEGATIVE_INFINITY;
  state.ready = state.m15.length > 0 && state.m5.length > 0;
}

/**
 * Пивоты, подтверждённые к asOfSec.
 */
export function confirmedSwingPivots(
  m15: readonly BacktestingTest3Candle[],
  asOfSec: number,
  k: number = BACKTESTING_TEST3_SWING_K,
): ReturnType<typeof findSwingPivots> {
  const closed = m15.filter((c) => c.time + TRENDLINE_CONT_SWING_SEC <= asOfSec);
  if (closed.length < k * 2 + 1) return [];
  return findSwingPivots(closed, k);
}

/**
 * Фильтр «живых» span-наклонок периода (сформированы, не пробиты close).
 */
function filterActiveTrendlines(
  lines: readonly BacktestingTest3TrendlineOverlay[],
  m15: readonly BacktestingTest3Candle[],
  asOfSec: number,
  lineFilter: TrendlineContLineFilter,
): BacktestingTest3TrendlineOverlay[] {
  return lines.filter((line) => {
    const p1 = line.points[0];
    const p2 = line.points[1];
    if (!p1 || !p2) return false;
    if (!(asOfSec > p2.time + BACKTESTING_TEST3_SWING_K * TRENDLINE_CONT_SWING_SEC)) {
      return false;
    }
    const kind = line.id.endsWith('-high-tl') ? 'high' : line.id.endsWith('-low-tl') ? 'low' : null;
    if (!kind) return false;
    if (lineFilter === 'high' && kind !== 'high') return false;
    if (lineFilter === 'low' && kind !== 'low') return false;
    return !isTrendlineBrokenByClose(p1, p2, m15, asOfSec, kind);
  });
}

/**
 * Внутридневные наклонки (span) — зелёная low / красная high.
 */
export function activeDayTrendlinesAt(
  m15: readonly BacktestingTest3Candle[],
  asOfSec: number,
  lineFilter: TrendlineContLineFilter = 'both',
): BacktestingTest3TrendlineOverlay[] {
  const pivots = confirmedSwingPivots(m15, asOfSec);
  const day = resolvePeriodRanges(asOfSec).find((p) => p.id === 'curr_day');
  if (!day) return [];
  const periodPivots = filterPivotsInPeriod(pivots, day.fromSec, day.toSec);
  const lines = buildSwingTrendlines(periodPivots, 'curr_day', 'span', m15, asOfSec);
  return filterActiveTrendlines(lines, m15, asOfSec, lineFilter);
}

/**
 * Недельные наклонки (span) — жёлтая low / фиолетовая high.
 * curr_week + prev_week (чтобы структура прошлой ISO-недели не пропадала в пн).
 */
export function activeWeekTrendlinesAt(
  m15: readonly BacktestingTest3Candle[],
  asOfSec: number,
  lineFilter: TrendlineContLineFilter = 'both',
): BacktestingTest3TrendlineOverlay[] {
  const pivots = confirmedSwingPivots(m15, asOfSec);
  const periods = resolvePeriodRanges(asOfSec);
  const lines: BacktestingTest3TrendlineOverlay[] = [];
  for (const week of periods) {
    if (week.id !== 'curr_week' && week.id !== 'prev_week') continue;
    const periodPivots = filterPivotsInPeriod(pivots, week.fromSec, week.toSec);
    lines.push(...buildSwingTrendlines(periodPivots, week.id, 'span', m15, asOfSec));
  }
  return filterActiveTrendlines(lines, m15, asOfSec, lineFilter);
}

/**
 * Все наклонки стратегии: день + неделя.
 */
export function activeTrendlineContLinesAt(
  m15: readonly BacktestingTest3Candle[],
  asOfSec: number,
  lineFilter: TrendlineContLineFilter = 'both',
): BacktestingTest3TrendlineOverlay[] {
  return [
    ...activeDayTrendlinesAt(m15, asOfSec, lineFilter),
    ...activeWeekTrendlinesAt(m15, asOfSec, lineFilter),
  ];
}

/**
 * Период из id наклонки.
 */
export function trendlineContPeriodFromLineId(lineId: string): TrendlineContPeriod {
  return lineId.startsWith('curr_week') || lineId.startsWith('prev_week') ? 'curr_week' : 'curr_day';
}

/**
 * Касание сформированной наклонки без FK-подтверждения close.
 * high: high достал линию, open не выше (подход снизу).
 * low: low достал линию, open не ниже.
 */
export function isTrendlineContTouch(
  bar: BacktestingTest3Candle,
  linePrice: number,
  kind: 'high' | 'low',
): boolean {
  if (!(linePrice > 0) || !Number.isFinite(linePrice)) return false;
  if (kind === 'high') {
    return bar.high + 1e-12 >= linePrice && bar.open <= linePrice + 1e-12;
  }
  return bar.low - 1e-12 <= linePrice && bar.open + 1e-12 >= linePrice;
}

/**
 * Касания линии после formedAt (по 5m).
 */
export function findTrendlineContTouches(
  line: BacktestingTest3TrendlineOverlay,
  candles: readonly BacktestingTest3Candle[],
  formedAtSec: number,
): TrendlineContTouch[] {
  const p1 = line.points[0];
  const p2 = line.points[1];
  if (!p1 || !p2) return [];
  const kind = line.id.endsWith('-high-tl') ? 'high' : line.id.endsWith('-low-tl') ? 'low' : null;
  if (!kind) return [];
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const out: TrendlineContTouch[] = [];
  for (const bar of sorted) {
    if (bar.time <= formedAtSec) continue;
    const linePrice = trendlinePriceAt(p1, p2, bar.time, sorted);
    if (!isTrendlineContTouch(bar, linePrice, kind)) continue;
    out.push({ time: bar.time, price: kind === 'high' ? bar.high : bar.low });
  }
  return out;
}

/**
 * Стоп / тейк / RR для касания.
 * Тейк — круглый (roundStep); при необходимости сдвигается дальше, пока RR ≥ targetRr.
 */
export function calcTrendlineContStopTp(
  side: 'buy' | 'sell',
  entry: number,
  prevTouchPrice: number,
  targetRr: number = TRENDLINE_CONT_MIN_RR,
  point: number = TRENDLINE_CONT_DEFAULT_POINT,
  roundStep: number = TRENDLINE_CONT_DEFAULT_ROUND_STEP,
): { stop: number; tp: number; rr: number } | null {
  const px = point > 0 ? point : TRENDLINE_CONT_DEFAULT_POINT;
  const pad = TRENDLINE_CONT_STOP_PAD_PTS * px;
  const minRisk = px;
  const wantRr = Math.max(0, targetRr);
  let stop: number;
  if (side === 'sell') {
    stop = prevTouchPrice + pad;
    if (stop <= entry) stop = entry + minRisk;
  } else {
    stop = prevTouchPrice - pad;
    if (stop >= entry) stop = entry - minRisk;
  }
  const risk = side === 'sell' ? stop - entry : entry - stop;
  if (!(risk >= minRisk - 1e-12)) return null;

  const tp = calcTrendlineContTpForEntryStop(side, entry, stop, wantRr, px, roundStep);
  if (tp == null) return null;
  const rr = calcImbalanceRr(side, entry, stop, tp);
  if (rr == null) return null;
  return { stop, tp, rr };
}

/**
 * Круглый тейк от entry с добором до RR ≥ targetRr относительно stop.
 */
export function calcTrendlineContTpForEntryStop(
  side: 'buy' | 'sell',
  entry: number,
  stop: number,
  targetRr: number = TRENDLINE_CONT_MIN_RR,
  point: number = TRENDLINE_CONT_DEFAULT_POINT,
  roundStep: number = TRENDLINE_CONT_DEFAULT_ROUND_STEP,
): number | null {
  const px = point > 0 ? point : TRENDLINE_CONT_DEFAULT_POINT;
  const step = roundStep > 0 ? roundStep : TRENDLINE_CONT_DEFAULT_ROUND_STEP;
  const minReward = IMBALANCE_MIN_TP_PTS * px;
  const wantRr = Math.max(0, targetRr);
  const risk = side === 'sell' ? stop - entry : entry - stop;
  if (!(risk >= px - 1e-12)) return null;

  let tp = nearestImbalanceRoundTp(side, entry, step);
  if (tp == null) return null;
  if (side === 'buy') {
    while (tp - entry < minReward - 1e-12) {
      tp = Math.round((tp + step) * 1e10) / 1e10;
    }
  } else {
    while (entry - tp < minReward - 1e-12) {
      tp = Math.round((tp - step) * 1e10) / 1e10;
    }
  }
  let rr = calcImbalanceRr(side, entry, stop, tp);
  if (rr == null) return null;
  let steps = 0;
  while (rr < wantRr - 1e-12 && steps < TRENDLINE_CONT_MAX_TP_STEPS) {
    tp = side === 'buy' ? Math.round((tp + step) * 1e10) / 1e10 : Math.round((tp - step) * 1e10) / 1e10;
    const nextRr = calcImbalanceRr(side, entry, stop, tp);
    if (nextRr == null) break;
    rr = nextRr;
    steps += 1;
  }
  if (rr < wantRr - 1e-12) return null;
  return tp;
}

/**
 * Пересчёт тейка от средней цены и нового стопа (с RR ≥ targetRr).
 */
export function recalcTrendlineContTp(
  side: 'buy' | 'sell',
  avgEntry: number,
  point: number = TRENDLINE_CONT_DEFAULT_POINT,
  roundStep: number = TRENDLINE_CONT_DEFAULT_ROUND_STEP,
  stop?: number,
  targetRr: number = TRENDLINE_CONT_MIN_RR,
): number | null {
  if (stop != null && Number.isFinite(stop)) {
    return calcTrendlineContTpForEntryStop(side, avgEntry, stop, targetRr, point, roundStep);
  }
  /** Без стопа — только ближайший круглый с мин. дистанцией (legacy). */
  const px = point > 0 ? point : TRENDLINE_CONT_DEFAULT_POINT;
  const step = roundStep > 0 ? roundStep : TRENDLINE_CONT_DEFAULT_ROUND_STEP;
  const minReward = IMBALANCE_MIN_TP_PTS * px;
  let tp = nearestImbalanceRoundTp(side, avgEntry, step);
  if (tp == null) return null;
  if (side === 'buy') {
    while (tp - avgEntry < minReward - 1e-12) {
      tp = Math.round((tp + step) * 1e10) / 1e10;
    }
  } else {
    while (avgEntry - tp < minReward - 1e-12) {
      tp = Math.round((tp - step) * 1e10) / 1e10;
    }
  }
  return tp;
}

/**
 * Walk-forward касания по дневным и недельным наклонкам (без FK-подтверждения).
 */
export function buildTrendlineContSignals(
  m15: readonly BacktestingTest3Candle[],
  m5: readonly BacktestingTest3Candle[],
  dayStartSec: number,
  dayEndSec: number,
  minRr: number = TRENDLINE_CONT_MIN_RR,
  lineFilter: TrendlineContLineFilter = 'both',
  skipHoursMsk: readonly number[] = [],
  point: number = TRENDLINE_CONT_DEFAULT_POINT,
  roundStep: number = TRENDLINE_CONT_DEFAULT_ROUND_STEP,
): TrendlineContSignal[] {
  if (!(dayEndSec > dayStartSec) || !m15.length || !m5.length) return [];

  const dayM5 = m5.filter((c) => c.time >= dayStartSec && c.time < dayEndSec);
  const signals: TrendlineContSignal[] = [];
  const used = new Set<string>();

  for (const bar of dayM5) {
    const barCloseSec = bar.time + TRENDLINE_CONT_FK_SEC;
    if (barCloseSec > dayEndSec) continue;
    const entryMs = bar.time * 1000;
    if (!isTrendlineContEntryHourAllowed(entryMs, skipHoursMsk)) continue;

    /** Линия «жива» на close бара — касание внутри бара уже валидно для входа. */
    const lines = activeTrendlineContLinesAt(m15, barCloseSec, lineFilter);
    if (!lines.length) continue;

    const touchCandles = m5.filter((c) => c.time <= bar.time);

    for (const line of lines) {
      const p1 = line.points[0];
      const p2 = line.points[1];
      if (!p1 || !p2) continue;
      const formedAt = p2.time + BACKTESTING_TEST3_SWING_K * TRENDLINE_CONT_SWING_SEC;
      if (!(bar.time > formedAt)) continue;

      const linePrice = trendlinePriceAt(p1, p2, bar.time, touchCandles);
      if (!(linePrice > 0) || !Number.isFinite(linePrice)) continue;
      const kind = line.id.endsWith('-high-tl') ? 'high' : line.id.endsWith('-low-tl') ? 'low' : null;
      if (!kind) continue;
      if (!isTrendlineContTouch(bar, linePrice, kind)) continue;

      const touches = findTrendlineContTouches(line, touchCandles, formedAt);
      const touch = touches.find((t) => t.time === bar.time);
      if (!touch) continue;

      const prior = touches.filter((t) => t.time < touch.time);
      const prevPrice = prior.length ? prior[prior.length - 1]!.price : p2.price;
      const side: 'buy' | 'sell' = kind === 'high' ? 'sell' : 'buy';
      const entry = linePrice;
      const levels = calcTrendlineContStopTp(side, entry, prevPrice, minRr, point, roundStep);
      if (!levels) continue;

      const id = `${line.id}:${bar.time}`;
      if (used.has(id)) continue;
      used.add(id);

      signals.push({
        id,
        side,
        entryMs,
        entry,
        stop: levels.stop,
        tp: levels.tp,
        rr: levels.rr,
        lineId: line.id,
        period: trendlineContPeriodFromLineId(line.id),
        touchPrice: touch.price,
      });
    }
  }

  return signals.sort((a, b) => a.entryMs - b.entryMs || a.lineId.localeCompare(b.lineId));
}

/** Результат обработки сигнала движком. */
export type TrendlineContApplyKind = 'open' | 'average' | 'skip';

/**
 * Следующий сигнал ≤ timeMs с учётом позиции / усреднения.
 */
export function takeTrendlineContSignal(
  state: TrendlineContState,
  timeMs: number,
  opts?: {
    /** Есть открытая позиция */
    hasPosition: boolean;
    /** Сторона позиции */
    positionSide?: 'long' | 'short';
  },
): { signal: TrendlineContSignal; kind: TrendlineContApplyKind } | null {
  if (!state.ready) return null;
  const hasPosition = Boolean(opts?.hasPosition);
  const positionSide = opts?.positionSide;

  while (state.nextSignalIdx < state.signals.length) {
    const signal = state.signals[state.nextSignalIdx]!;
    if (signal.entryMs > timeMs) return null;
    state.nextSignalIdx += 1;

    if (!hasPosition) {
      if (signal.entryMs < state.busyUntilMs) continue;
      return { signal, kind: 'open' };
    }

    const sameSide =
      (positionSide === 'long' && signal.side === 'buy') ||
      (positionSide === 'short' && signal.side === 'sell');
    if (
      sameSide &&
      state.openLineId === signal.lineId &&
      state.openAdds < TRENDLINE_CONT_MAX_ADDS
    ) {
      return { signal, kind: 'average' };
    }
    // чужая линия / против — пропускаем
  }
  return null;
}

/**
 * Средняя цена после усреднения.
 */
export function averageTrendlineContEntry(
  prevAvg: number,
  prevAdds: number,
  nextEntry: number,
): number {
  const adds = Math.max(1, prevAdds);
  return (prevAvg * adds + nextEntry) / (adds + 1);
}
