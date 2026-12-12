// @ts-nocheck
import {
  MOEX_ALGO_DEFAULT_MIN_LENGTH,
  type MoexAlgoPattern,
} from '../ScalpingMoex/detection/moex-algo-detection';
import { isServerTwapLive } from '../ScalpingMoexTwaps/server-twap-live';
import type { ChartActiveTwapBadge } from '../../components/TWChart/hooks/useChartActiveTwaps';

/**
 * Срез серии на playhead: как live-плашка, без ударов после курсора.
 * До минимальной длины серия ещё не «активна». После debounce — уже нет.
 */
export function projectReplayAlgoToPlayhead(
  pattern: MoexAlgoPattern,
  playheadMs: number,
): MoexAlgoPattern | null {
  if (
    !(playheadMs > 0) ||
    !(pattern.intervalMs > 0) ||
    !(pattern.count > 0) ||
    !(pattern.startTime > 0)
  ) {
    return null;
  }
  if (pattern.startTime > playheadMs) return null;
  if (!isServerTwapLive(pattern, playheadMs)) return null;

  if (playheadMs >= pattern.lastTime) {
    return { ...pattern, active: true };
  }

  const hitsByNow = Math.floor((playheadMs - pattern.startTime) / pattern.intervalMs) + 1;
  const count = Math.max(1, Math.min(pattern.count, hitsByNow));
  const minVisible = Math.min(pattern.count, MOEX_ALGO_DEFAULT_MIN_LENGTH);
  if (count < minVisible) return null;

  return {
    ...pattern,
    count,
    lastTime: pattern.startTime + (count - 1) * pattern.intervalMs,
    active: true,
  };
}

/**
 * Плашки активных TWAP на playhead — тот же набор полей, что у графика.
 * Сортировка как на обычном графике: свежий lastTime, затем больший count.
 */
export function buildReplayActiveTwapBadges(
  algos: readonly MoexAlgoPattern[],
  playheadMs: number,
  symbol: string,
): ChartActiveTwapBadge[] {
  const ticker = symbol.trim() || 'TWAP';
  const projected: MoexAlgoPattern[] = [];
  for (const algo of algos) {
    const next = projectReplayAlgoToPlayhead(algo, playheadMs);
    if (next) projected.push(next);
  }
  projected.sort((a, b) => b.lastTime - a.lastTime || b.count - a.count);
  return projected.map((item) => ({
    key: `${ticker}:${item.side}:${item.volume}:${item.startTime}:${item.intervalMs}`,
    symbol: ticker,
    side: item.side === 'sell' ? 'sell' : 'buy',
    volume: item.volume,
    intervalMs: item.intervalMs,
    count: item.count,
    startTime: item.startTime,
    lastTime: item.lastTime,
  }));
}
