// @ts-nocheck
import type { BacktestAlignedBar } from './backtesting-types';

/** Упакованные alignedBars для Transferable postMessage в Worker */
export interface PackedBacktestAlignedBars {
  /** Число баров */
  barCount: number;
  /** Символы ног (порядок колонок в values) */
  legSymbols: string[];
  /**
   * Плоский ряд Float64: на бар stride = 2 + legSymbols.length
   * [time, ratio, leg0, leg1, …]; NaN = нет цены ноги.
   */
  values: Float64Array;
}

/**
 * Упаковывает бары в Float64Array для zero-copy transfer в Worker
 * (без structured-clone тяжёлого object-graph).
 */
export function packBacktestAlignedBars(
  bars: BacktestAlignedBar[],
  legSymbols: string[],
): PackedBacktestAlignedBars {
  const stride = 2 + legSymbols.length;
  const values = new Float64Array(bars.length * stride);

  for (let index = 0; index < bars.length; index += 1) {
    const bar = bars[index]!;
    const base = index * stride;
    values[base] = bar.time;
    values[base + 1] = bar.ratio;
    for (let legIndex = 0; legIndex < legSymbols.length; legIndex += 1) {
      const price = bar.legCloses[legSymbols[legIndex]!];
      values[base + 2 + legIndex] = price != null && Number.isFinite(price) ? price : Number.NaN;
    }
  }

  return {
    barCount: bars.length,
    legSymbols,
    values,
  };
}

/** Распаковывает Transferable-ряд обратно в alignedBars для движка */
export function unpackBacktestAlignedBars(packed: PackedBacktestAlignedBars): BacktestAlignedBar[] {
  const stride = 2 + packed.legSymbols.length;
  if (packed.values.length < packed.barCount * stride) {
    throw new Error('Повреждённый пакет alignedBars: недостаточно значений');
  }

  const bars: BacktestAlignedBar[] = new Array(packed.barCount);
  for (let index = 0; index < packed.barCount; index += 1) {
    const base = index * stride;
    const legCloses: Record<string, number> = {};
    for (let legIndex = 0; legIndex < packed.legSymbols.length; legIndex += 1) {
      const price = packed.values[base + 2 + legIndex]!;
      if (Number.isFinite(price)) {
        legCloses[packed.legSymbols[legIndex]!] = price;
      }
    }
    bars[index] = {
      time: packed.values[base]!,
      ratio: packed.values[base + 1]!,
      legCloses,
    };
  }
  return bars;
}
