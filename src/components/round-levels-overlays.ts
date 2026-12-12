// @ts-nocheck
import type { TWChartPositionOverlay } from './TWChart/types';
import {
  isRoundLevelsSettingActive,
  type RoundLevelsSetting,
} from './round-levels-settings';

/** Параметры построения круглых уровней. */
export interface BuildRoundLevelOverlaysParams {
  /** Настройки тикера. */
  setting: RoundLevelsSetting;
  /**
   * Якорная цена (текущая close).
   * От неё берётся ближайший круглый уровень, затем ровно ±count шагов.
   */
  anchorPrice: number;
  /** Тикер ячейки multi-chart (опционально). */
  chartTicker?: string;
}

/**
 * Число знаков после запятой по шагу (0.25 → 2, 10 → 0).
 */
export function resolveStepFractionDigits(step: number): number {
  if (!Number.isFinite(step) || step <= 0) {
    return 2;
  }
  const normalized = step.toFixed(10).replace(/\.?0+$/, '');
  const dot = normalized.indexOf('.');
  return dot < 0 ? 0 : normalized.length - dot - 1;
}

/**
 * Ближайший круглый уровень к цене с учётом float.
 */
export function snapPriceToRoundLevel(price: number, step: number): number {
  if (!Number.isFinite(price) || !Number.isFinite(step) || step <= 0) {
    return price;
  }
  const digits = resolveStepFractionDigits(step);
  const snapped = Math.round(price / step) * step;
  return Number(snapped.toFixed(Math.min(12, digits + 2)));
}

/**
 * Подпись уровня на бейдже шкалы цены.
 */
export function formatRoundLevelLabel(price: number, step: number): string {
  if (!Number.isFinite(price)) {
    return '';
  }
  const digits = resolveStepFractionDigits(step);
  return price.toFixed(digits);
}

/**
 * Пропуск refresh: nearest(round) не сменился — пересобирать линии не нужно.
 */
export function shouldSkipRoundLevelsRefresh(
  prevAnchor: number | undefined,
  nextAnchor: number,
  step: number,
): boolean {
  if (prevAnchor == null || !Number.isFinite(prevAnchor)) {
    return false;
  }
  if (!Number.isFinite(nextAnchor) || !Number.isFinite(step) || step <= 0) {
    return false;
  }
  return snapPriceToRoundLevel(prevAnchor, step) === snapPriceToRoundLevel(nextAnchor, step);
}

/**
 * Строит оверлеи: nearest(anchor) и ровно `count` уровней вверх и вниз.
 * Всегда 2*count+1 линий, без обрезки по видимому диапазону (иначе ломается симметрия).
 */
export function buildRoundLevelOverlays(params: BuildRoundLevelOverlaysParams): TWChartPositionOverlay[] {
  const { setting, anchorPrice, chartTicker } = params;
  if (!isRoundLevelsSettingActive(setting) || !Number.isFinite(anchorPrice)) {
    return [];
  }

  const { step, count, color, lineStyle, lineWidth } = setting;
  const nearest = snapPriceToRoundLevel(anchorPrice, step);
  const priceDigits = Math.min(12, resolveStepFractionDigits(step) + 2);

  const overlays: TWChartPositionOverlay[] = [];
  for (let i = -count; i <= count; i += 1) {
    const price = Number((nearest + i * step).toFixed(priceDigits));
    if (!Number.isFinite(price)) {
      continue;
    }
    const label = formatRoundLevelLabel(price, step);
    overlays.push({
      id: `round:${chartTicker ?? ''}:${label}`,
      price,
      /** Без бейджа на шкале — только линия уровня. */
      text: '',
      lineColor: color,
      lineStyle,
      lineWidth,
      lineLength: 100,
      extendLeft: true,
      chartTicker,
    });
  }
  return overlays;
}
