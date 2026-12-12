// @ts-nocheck
/**
 * Видимый диапазон ещё у правого края (последняя свеча в кадре / чуть правее).
 * Если пользователь уехал влево — false, автоскролл не дёргаем.
 */
export function isReplayVisibleRangeFollowingRealtime(
  range: { from: number; to: number } | null | undefined,
  candleCount: number,
): boolean {
  if (!(candleCount > 0)) return true;
  if (!range || !Number.isFinite(range.to)) return true;
  return range.to >= candleCount - 1 - 0.5;
}

/**
 * Индекс свечи у playhead (последняя с time ≤ playheadSec).
 */
export function findReplayCandleIndexAtPlayhead(
  candleTimesSec: readonly number[],
  playheadMs: number,
): number {
  if (candleTimesSec.length === 0) return 0;
  if (!(playheadMs > 0)) return 0;
  const target = Math.floor(playheadMs / 1000);
  let lo = 0;
  let hi = candleTimesSec.length - 1;
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = candleTimesSec[mid]!;
    if (t <= target) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/**
 * Логический диапазон вокруг playhead (полный день свечей → не зумить в хвост).
 */
export function resolveReplayVisibleRangeAroundPlayhead(params: {
  candleCount: number;
  playheadIndex: number;
  visibleBars?: number;
  rightOffsetBars?: number;
}): { from: number; to: number } | null {
  const candleCount = params.candleCount;
  if (!(candleCount > 0)) return null;
  const bars = Math.max(1, params.visibleBars ?? 100);
  const pad = Math.max(0, params.rightOffsetBars ?? 20);
  const idx = Math.min(Math.max(0, params.playheadIndex), candleCount - 1);
  let from = idx - Math.floor(bars * 0.7);
  let to = from + bars;
  if (from < 0) {
    from = 0;
    to = bars;
  }
  if (to > candleCount - 1 + pad) {
    to = candleCount - 1 + pad;
    from = to - bars;
    if (from < 0) from = 0;
  }
  return { from, to };
}

/**
 * После setData: зум только при пусто/seek назад.
 * Автоскролл к последней свече отключён — окно шкалы не двигается при playback.
 */
export function resolveReplayChartTimeScaleAction(params: {
  /** Было 0 свечей */
  wasEmpty: boolean;
  /** Число свечей уменьшилось (seek) */
  shrunk: boolean;
  /** Число свечей выросло (оставлено для совместимости вызова) */
  grew: boolean;
  /** Пользователь у правого края (не используется — автоскролл выкл.) */
  followRealtime: boolean;
}): 'zoom' | 'scroll' | 'none' {
  void params.grew;
  void params.followRealtime;
  if (params.wasEmpty || params.shrunk) return 'zoom';
  return 'none';
}
