// @ts-nocheck
import { getBacktestingSpreadTargetRatio } from './backtesting-config';

/** Параметры наклонной «основной» линии (без привязки ко времени) */
export interface BacktestSlopeLevelsParams {
  /** Основная линия в начале периода (единицы раздвижки), напр. 101.94 */
  startDisplay: number;
  /** Основная линия в конце периода (единицы раздвижки), напр. 100.09 */
  endDisplay: number;
}

/** Полная конфигурация наклонки с якорями времени */
export interface BacktestSlopeLevelsConfig extends BacktestSlopeLevelsParams {
  /** Unix-начало наклонки (начало торгов контракта) */
  startUnixSec: number;
  /** Unix-конец наклонки (конец торгов / экспирация) */
  endUnixSec: number;
}

/**
 * Линейная интерполяция основной линии в момент time.
 * До start → startDisplay, после end → endDisplay.
 */
export function getSlopeLine1Display(config: BacktestSlopeLevelsConfig, timeUnixSec: number): number {
  const { startUnixSec, endUnixSec, startDisplay, endDisplay } = config;
  if (!Number.isFinite(startUnixSec) || !Number.isFinite(endUnixSec) || endUnixSec <= startUnixSec) {
    return endDisplay;
  }
  if (timeUnixSec <= startUnixSec) {
    return startDisplay;
  }
  if (timeUnixSec >= endUnixSec) {
    return endDisplay;
  }
  const progress = (timeUnixSec - startUnixSec) / (endUnixSec - startUnixSec);
  return startDisplay + (endDisplay - startDisplay) * progress;
}

/**
 * Параллель к основной: offsetSteps &gt; 0 — выше (шорт), &lt; 0 — ниже (лонг).
 */
export function getSlopeLineDisplay(
  config: BacktestSlopeLevelsConfig,
  timeUnixSec: number,
  offsetSteps: number,
  lineOffset: number,
): number {
  return getSlopeLine1Display(config, timeUnixSec) + offsetSteps * lineOffset;
}

/**
 * Уровень шорт-входа: основная + (layerIndex + 1) × offset (над основной).
 * layer 0 → +1 step, layer 1 → +2 steps (усреднение).
 */
export function getSlopeShortEntryDisplayLevel(
  config: BacktestSlopeLevelsConfig,
  timeUnixSec: number,
  layerIndex: number,
  lineOffset: number,
  _maxLayers: number,
): number {
  return getSlopeLineDisplay(config, timeUnixSec, layerIndex + 1, lineOffset);
}

/**
 * Цель выхода шорта в сеточном режиме: на один шаг к основной.
 * layer 0 → основная, layer 1 → +1 step.
 */
export function getSlopeShortStepwiseExitDisplayLevel(
  config: BacktestSlopeLevelsConfig,
  timeUnixSec: number,
  layerIndex: number,
  lineOffset: number,
  maxLayers: number,
): number {
  return getSlopeShortEntryDisplayLevel(config, timeUnixSec, layerIndex, lineOffset, maxLayers) - lineOffset;
}

/**
 * Классический выход (и лонг, и шорт) к основной наклонке.
 */
export function getSlopeShortFairExitDisplayLevel(
  config: BacktestSlopeLevelsConfig,
  timeUnixSec: number,
  _lineOffset: number,
  _maxLayers: number,
): number {
  return getSlopeLine1Display(config, timeUnixSec);
}

/** Display-уровень → ratio движка */
export function slopeDisplayToRatio(displayLevel: number, ratioBaseline: number): number {
  return getBacktestingSpreadTargetRatio(displayLevel, ratioBaseline);
}

/** Уровень шорт-входа в ratio */
export function getSlopeShortEntryRatio(
  config: BacktestSlopeLevelsConfig,
  timeUnixSec: number,
  layerIndex: number,
  lineOffset: number,
  maxLayers: number,
  ratioBaseline: number,
): number {
  return slopeDisplayToRatio(
    getSlopeShortEntryDisplayLevel(config, timeUnixSec, layerIndex, lineOffset, maxLayers),
    ratioBaseline,
  );
}

/** Цель сеточного выхода шорта в ratio */
export function getSlopeShortStepwiseExitRatio(
  config: BacktestSlopeLevelsConfig,
  timeUnixSec: number,
  layerIndex: number,
  lineOffset: number,
  maxLayers: number,
  ratioBaseline: number,
): number {
  return slopeDisplayToRatio(
    getSlopeShortStepwiseExitDisplayLevel(config, timeUnixSec, layerIndex, lineOffset, maxLayers),
    ratioBaseline,
  );
}

