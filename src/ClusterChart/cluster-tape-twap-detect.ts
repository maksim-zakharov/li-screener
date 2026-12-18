/**
 * Детектор роботов 1 в 1 с cluster_tape.lua (поиск робота / live.py).
 * Время внутри — секунды с долями мс, как ts_of в Lua.
 * Арифметика интервалов, допусков и объёмов — decimal.js.
 */

import Decimal from 'decimal.js';
import type { MoexAlgoPattern } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-algo-detection';
import type { ClusterChartTrade, ClusterChartTradeSide } from './cluster-chart-types';

/** Склейка сделок одной заявки, мс (0 — только одна миллисекунда). */
export const CLUSTER_TAPE_AGG_MS = 0;
/** Цена в пачке идёт в одну сторону. */
export const CLUSTER_TAPE_AGG_PRICE = true;
/** С какого принта считать роботом. */
export const CLUSTER_TAPE_ROBOT_CONFIRM = 3;
/** Допуск старта: абсолют, сек. */
export const CLUSTER_TAPE_ROBOT_START_ABS = 0.005;
/** Допуск старта: доля шага. */
export const CLUSTER_TAPE_ROBOT_START_REL = 0.002;
/** Допуск следующих принтов: абсолют, сек. */
export const CLUSTER_TAPE_ROBOT_TOL_ABS = 0.015;
/** Допуск следующих принтов: доля шага. */
export const CLUSTER_TAPE_ROBOT_TOL_REL = 0.006;
/** Потолок допуска, сек. */
export const CLUSTER_TAPE_ROBOT_TOL_MAX = 0.25;
/** Мин. шаг робота, сек. */
export const CLUSTER_TAPE_ROBOT_MIN_PERIOD = 0.5;
/** Макс. шаг робота, сек. */
export const CLUSTER_TAPE_ROBOT_MAX_PERIOD = 900;
/** Искать роботов отдельно по покупкам и продажам. */
export const CLUSTER_TAPE_ROBOT_BY_SIDE = true;
/** Искать роботов одним лотом в обе стороны. */
export const CLUSTER_TAPE_ROBOT_ANY_SIDE = true;
/** Доля общих ударов, с которой by-side и any-side считаются одним роботом. */
export const CLUSTER_TAPE_DUPLICATE_OVERLAP = 0.8;

const D_START_ABS = new Decimal(String(CLUSTER_TAPE_ROBOT_START_ABS));
const D_START_REL = new Decimal(String(CLUSTER_TAPE_ROBOT_START_REL));
const D_TOL_ABS = new Decimal(String(CLUSTER_TAPE_ROBOT_TOL_ABS));
const D_TOL_REL = new Decimal(String(CLUSTER_TAPE_ROBOT_TOL_REL));
const D_TOL_MAX = new Decimal(String(CLUSTER_TAPE_ROBOT_TOL_MAX));
const D_MIN_PERIOD = new Decimal(String(CLUSTER_TAPE_ROBOT_MIN_PERIOD));
const D_MAX_PERIOD = new Decimal(String(CLUSTER_TAPE_ROBOT_MAX_PERIOD));
const D_AGG_WINDOW = new Decimal(CLUSTER_TAPE_AGG_MS).div(1000).plus('0.0005');
const D_PRICE_EPS = new Decimal('1e-9');
const D_EMA_OLD = new Decimal('0.8');
const D_EMA_NEW = new Decimal('0.2');
const D_LOST_CONFIRMED_MULT = new Decimal(5);
const D_LOST_CONFIRMED_ADD = new Decimal(1);
const D_LOST_DRAFT_MULT = new Decimal('1.5');
const D_LOST_DRAFT_ADD = new Decimal('0.2');
const D_MS = new Decimal(1000);

/** Сторона трекера: покупка, продажа или обе. */
type TapeSide = ClusterChartTradeSide | '*';

/** Сырая сделка для склейки. */
interface TapeTrade {
  /** Время, сек */
  ts: Decimal;
  /** Объём */
  qty: Decimal;
  /** Сторона */
  side: ClusterChartTradeSide;
  /** Цена */
  price: Decimal;
}

