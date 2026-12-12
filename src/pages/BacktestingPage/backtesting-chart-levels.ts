// @ts-nocheck
import { getBacktestingSpreadTargetRatio } from './backtesting-config';

/** Порог: значения выше — это close с parity, а не ratio */
const SPREAD_RATIO_RAW_THRESHOLD = 2;

/** Множитель отображения кривой спреда на графике (×10 → fair ≈ 1000) */
export const SPREAD_CHART_DISPLAY_MULTIPLIER = 10;

/** Parity на шкале графика */
export function getSpreadChartParity(spreadParity: number): number {
  return spreadParity * SPREAD_CHART_DISPLAY_MULTIPLIER;
}

/** Приводит close/parity к ratio (~1), если в данных оказался «сырой» close */
export function ensureSpreadRatio(value: number, spreadParity: number): number {
  if (!Number.isFinite(value) || spreadParity <= 0) {
    return value;
  }
  if (Math.abs(value) > SPREAD_RATIO_RAW_THRESHOLD) {
    return value / spreadParity;
  }
  return value;
}

/** Значение спреда на графике: ratio × spreadParity × 10 */
export function spreadToChartValue(ratio: number, spreadParity: number): number {
  return ensureSpreadRatio(ratio, spreadParity) * getSpreadChartParity(spreadParity);
}

/** Y кривой на оси графика с учётом pair-specific делителя (только UI) */
export function spreadToChartAxisValue(
  ratio: number,
  spreadParity: number,
  chartDisplayDivisor = 1,
): number {
  return spreadToChartValue(ratio, spreadParity) / chartDisplayDivisor;
}

/** Переводит уровень раздвижки (100, 99.8…) в Y кривой графика (×10) */
export function spreadDisplayLevelToChartValue(displayLevel: number): number {
  return displayLevel * SPREAD_CHART_DISPLAY_MULTIPLIER;
}

/** Уровень раздвижки → Y оси графика с учётом pair-specific делителя */
export function spreadDisplayLevelToChartAxisValue(
  displayLevel: number,
  chartDisplayDivisor = 1,
): number {
  return spreadDisplayLevelToChartValue(displayLevel) / chartDisplayDivisor;
}

/** Уровень покупки в ratio (движок) */
export function getLongEntryRatioLevel(
  layerIndex: number,
  priceStep: number,
  spreadTarget: number,
  ratioBaseline: number,
): number {
  const targetRatio = getBacktestingSpreadTargetRatio(spreadTarget, ratioBaseline);
  if (ratioBaseline <= 0) {
    return targetRatio;
  }
  return targetRatio - ((layerIndex + 1) * priceStep) / ratioBaseline;
}

/** Уровень продажи в ratio (движок) */
export function getShortEntryRatioLevel(
  layerIndex: number,
  priceStep: number,
  spreadTarget: number,
  ratioBaseline: number,
): number {
  const targetRatio = getBacktestingSpreadTargetRatio(spreadTarget, ratioBaseline);
  if (ratioBaseline <= 0) {
    return targetRatio;
  }
  return targetRatio + ((layerIndex + 1) * priceStep) / ratioBaseline;
}

/** Справедливая цена на графике (ratio = 1, ×10) */
export function getSpreadChartFairValue(spreadParity: number): number {
  return spreadToChartValue(1, spreadParity);
}

/** Справедливая цена в единицах раздвижки (без ×10) — цель закрытия */
export function getSpreadFairDisplayValue(spreadTarget: number): number {
  return spreadTarget;
}

/** Уровень покупки для подсказки: цель − step (без ×10) */
export function getLongEntryDisplayLevel(layerIndex: number, priceStep: number, spreadTarget: number): number {
  return spreadTarget - (layerIndex + 1) * priceStep;
}

/** Уровень продажи для подсказки: цель + step (без ×10) */
export function getShortEntryDisplayLevel(layerIndex: number, priceStep: number, spreadTarget: number): number {
  return spreadTarget + (layerIndex + 1) * priceStep;
}

/** Цель выхода в сеточном режиме: один шаг от уровня входа слоя */
export function getStepwiseExitDisplayLevel(
  direction: 'long' | 'short',
  layerIndex: number,
  priceStep: number,
  spreadTarget: number,
): number {
  return direction === 'long'
    ? getLongEntryDisplayLevel(layerIndex, priceStep, spreadTarget) + priceStep
    : getShortEntryDisplayLevel(layerIndex, priceStep, spreadTarget) - priceStep;
}

/** Тип линии уровня на графике */
export type SpreadChartReferenceLineKind = 'fair' | 'long' | 'short';

/** Линия уровня входа / центра на графике */
export interface SpreadChartReferenceLine {
  /** Значение Y (единицы раздвижки: 100, 99.8…) */
  y: number;
  /** Тип уровня */
  kind: SpreadChartReferenceLineKind;
  /** Подпись (единицы раздвижки) */
  label: string;
}

/** Линии уровней для графика: центр + входы/усреднения по шагу */
export function buildSpreadChartReferenceLines(
  priceStep: number,
  maxAveragingCount: number,
  spreadTarget: number,
): SpreadChartReferenceLine[] {
  const lines: SpreadChartReferenceLine[] = [
    {
      y: getSpreadFairDisplayValue(spreadTarget),
      kind: 'fair',
      label: formatSpreadChartValue(getSpreadFairDisplayValue(spreadTarget)),
    },
  ];

  const maxLayers = 1 + maxAveragingCount;
  for (let layer = 0; layer < maxLayers; layer++) {
    lines.push({
      y: getLongEntryDisplayLevel(layer, priceStep, spreadTarget),
      kind: 'long',
      label: formatSpreadChartValue(getLongEntryDisplayLevel(layer, priceStep, spreadTarget)),
    });
    lines.push({
      y: getShortEntryDisplayLevel(layer, priceStep, spreadTarget),
      kind: 'short',
      label: formatSpreadChartValue(getShortEntryDisplayLevel(layer, priceStep, spreadTarget)),
    });
  }

  return lines;
}

/** Домен Y по данным с минимальным размахом для «плоских» серий */
export function calcSpreadChartYDomain(values: number[], center?: number): [number, number] {
  const finite = values.filter((value) => Number.isFinite(value));

  if (finite.length === 0) {
    const fair = center ?? 1000;
    const pad = fair * 0.01;
    return [fair - pad, fair + pad];
  }

  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min;
  const minSpan = Math.max(max * 0.004, (center ?? max) * 0.002, (center ?? max) * 0.0002);
  const effectiveSpan = Math.max(span, minSpan);
  const mid = (min + max) / 2;
  const pad = effectiveSpan * 0.12;

  return [mid - effectiveSpan / 2 - pad, mid + effectiveSpan / 2 + pad];
}

/** Формат подписи на оси Y */
export function formatSpreadChartValue(value: number): string {
  if (Math.abs(value) >= 10) {
    return value.toFixed(2);
  }
  return value.toFixed(4);
}

/** Формат значения в тултипе графика */
export function formatSpreadChartTooltipValue(
  axisValue: number,
  spreadParity: number,
  chartDisplayDivisor = 1,
): string {
  const chartValue = axisValue * chartDisplayDivisor;
  const chartParity = getSpreadChartParity(spreadParity);
  const ratio =
    chartParity > 0 ? ensureSpreadRatio(chartValue / chartParity, spreadParity) : axisValue;
  const displayValue = ratio * spreadParity;
  return `${displayValue.toFixed(2)} (ratio ${ratio.toFixed(6)})`;
}