/** Классический выход к основной наклонке в ratio */
export function getSlopeShortFairExitRatio(
  config: BacktestSlopeLevelsConfig,
  timeUnixSec: number,
  lineOffset: number,
  maxLayers: number,
  ratioBaseline: number,
): number {
  return slopeDisplayToRatio(
    getSlopeShortFairExitDisplayLevel(config, timeUnixSec, lineOffset, maxLayers),
    ratioBaseline,
  );
}

/**
 * Лонг-вход: основная − (layerIndex + 1) × offset (под основной).
 * layer 0 → −1 step, layer 1 → −2 steps.
 */
export function getSlopeLongEntryDisplayLevel(
  config: BacktestSlopeLevelsConfig,
  timeUnixSec: number,
  layerIndex: number,
  lineOffset: number,
  _maxLayers: number,
): number {
  return getSlopeLineDisplay(config, timeUnixSec, -(layerIndex + 1), lineOffset);
}

/** Цель сеточного выхода лонга: на один шаг выше входа (к основной) */
export function getSlopeLongStepwiseExitDisplayLevel(
  config: BacktestSlopeLevelsConfig,
  timeUnixSec: number,
  layerIndex: number,
  lineOffset: number,
  maxLayers: number,
): number {
  return getSlopeLongEntryDisplayLevel(config, timeUnixSec, layerIndex, lineOffset, maxLayers) + lineOffset;
}

/** Лонг-вход в ratio */
export function getSlopeLongEntryRatio(
  config: BacktestSlopeLevelsConfig,
  timeUnixSec: number,
  layerIndex: number,
  lineOffset: number,
  maxLayers: number,
  ratioBaseline: number,
): number {
  return slopeDisplayToRatio(
    getSlopeLongEntryDisplayLevel(config, timeUnixSec, layerIndex, lineOffset, maxLayers),
    ratioBaseline,
  );
}

/** Сеточный выход лонга в ratio */
export function getSlopeLongStepwiseExitRatio(
  config: BacktestSlopeLevelsConfig,
  timeUnixSec: number,
  layerIndex: number,
  lineOffset: number,
  maxLayers: number,
  ratioBaseline: number,
): number {
  return slopeDisplayToRatio(
    getSlopeLongStepwiseExitDisplayLevel(config, timeUnixSec, layerIndex, lineOffset, maxLayers),
    ratioBaseline,
  );
}

/** Собирает конфиг наклонки из параметров и якорей времени */
export function buildBacktestSlopeLevelsConfig(
  params: BacktestSlopeLevelsParams,
  startUnixSec: number,
  endUnixSec: number,
): BacktestSlopeLevelsConfig {
  return {
    startDisplay: params.startDisplay,
    endDisplay: params.endDisplay,
    startUnixSec,
    endUnixSec,
  };
}

/** Точка наклонной линии на графике */
export interface BacktestSlopeChartPoint {
  /** Unix sec */
  time: number;
  /** Значение в единицах раздвижки (100.09…) */
  display: number;
}

/** Серия одной наклонной линии для графика */
export interface BacktestSlopeChartSeries {
  /** Индекс линии: 0 = основная, далее шорт/лонг уровни */
  lineIndex: number;
  /** Подпись */
  label: string;
  /** Точки */
  points: BacktestSlopeChartPoint[];
}

/**
 * Строит серии наклонных линий по временам баров.
 * Основная + по maxLayers параллелей над (шорт) и под (лонг).
 */
export function buildBacktestSlopeChartSeries(
  config: BacktestSlopeLevelsConfig,
  barTimes: number[],
  lineOffset: number,
  maxLayers: number,
): BacktestSlopeChartSeries[] {
  const layers = Math.max(1, maxLayers);
  /** offsetSteps: 0 = основная, затем +1..+N (шорт), −1..−N (лонг) */
  const offsetSteps: number[] = [0];
  for (let layer = 0; layer < layers; layer++) {
    offsetSteps.push(layer + 1);
    offsetSteps.push(-(layer + 1));
  }

  const series: BacktestSlopeChartSeries[] = [];
  for (let seriesIndex = 0; seriesIndex < offsetSteps.length; seriesIndex++) {
    const steps = offsetSteps[seriesIndex]!;
    const points: BacktestSlopeChartPoint[] = [];
    for (const time of barTimes) {
      points.push({
        time,
        display: getSlopeLineDisplay(config, time, steps, lineOffset),
      });
    }
    const sample =
      points[0]?.display ?? getSlopeLineDisplay(config, config.startUnixSec, steps, lineOffset);
    series.push({
      lineIndex: seriesIndex,
      label: sample.toFixed(3),
      points,
    });
  }

  return series;
}