/** Склеенный принт ленты. */
interface TapePrint {
  /** Время первого филла, сек */
  ts: Decimal;
  /** Время последнего филла, сек */
  last: Decimal;
  /** Суммарный объём */
  qty: Decimal;
  /** Сторона */
  side: ClusterChartTradeSide;
  /** Объёмы филлов в пачке */
  fills: Decimal[];
  /** Крайняя цена пачки */
  ext: Decimal;
}

/** Состояние трекера одного лота. */
interface RobotState {
  /** Время последнего принта этого лота */
  last: Decimal;
  /** Время предпоследнего принта */
  prev: Decimal | null;
  /** Текущий шаг, сек */
  g: Decimal | null;
  /** Время последнего роботного удара */
  lr: Decimal | null;
  /** Счётчик интервалов / подтверждений */
  rp: number;
  /** Ранние времена до подтверждения */
  run: Decimal[];
  /** Лот робота */
  qty: Decimal;
  /** Сторона ключа */
  side: TapeSide;
  /** Сторона последнего принта этого лота */
  lastSide: ClusterChartTradeSide;
  /** Сторона предпоследнего принта */
  prevSide: ClusterChartTradeSide | null;
  /** Удары текущей серии (после подтверждения) */
  hits: TapeHit[];
}

/** Удар робота. */
interface TapeHit {
  /** Время, сек */
  ts: Decimal;
  /** Фактическая сторона принта */
  side: ClusterChartTradeSide;
}

/** Трекер по бумаге. */
interface TapeTracker {
  /** Состояния по ключу лот|сторона */
  st: Record<string, RobotState>;
  /** Активные роботы */
  act: Record<string, RobotState>;
}

/** Закрытая серия робота. */
interface TapeSeries {
  /** Лот */
  qty: Decimal;
  /** Ключ стороны трекера */
  mode: TapeSide;
  /** Шаг, сек */
  g: Decimal;
  /** Удары */
  hits: TapeHit[];
}

/** Подтверждённый робот для таблицы TWAP: одна строка = одна серия. */
export interface ClusterTapeTwapTapeRow {
  /** Время старта серии, мс */
  timeMs: number;
  /** Время последнего удара, мс */
  lastTimeMs: number;
  /** Лот робота */
  qty: number;
  /** Сторона робота */
  side: ClusterChartTradeSide;
  /** Шаг серии, сек */
  stepSec: number;
  /** Число ударов серии */
  hits: number;
  /** Id серии */
  seriesId: string;
}

/** Результат feed. */
interface FeedResult {
  /** Показанный интервал */
  gap: Decimal | null;
  /** Это удар робота */
  robot: boolean;
  /** Номер принта робота */
  rp: number;
  /** Ранние времена серии */
  early: Decimal[];
  /** Состояние, если робот */
  state: RobotState | null;
}

/**
 * Число → Decimal без двоичного шума Number.
 */
function dec(value: Decimal.Value): Decimal {
  return value instanceof Decimal ? value : new Decimal(String(value));
}

/**
 * Ключ лота как tostring в Lua (целые без хвоста).
 */
function qtyKey(qty: Decimal): string {
  return qty.isInteger() ? qty.toFixed(0) : qty.toString();
}

/**
 * Ключ трекера лот|сторона.
 */
function trackerKey(qty: Decimal, side: TapeSide): string {
  return `${qtyKey(qty)}|${side}`;
}

/**
 * Допуск следующих принтов робота.
 */
function robotTol(g: Decimal): Decimal {
  return Decimal.min(D_TOL_MAX, Decimal.max(D_TOL_ABS, g.mul(D_TOL_REL)));
}

/**
 * Допуск старта робота.
 */
function robotStartTol(g: Decimal): Decimal {
  if (CLUSTER_TAPE_ROBOT_CONFIRM >= 4) return robotTol(g);
  return Decimal.min(D_TOL_MAX, Decimal.max(D_START_ABS, g.mul(D_START_REL)));
}

/**
 * Округление Lua: math.floor(x + 0.5) для неотрицательных k.
 */
