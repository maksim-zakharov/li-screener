// @ts-nocheck
import type { BacktestAlignedBar, BacktestLoadedData, BacktestResult } from './backtesting-types';

/** Общий пустой legCloses — не плодим N пустых `{}` после прогона */
const EMPTY_LEG_CLOSES: Record<string, number> = Object.freeze({});

/** Облегчённый бар для графика спреда (без legCloses) */
export function toChartAlignedBar(bar: BacktestAlignedBar): BacktestAlignedBar {
  return {
    time: bar.time,
    ratio: bar.ratio,
    legCloses: EMPTY_LEG_CLOSES,
    ...(bar.openRatio != null ? { openRatio: bar.openRatio } : {}),
    ...(bar.highRatio != null ? { highRatio: bar.highRatio } : {}),
    ...(bar.lowRatio != null ? { lowRatio: bar.lowRatio } : {}),
  };
}

/**
 * Снимает legCloses in-place (после движка) — без второго массива баров.
 */
export function stripAlignedBarsLegClosesInPlace(bars: BacktestAlignedBar[]): void {
  for (const bar of bars) {
    bar.legCloses = EMPTY_LEG_CLOSES;
  }
}

/**
 * После прогона движка: убираем legCloses (тяжёлые), оставляем funding для carry в UI.
 * Мутирует bars in-place, возвращает новый контейнер data без legHistories/spreadHistory.
 * MTM-эквити уже посчитана в Worker — здесь только очистка.
 */
export function toChartLoadedData(data: BacktestLoadedData): BacktestLoadedData {
  stripAlignedBarsLegClosesInPlace(data.alignedBars);
  if (data.alignedBarSegments != null) {
    for (const segment of data.alignedBarSegments) {
      stripAlignedBarsLegClosesInPlace(segment);
    }
  }

  const alignedBarSegments =
    data.alignedBarSegments != null && data.alignedBarSegments.length > 0
      ? data.alignedBarSegments
      : data.alignedBars.length > 0
        ? [data.alignedBars]
        : [];

  return {
    legHistories: {},
    spreadHistory: [],
    alignedBars: data.alignedBars,
    legFundingHistories: data.legFundingHistories,
    ...(data.legInitialMargins != null ? { legInitialMargins: data.legInitialMargins } : {}),
    ...(data.legVolumes != null ? { legVolumes: data.legVolumes } : {}),
    ...(alignedBarSegments.length > 0 ? { alignedBarSegments } : {}),
    ...(data.stitchTimeMap != null ? { stitchTimeMap: data.stitchTimeMap } : {}),
    ...(data.originalTimeByChartTime != null ? { originalTimeByChartTime: data.originalTimeByChartTime } : {}),
  };
}

/** Ужимает data бэктеста для React state (MTM уже из Worker) */
export function slimBacktestResult(result: BacktestResult): BacktestResult {
  return {
    ...result,
    data: toChartLoadedData(result.data),
  };
}
