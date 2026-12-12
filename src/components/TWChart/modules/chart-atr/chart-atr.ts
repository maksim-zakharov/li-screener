// @ts-nocheck
import type { ResolutionString } from '../../../../assets/charting_library';
import {
  computeAtr,
  computeAtrpAndAdr,
  computeTodayMove,
  resolveTodayOpen,
  type BacktestingTest3Candle,
} from '../../../../pages/BacktestingTest3Page/backtesting-test3-atrp';

/** Таймфрейм ATR в настройках графика. */
export type ChartAtrResolution = 'D' | '240' | '60' | '15' | '5';

/** Опции селекта ТФ ATR. */
export const CHART_ATR_RESOLUTION_OPTIONS: ReadonlyArray<{
  /** Значение для DataService */
  value: ChartAtrResolution;
  /** Подпись в UI */
  label: string;
}> = [
  { value: 'D', label: 'День' },
  { value: '240', label: '4 часа' },
  { value: '60', label: '1 час' },
  { value: '15', label: '15 мин' },
  { value: '5', label: '5 мин' },
];

/** Период ATR по умолчанию (баров). */
export const DEFAULT_CHART_ATR_PERIOD = 14;

/** ТФ ATR по умолчанию. */
export const DEFAULT_CHART_ATR_RESOLUTION: ChartAtrResolution = 'D';

/** Мин/макс периода ATR. */
export const CHART_ATR_PERIOD_MIN = 2;
export const CHART_ATR_PERIOD_MAX = 200;

/**
 * Проверяет, что строка — допустимый ТФ ATR.
 */
export function isChartAtrResolution(value: unknown): value is ChartAtrResolution {
  return value === 'D' || value === '240' || value === '60' || value === '15' || value === '5';
}

/**
 * Нормализует период ATR в допустимый диапазон.
 */
export function normalizeChartAtrPeriod(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_CHART_ATR_PERIOD;
  return Math.min(CHART_ATR_PERIOD_MAX, Math.max(CHART_ATR_PERIOD_MIN, Math.round(n)));
}

/**
 * Длина бара ТФ в секундах (для окна загрузки).
 */
export function chartAtrResolutionToSec(resolution: ChartAtrResolution): number {
  if (resolution === 'D') return 86400;
  return Number.parseInt(resolution, 10) * 60;
}

/**
 * fromSec для загрузки ATR-свечей: period+запас баров.
 */
export function resolveChartAtrFromSec(
  nowSec: number,
  resolution: ChartAtrResolution,
  period: number,
): number {
  const barSec = chartAtrResolutionToSec(resolution);
  /** Запас под выходные/праздники при дневках. */
  const bars =
    resolution === 'D'
      ? Math.max(period * 2 + 5, period + 10)
      : Math.max(period + 8, period + 2);
  return nowSec - bars * barSec;
}

/**
 * Последняя дневная свеча = текущая торговая сессия (open/close).
 * Надёжнее календарного «сегодня» по МСК: у MOEX time бара часто не совпадает с startOf(day).
 */
export function resolveLastDailySession(
  dailyCandles: readonly BacktestingTest3Candle[],
): { open: number; close: number; time: number } | null {
  if (!dailyCandles.length) {
    return null;
  }
  const sorted = [...dailyCandles].sort((a, b) => a.time - b.time);
  const last = sorted[sorted.length - 1];
  if (!(last.open > 0) || !(last.close > 0)) {
    return null;
  }
  return { open: last.open, close: last.close, time: last.time };
}

/** Снимок ATR для бейджа на графике. */
export interface ChartAtrBadgeSnapshot {
  /** ATR в цене */
  atr: number;
  /** ATR % от lastClose */
  atrpPercent: number;
  /** Подпись ТФ (D / 60 …) */
  resolutionLabel: string;
  /** Период баров */
  period: number;
  /** Ход от open сегодня в пунктах (со знаком) */
  todayMovePoints: number | null;
  /** Ход от open сегодня, % цены (со знаком) */
  todayMovePercent: number | null;
  /** Доля ATR, пройденная за сегодня (abs(move)/ATR × 100), % */
  todayOfAtrPercent: number | null;
}

/**
 * Собирает снимок ATR + ход за сегодня.
 * `atrCandles` — на выбранном ТФ; `dailyCandles` — для open сегодня (можно = atrCandles при D).
 * `currentPrice` — live close с графика; иначе close последней дневки / ATR-бара.
 */
export function buildChartAtrBadgeSnapshot(
  atrCandles: readonly BacktestingTest3Candle[],
  dailyCandles: readonly BacktestingTest3Candle[],
  resolution: ChartAtrResolution,
  period: number,
  nowSec: number = Math.floor(Date.now() / 1000),
  currentPrice?: number | null,
): ChartAtrBadgeSnapshot | null {
  const atr = computeAtr([...atrCandles], period);
  if (atr == null || !(atr > 0)) {
    return null;
  }

  const atrp = computeAtrpAndAdr([...atrCandles], period);
  const session = resolveLastDailySession(dailyCandles);
  const todayOpen = session?.open ?? resolveTodayOpen([...dailyCandles], nowSec);
  const price =
    currentPrice != null && Number.isFinite(currentPrice) && currentPrice > 0
      ? currentPrice
      : (session?.close ??
        atrp?.lastClose ??
        (atrCandles.length > 0 ? atrCandles[atrCandles.length - 1].close : null));
  if (price == null || !(price > 0)) {
    return null;
  }

  const atrpPercent = atrp?.atrpPercent ?? (atr / price) * 100;
  const todayMove = computeTodayMove(todayOpen, price, atrpPercent);
  const todayMovePoints =
    todayOpen != null && Number.isFinite(todayOpen) ? price - todayOpen : null;
  const todayOfAtrPercent =
    todayMovePoints != null ? (Math.abs(todayMovePoints) / atr) * 100 : null;

  const resolutionLabel =
    CHART_ATR_RESOLUTION_OPTIONS.find((opt) => opt.value === resolution)?.label ?? resolution;

  return {
    atr,
    atrpPercent,
    resolutionLabel,
    period,
    todayMovePoints,
    todayMovePercent: todayMove?.movePercent ?? null,
    todayOfAtrPercent,
  };
}

/**
 * Формат цены ATR / хода в единицах цены.
 */
export function formatChartAtrPrice(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1000) return value.toFixed(1);
  if (abs >= 100) return value.toFixed(2);
  if (abs >= 1) return value.toFixed(2);
  return value.toFixed(4);
}

/**
 * Δ цены → шаги minstep (пункты инструмента).
 */
export function priceDeltaToInstrumentPoints(delta: number, priceStep: number): number | null {
  const step = Number(priceStep);
  if (!(step > 0) || !Number.isFinite(delta)) {
    return null;
  }
  return delta / step;
}

/**
 * Формат пунктов (целые при ≥10, иначе до 1–2 знаков).
 */
export function formatChartAtrPoints(points: number): string {
  if (!Number.isFinite(points)) return '—';
  const abs = Math.abs(points);
  if (abs >= 10) return String(Math.round(points));
  if (abs >= 1) return (Math.round(points * 10) / 10).toFixed(1);
  return (Math.round(points * 100) / 100).toFixed(2);
}

/**
 * Формат процента для бейджа.
 */
export function formatChartAtrPercent(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}%`;
}

/** ResolutionString для DataService. */
export function chartAtrResolutionToTv(resolution: ChartAtrResolution): ResolutionString {
  return resolution as ResolutionString;
}