function luaRound(value: Decimal): number {
  return value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * Секунды → миллисекунды, округление к ближайшей мс.
 */
function secToMs(ts: Decimal): number {
  return ts.mul(D_MS).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * Создаёт пустой трекер.
 */
function newTracker(): TapeTracker {
  return { st: {}, act: {} };
}

/**
 * Закрывает серию состояния, если в ней есть удары.
 */
function closeSeries(state: RobotState, series: TapeSeries[]): void {
  if (state.hits.length >= CLUSTER_TAPE_ROBOT_CONFIRM && state.g != null && state.g.gt(0)) {
    series.push({
      qty: state.qty,
      mode: state.side,
      g: state.g,
      hits: state.hits.slice(),
    });
  }
  state.hits = [];
}

/**
 * Подаёт принт в трекер лота — порт feed() из cluster_tape.lua.
 */
function feed(
  tracker: TapeTracker,
  ts: Decimal,
  qty: Decimal,
  side: ClusterChartTradeSide,
  bySide: boolean,
  series: TapeSeries[],
): FeedResult {
  const key = trackerKey(qty, bySide ? side : '*');
  const existing = tracker.st[key];
  if (!existing) {
    tracker.st[key] = {
      last: ts,
      prev: null,
      g: null,
      lr: null,
      rp: 0,
      run: [],
      qty,
      side: bySide ? side : '*',
      lastSide: side,
      prevSide: null,
      hits: [],
    };
    return { gap: null, robot: false, rp: 0, early: [], state: null };
  }

  const raw = ts.minus(existing.last);
  const prev = existing.last;
  const prev2 = existing.prev;
  const prevSide = existing.lastSide;
  const prev2Side = existing.prevSide;
  existing.prev = existing.last;
  existing.last = ts;
  existing.prevSide = existing.lastSide;
  existing.lastSide = side;
  const need = CLUSTER_TAPE_ROBOT_CONFIRM - 1;
  const g = existing.g;
  const lr = existing.lr;

  if (g != null && lr != null) {
    const k = luaRound(ts.minus(lr).div(g));
    const kmax = existing.rp >= need ? 4 : 1;
    const slotErr = ts.minus(lr).minus(g.mul(k)).abs();
    if (k >= 1 && k <= kmax && slotErr.lte(robotTol(g).mul(k))) {
      const per = ts.minus(lr);
      existing.rp += 1;
      if (k === 1) existing.g = g.mul(D_EMA_OLD).plus(ts.minus(lr).mul(D_EMA_NEW));
      existing.lr = ts;
      const run: Decimal[] = [];
      if (existing.rp === need) {
        run.push(...existing.run);
        existing.run = [];
      } else if (existing.rp < need) {
        existing.run.push(ts);
      }
      if (existing.rp >= need) {
        tracker.act[key] = existing;
        existing.hits.push({ ts, side });
      }
      return {
        gap: per,
        robot: existing.rp >= need,
        rp: existing.rp - need + 1,
        early: run,
        state: existing,
      };
    }
    const lost = existing.rp >= need ? g.mul(D_LOST_CONFIRMED_MULT).plus(D_LOST_CONFIRMED_ADD) : g.mul(D_LOST_DRAFT_MULT).plus(D_LOST_DRAFT_ADD);
    if (ts.minus(lr).gt(lost)) {
      closeSeries(existing, series);
      existing.g = null;
      existing.lr = null;
      existing.rp = 0;
      existing.run = [];
      delete tracker.act[key];
    } else {
      return { gap: raw, robot: false, rp: 0, early: [], state: null };
    }
  }

  if (prev2 != null) {
    const g1 = ts.minus(prev);
    const g2 = prev.minus(prev2);
    if (g1.gte(D_MIN_PERIOD) && g1.lte(D_MAX_PERIOD) && g1.minus(g2).abs().lte(robotStartTol(g1))) {
      existing.g = ts.minus(prev2).div(2);
      existing.lr = ts;
      existing.rp = 2;
      if (need <= 2) {
        existing.run = [];
        tracker.act[key] = existing;
        existing.hits = [
          { ts: prev2, side: prev2Side ?? side },
          { ts: prev, side: prevSide },
          { ts, side },
        ];
        return { gap: raw, robot: true, rp: 1, early: [prev2, prev], state: existing };
      }
      existing.run = [prev2, prev, ts];
    }
  }

  return { gap: raw, robot: false, rp: 0, early: [], state: null };
}

/**
 * Порт try_merged(): робот внутри склеенного принта.
 */
function tryMerged(tracker: TapeTracker, print: TapePrint, series: TapeSeries[]): FeedResult | null {
  const fills = print.fills;
  const sums: Decimal[] = [];
  let acc = new Decimal(0);
  for (let i = 0; i < fills.length - 1; i += 1) {
    acc = acc.plus(fills[i]!);
    sums.push(acc);
  }
  acc = new Decimal(0);
  for (let i = fills.length - 1; i >= 1; i -= 1) {
    acc = acc.plus(fills[i]!);
    sums.push(acc);
  }
  const need = CLUSTER_TAPE_ROBOT_CONFIRM - 1;
  const modes: boolean[] = [true, false];
  for (const lot of sums) {
    for (const mode of modes) {
      if ((mode && CLUSTER_TAPE_ROBOT_BY_SIDE) || (!mode && CLUSTER_TAPE_ROBOT_ANY_SIDE)) {
        const st = tracker.st[trackerKey(lot, mode ? print.side : '*')];
        if (st && st.g != null && st.lr != null && st.rp >= need) {
          const k = luaRound(print.ts.minus(st.lr).div(st.g));
          const slotErr = print.ts.minus(st.lr).minus(st.g.mul(k)).abs();
          if (k >= 1 && k <= 4 && slotErr.lte(robotTol(st.g).mul(k))) {
            const fed = feed(tracker, print.ts, lot, print.side, mode, series);
            if (fed.robot) return fed;
          }
        }
      }
    }
  }
  for (const st of Object.values(tracker.act)) {
    if (st.g != null && st.lr != null && st.qty.lt(print.qty) && (st.side === '*' || st.side === print.side)) {
      const k = luaRound(print.ts.minus(st.lr).div(st.g));
      const slotErr = print.ts.minus(st.lr).minus(st.g.mul(k)).abs();
      if (k >= 1 && k <= 4 && slotErr.lte(robotTol(st.g).mul(k))) {
        const fed = feed(tracker, print.ts, st.qty, print.side, st.side !== '*', series);
        if (fed.robot) return fed;
      }
    }
  }
  return null;
}

/**
 * Порт emit(): by-side, any-side, затем try_merged.
 */
function emitPrint(tracker: TapeTracker, print: TapePrint, series: TapeSeries[]): void {
  let robot = false;
  if (CLUSTER_TAPE_ROBOT_BY_SIDE) {
    const fed = feed(tracker, print.ts, print.qty, print.side, true, series);
    robot = fed.robot;
  }
  if (CLUSTER_TAPE_ROBOT_ANY_SIDE) {
    const fed = feed(tracker, print.ts, print.qty, print.side, false, series);
    if (fed.robot && !robot) robot = true;
  }
  if (!robot && print.fills.length >= 2) {
    tryMerged(tracker, print, series);
  }
}

/**
 * Можно ли доклеить сделку к открытому принту — как on_trade в Lua.
 */
function canAggregate(pending: TapePrint, trade: TapeTrade): boolean {
  if (CLUSTER_TAPE_AGG_MS < 0) return false;
  if (pending.side !== trade.side) return false;
  if (trade.ts.lt(pending.last)) return false;
  if (trade.ts.minus(pending.last).gt(D_AGG_WINDOW)) return false;
  if (!CLUSTER_TAPE_AGG_PRICE) return true;
  if (trade.side === 'buy') return trade.price.gte(pending.ext.minus(D_PRICE_EPS));
  return trade.price.lte(pending.ext.plus(D_PRICE_EPS));
}

/**
 * Сторона серии для Gantt: последняя фактическая сторона удара.
 */
function seriesDisplaySide(hits: readonly TapeHit[]): ClusterChartTradeSide {
  const last = hits[hits.length - 1];
  return last?.side === 'sell' ? 'sell' : 'buy';
}

/**
 * Серия смешанная: в ударах есть и покупки, и продажи.
 */
function isMixedSideSeries(item: TapeSeries): boolean {
  const firstSide = item.hits[0]?.side;
  if (!firstSide) return false;
  return item.hits.some((hit) => hit.side !== firstSide);
}

/**
 * Доля общих ударов относительно более короткой серии.
 */
function seriesHitOverlapRatio(left: TapeSeries, right: TapeSeries): number {
  const keys = new Set(right.hits.map((hit) => `${secToMs(hit.ts)}|${hit.side}`));
  let matched = 0;
  for (const hit of left.hits) {
    if (keys.has(`${secToMs(hit.ts)}|${hit.side}`)) matched += 1;
  }
  const denom = Math.min(left.hits.length, right.hits.length);
  return denom > 0 ? matched / denom : 0;
}

/**
 * Прячет дубль by-side / any-side: один и тот же лот с почти теми же ударами.
 * Односторонний `*` уступает by-side; смешанный `*` оставляет себя и прячет обломки сторон.
 */
function isDuplicateTapeSeries(item: TapeSeries, all: readonly TapeSeries[]): boolean {
  if (item.hits.length < CLUSTER_TAPE_ROBOT_CONFIRM) return false;
  if (item.mode === '*') {
    if (isMixedSideSeries(item)) return false;
    return all.some(
      (other) =>
        other !== item &&
        other.mode !== '*' &&
        other.qty.eq(item.qty) &&
        other.hits.length >= CLUSTER_TAPE_ROBOT_CONFIRM &&
        seriesHitOverlapRatio(item, other) >= CLUSTER_TAPE_DUPLICATE_OVERLAP,
    );
  }
  return all.some(
    (other) =>
      other !== item &&
      other.mode === '*' &&
      isMixedSideSeries(other) &&
      other.qty.eq(item.qty) &&
      other.hits.length >= CLUSTER_TAPE_ROBOT_CONFIRM &&
      seriesHitOverlapRatio(item, other) >= CLUSTER_TAPE_DUPLICATE_OVERLAP,
  );
}

/**
 * Из двух серий одного старта оставляет более полную.
 */
function pickPreferredTapeSeries(left: TapeSeries, right: TapeSeries): TapeSeries {
  if (left.hits.length !== right.hits.length) {
    return left.hits.length > right.hits.length ? left : right;
  }
  if (left.mode !== '*' && right.mode === '*') return left;
  if (right.mode !== '*' && left.mode === '*') return right;
  return left;
}

/**
 * Серии для таблицы/Gantt: без by-side/any-side дублей и без двух строк одного старта.
 */
function dedupeTapeSeriesForDisplay(
  series: readonly TapeSeries[],
  minVolume: number,
): TapeSeries[] {
  const minVol = Number.isFinite(minVolume) && minVolume > 0 ? dec(minVolume) : null;
  const kept: TapeSeries[] = [];
  for (const item of series) {
    if (item.hits.length < CLUSTER_TAPE_ROBOT_CONFIRM) continue;
    if (minVol != null && item.qty.lt(minVol)) continue;
    if (isDuplicateTapeSeries(item, series)) continue;
    kept.push(item);
  }
  const byStart = new Map<string, TapeSeries>();
  for (const item of kept) {
    const first = item.hits[0];
    if (!first) continue;
    const key = `${qtyKey(item.qty)}|${secToMs(first.ts)}|${seriesDisplaySide(item.hits)}`;
    const prev = byStart.get(key);
    byStart.set(key, prev ? pickPreferredTapeSeries(prev, item) : item);
  }
  return [...byStart.values()];
}

/**
 * Серия → паттерн Gantt кластерного графика.
 */
function seriesToPattern(item: TapeSeries, nowMs: number): MoexAlgoPattern | null {
  if (item.hits.length < CLUSTER_TAPE_ROBOT_CONFIRM) return null;
  const first = item.hits[0]!;
  const last = item.hits[item.hits.length - 1]!;
  const startTime = secToMs(first.ts);
  const lastTime = secToMs(last.ts);
  const intervalMs = Math.max(1, item.g.mul(D_MS).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber());
  const lostMs = lastTime + item.g.mul(D_LOST_CONFIRMED_MULT).plus(D_LOST_CONFIRMED_ADD).mul(D_MS).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  return {
    volume: item.qty.toNumber(),
    side: seriesDisplaySide(item.hits),
    intervalMs,
    count: item.hits.length,
    startTime,
    lastTime,
    active: dec(nowMs).lte(lostMs),
  };
}

/**
 * Сделка кластера → внутренний принт детектора.
 */
function toTapeTrade(trade: ClusterChartTrade): TapeTrade | null {
  if (!(trade.timeMs > 0) || !(trade.qty > 0) || (trade.side !== 'buy' && trade.side !== 'sell')) {
    return null;
  }
  return {
    ts: dec(trade.timeMs).div(D_MS),
    qty: dec(trade.qty),
    side: trade.side,
    price: dec(trade.price),
  };
}

/**
 * Копия открытого принта.
 */
function clonePrint(print: TapePrint): TapePrint {
  return {
    ts: print.ts,
    last: print.last,
    qty: print.qty,
    side: print.side,
    fills: print.fills.slice(),
    ext: print.ext,
  };
}

/**
 * Копия состояния лота.
 */
function cloneState(state: RobotState): RobotState {
  return {
    last: state.last,
    prev: state.prev,
    g: state.g,
    lr: state.lr,
    rp: state.rp,
    run: state.run.slice(),
    qty: state.qty,
    side: state.side,
    lastSide: state.lastSide,
    prevSide: state.prevSide,
    hits: state.hits.slice(),
  };
}

/**
 * Копия трекера: Decimal неизменяемы, объекты состояний клонируем.
 */
function cloneTracker(tracker: TapeTracker): TapeTracker {
  const st: Record<string, RobotState> = {};
  const act: Record<string, RobotState> = {};
  for (const [key, state] of Object.entries(tracker.st)) {
    const cloned = cloneState(state);
    st[key] = cloned;
    if (tracker.act[key]) act[key] = cloned;
  }
  return { st, act };
}

/**
 * Серии → паттерны Gantt.
 */
function seriesListToPatterns(
  series: readonly TapeSeries[],
  nowMs: number,
  minVolume: number,
): MoexAlgoPattern[] {
  const patterns: MoexAlgoPattern[] = [];
  for (const item of dedupeTapeSeriesForDisplay(series, minVolume)) {
    const pattern = seriesToPattern(item, nowMs);
    if (pattern) patterns.push(pattern);
  }
  patterns.sort((a, b) => a.startTime - b.startTime || a.volume - b.volume);
  return patterns;
}

/**
 * Серии → строки таблицы: одна строка на подтверждённого робота.
 */
function seriesListToTapeRows(
  series: readonly TapeSeries[],
  minVolume: number,
): ClusterTapeTwapTapeRow[] {
  const rows: ClusterTapeTwapTapeRow[] = [];
  for (const item of dedupeTapeSeriesForDisplay(series, minVolume)) {
    const first = item.hits[0];
    const last = item.hits[item.hits.length - 1];
    if (!first || !last) continue;
    rows.push({
      timeMs: secToMs(first.ts),
      lastTimeMs: secToMs(last.ts),
      qty: item.qty.toNumber(),
      side: seriesDisplaySide(item.hits),
      stepSec: item.g.toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toNumber(),
      hits: item.hits.length,
      seriesId: `${qtyKey(item.qty)}|${item.mode}|${secToMs(first.ts)}`,
    });
  }
  rows.sort(
    (a, b) => a.lastTimeMs - b.lastTimeMs || a.qty - b.qty || a.seriesId.localeCompare(b.seriesId),
  );
  return rows;
}

/**
 * Одна и та же сделка для проверки append-only буфера.
 */
function sameClusterTrade(a: ClusterChartTrade, b: ClusterChartTrade): boolean {
  if (a.id != null && a.id !== '' && b.id != null && b.id !== '') return a.id === b.id;
  return a.timeMs === b.timeMs && a.price === b.price && a.qty === b.qty && a.side === b.side;
}

/**
 * Новый буфер — продолжение старого в хвост (live WS), без вставок в середину.
 */
function isAppendOnlyTrades(
  prev: readonly ClusterChartTrade[],
  next: readonly ClusterChartTrade[],
): boolean {
  if (!prev.length || next.length < prev.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    if (!sameClusterTrade(prev[i]!, next[i]!)) return false;
  }
  return true;
}

/**
 * Новые сделки в хвосте не уходят назад по времени.
 */
function isNonDecreasingTail(
  prev: readonly ClusterChartTrade[],
  next: readonly ClusterChartTrade[],
): boolean {
  let lastMs = prev[prev.length - 1]?.timeMs ?? 0;
  for (let i = prev.length; i < next.length; i += 1) {
    const timeMs = next[i]!.timeMs;
    if (timeMs < lastMs) return false;
    lastMs = timeMs;
  }
  return true;
}

/**
 * Инкрементальный детектор: история один раз, live только новые сделки.
 * Pending не сбрасываем между кадрами — иначе рвётся склейка той же миллисекунды.
 */
export class ClusterTapeTwapDetector {
  private tracker: TapeTracker = newTracker();
  private series: TapeSeries[] = [];
  private pending: TapePrint | null = null;
  private synced: readonly ClusterChartTrade[] = [];

  /**
   * Сбрасывает состояние перед полной пересборкой.
   */
  reset(): void {
    this.tracker = newTracker();
    this.series = [];
    this.pending = null;
    this.synced = [];
  }

  /**
   * Синхронизирует буфер сделок: append в live, иначе полный replay.
   */
  sync(trades: readonly ClusterChartTrade[]): void {
    if (trades === this.synced) return;
    if (isAppendOnlyTrades(this.synced, trades) && isNonDecreasingTail(this.synced, trades)) {
      for (let i = this.synced.length; i < trades.length; i += 1) {
        this.pushTrade(trades[i]!);
      }
      this.synced = trades;
      return;
    }
    this.reset();
    const sorted = trades.slice().sort((a, b) => a.timeMs - b.timeMs);
    for (const trade of sorted) {
      this.pushTrade(trade);
    }
    this.synced = trades;
  }

  /**
   * Снимок паттернов. Pending учитывается на копии, живое состояние не флашим.
   */
  snapshot(nowMs: number, minVolume = 0): MoexAlgoPattern[] {
    return seriesListToPatterns(this.closedSeriesSnapshot(), nowMs, minVolume);
  }

  /**
   * Строки таблицы TWAP: по одному роботу на серию, старт в timeMs, сортировка по последнему удару.
   */
  snapshotTapeRows(minVolume = 0): ClusterTapeTwapTapeRow[] {
    return seriesListToTapeRows(this.closedSeriesSnapshot(), minVolume);
  }

  /**
   * Закрытые серии на копии состояния, без сброса живого pending.
   */
  private closedSeriesSnapshot(): TapeSeries[] {
    const tracker = cloneTracker(this.tracker);
    const series = this.series.map((item) => ({
      qty: item.qty,
      mode: item.mode,
      g: item.g,
      hits: item.hits.slice(),
    }));
    if (this.pending) {
      emitPrint(tracker, clonePrint(this.pending), series);
    }
    for (const state of Object.values(tracker.st)) {
      closeSeries(state, series);
    }
    return series;
  }

  /**
   * Кладёт одну сделку в склейку / трекер.
   */
  private pushTrade(trade: ClusterChartTrade): void {
    const tape = toTapeTrade(trade);
    if (!tape) return;
    if (this.pending && canAggregate(this.pending, tape)) {
      this.pending.qty = this.pending.qty.plus(tape.qty);
      this.pending.last = tape.ts;
      this.pending.fills.push(tape.qty);
      this.pending.ext =
        tape.side === 'buy' ? Decimal.max(this.pending.ext, tape.price) : Decimal.min(this.pending.ext, tape.price);
      return;
    }
    this.flushPending();
    this.pending = {
      ts: tape.ts,
      last: tape.ts,
      qty: tape.qty,
      side: tape.side,
      fills: [tape.qty],
      ext: tape.price,
    };
  }

  /**
   * Закрывает открытый принт.
   */
  private flushPending(): void {
    if (!this.pending) return;
    emitPrint(this.tracker, this.pending, this.series);
    this.pending = null;
  }
}

/**
 * Детекция роботов по сделкам дня — тот же путь, что лента cluster_tape.lua.
 */
export function detectClusterTapeTwapPatterns(
  trades: readonly ClusterChartTrade[],
  nowMs: number,
  minVolume = 0,
): MoexAlgoPattern[] {
  const detector = new ClusterTapeTwapDetector();
  detector.sync(trades);
  return detector.snapshot(nowMs, minVolume);
}
