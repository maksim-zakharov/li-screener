/**
 * Hit-test и тултип айс-эпизодов на кластерном графике.
 */

import {
  buildSectionedMarkTooltip,
  formatChartSizeTooltipCardLine,
  type ChartSizeTooltipCard,
} from '@/ClusterChart/deps/components/chart-bar-marks';
import type { ClusterChartIcebergMark } from './use-cluster-chart-icebergs';

/** Прямоугольник айс-эпизода для hover/клика. */
export interface ClusterChartIcebergPaintHit {
  /** Ключ эпизода (цена|сторона|from|to) */
  episodeKey: string;
  /** Левый край, css px */
  left: number;
  /** Верх, css px */
  top: number;
  /** Ширина, css px */
  width: number;
  /** Высота, css px */
  height: number;
  /** Маркер для тултипа */
  mark: ClusterChartIcebergMark;
}

/**
 * Точка внутри прямоугольника айс.
 */
export function hitTestClusterChartIceberg(
  hits: readonly ClusterChartIcebergPaintHit[],
  x: number,
  y: number,
): ClusterChartIcebergPaintHit | null {
  // Сверху вниз по z — последний нарисованный эпизод приоритетнее.
  for (let i = hits.length - 1; i >= 0; i -= 1) {
    const hit = hits[i];
    if (!hit) continue;
    if (!(hit.width > 0 && hit.height > 0)) continue;
    if (x < hit.left || x > hit.left + hit.width) continue;
    if (y < hit.top || y > hit.top + hit.height) continue;
    return hit;
  }
  return null;
}

/**
 * Карточка Size/ICE для pinned-тултипа по маркеру айс.
 */
export function buildClusterChartIcebergTooltipCard(
  mark: ClusterChartIcebergMark,
): ChartSizeTooltipCard | null {
  if (!(mark.price > 0)) return null;
  const total = mark.volume != null && mark.volume > 0 ? mark.volume : 0;
  const sweep = mark.sweepVolume != null && mark.sweepVolume > 0 ? mark.sweepVolume : 0;
  // Без объёма/стороны — не карточку Size (иначе «BUY SQUEEZE · 0»).
  if (!(total > 0 || sweep > 0) || (mark.side !== 'ask' && mark.side !== 'bid')) {
    return null;
  }
  const side: 'buy' | 'sell' = mark.side === 'ask' ? 'sell' : 'buy';
  const sweepLo =
    mark.sweepMinPrice != null && mark.sweepMinPrice > 0 ? mark.sweepMinPrice : mark.price;
  const sweepHi =
    mark.sweepMaxPrice != null && mark.sweepMaxPrice > 0 ? mark.sweepMaxPrice : mark.price;
  const priceFrom = side === 'sell' ? Math.max(sweepLo, sweepHi) : Math.min(sweepLo, sweepHi);
  const priceTo = side === 'sell' ? Math.min(sweepLo, sweepHi) : Math.max(sweepLo, sweepHi);
  const fromMs = mark.fromMs != null && mark.fromMs > 0 ? mark.fromMs : 0;
  const toMs = mark.toMs != null && mark.toMs > 0 ? mark.toMs : 0;
  const timeMs = fromMs > 0 ? fromMs : toMs;
  const isInsertion = mark.source === 'insertion';
  return {
    side,
    priceFrom,
    priceTo,
    points: priceTo - priceFrom,
    volume: sweep > 0 ? sweep : total,
    ...(timeMs > 0 ? { timeMs } : {}),
    ...(total > 0 ? { iceTotalVolume: total } : {}),
    ...(sweep > 0 ? { iceSweepVolume: sweep } : {}),
    ...(fromMs > 0 ? { iceFromMs: fromMs } : {}),
    ...(toMs > 0 ? { iceToMs: toMs } : {}),
    ...(isInsertion ? { kind: 'insertion' as const, stopPrice: mark.price } : {}),
  };
}

/**
 * Текст pinned-тултипа для айс-эпизода (секция Sizes → ASK/BID ICE).
 */
export function formatClusterChartIcebergTooltip(mark: ClusterChartIcebergMark): string {
  const card = buildClusterChartIcebergTooltipCard(mark);
  if (!card) return '';
  return buildSectionedMarkTooltip([], [formatChartSizeTooltipCardLine(card)]);
}
