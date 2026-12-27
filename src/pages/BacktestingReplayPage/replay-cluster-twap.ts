import { chartTickerSupportsTwap } from '../../ClusterChart/deps/components/chart-twap-match';
import type { ClusterChartTrade } from '../../ClusterChart/cluster-chart-types';
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import {
  CLUSTER_TAPE_ROBOT_CONFIRM,
  ClusterTapeTwapDetector,
} from '@max89701/twap-detect/tape';

/** Сессия tape-TWAP на кластерах реплея: догон префикса сделок до playhead. */
export interface ReplayClusterTwapSession {
  /** Детектор ленты, как на live-кластерах */
  detector: ClusterTapeTwapDetector;
  /** Копия префикса: плеер мутирует свой массив сделок */
  tradesCopy: ClusterChartTrade[];
}

/**
 * Срез TWAP на playhead: серии, которые уже начались, без ударов после курсора.
 */
export function clipReplayClusterTwapPatterns(
  patterns: readonly MoexAlgoPattern[],
  playheadMs: number,
): MoexAlgoPattern[] {
  if (!(playheadMs > 0) || patterns.length === 0) return [];
  const out: MoexAlgoPattern[] = [];
  for (const pattern of patterns) {
    if (!(pattern.startTime > 0) || pattern.startTime > playheadMs) continue;
    if (!(pattern.intervalMs > 0) || !(pattern.count > 0)) continue;
    if (pattern.lastTime <= playheadMs) {
      out.push(pattern);
      continue;
    }
    const hitsByNow = Math.floor((playheadMs - pattern.startTime) / pattern.intervalMs) + 1;
    const count = Math.max(1, Math.min(pattern.count, hitsByNow));
    out.push({
      ...pattern,
      count,
      lastTime: pattern.startTime + (count - 1) * pattern.intervalMs,
      active: true,
    });
  }
  return out;
}

/**
 * Новая сессия детекции TWAP для кластерного графика реплея.
 */
export function createReplayClusterTwapSession(): ReplayClusterTwapSession {
  return {
    detector: new ClusterTapeTwapDetector(),
    tradesCopy: [],
  };
}

/**
 * Сбрасывает детектор и копию префикса (смена дня / инструмента).
 */
export function resetReplayClusterTwapSession(session: ReplayClusterTwapSession): void {
  session.detector.reset();
  session.tradesCopy = [];
}

/**
 * Подгоняет копию префикса: append при Play, полная пересборка при seek назад.
 */
function syncReplayClusterTwapTradesCopy(
  session: ReplayClusterTwapSession,
  trades: readonly ClusterChartTrade[],
): void {
  const nextCount = trades.length;
  const prevCount = session.tradesCopy.length;
  if (nextCount === 0) {
    session.tradesCopy = [];
    return;
  }
  const first = trades[0];
  const prevFirst = session.tradesCopy[0];
  const prefixBroken =
    prevCount === 0 ||
    nextCount < prevCount ||
    first == null ||
    prevFirst == null ||
    first.timeMs !== prevFirst.timeMs ||
    first.qty !== prevFirst.qty ||
    first.side !== prevFirst.side;
  if (prefixBroken) {
    session.tradesCopy = trades.slice();
    return;
  }
  if (nextCount === prevCount) return;
  session.tradesCopy = session.tradesCopy.concat(trades.slice(prevCount, nextCount));
}

/**
 * TWAP кластеров на playhead: tape-детектор для тикеров live-кластеров,
 * иначе клип уже посчитанных детекций реплея.
 */
export function syncReplayClusterTwapPatterns(
  session: ReplayClusterTwapSession,
  params: {
    /** Тикер */
    symbol: string;
    /** Сделки ≤ playhead */
    trades: readonly ClusterChartTrade[];
    /** Playhead, мс */
    playheadMs: number;
    /** Показывать TWAP */
    visible: boolean;
    /** Детекции реплея, если tape-TWAP для тикера выключен */
    fallbackPatterns?: readonly MoexAlgoPattern[];
  },
): MoexAlgoPattern[] {
  const { symbol, trades, playheadMs, visible, fallbackPatterns = [] } = params;
  if (!visible || !(playheadMs > 0)) {
    resetReplayClusterTwapSession(session);
    return [];
  }
  if (chartTickerSupportsTwap(symbol)) {
    syncReplayClusterTwapTradesCopy(session, trades);
    if (session.tradesCopy.length === 0) {
      session.detector.reset();
      return [];
    }
    session.detector.sync(session.tradesCopy);
    return session.detector
      .snapshot(playheadMs + 1)
      .filter((pattern) => pattern.count >= CLUSTER_TAPE_ROBOT_CONFIRM);
  }
  resetReplayClusterTwapSession(session);
  return clipReplayClusterTwapPatterns(fallbackPatterns, playheadMs);
}

/**
 * Сигнатура списка TWAP, чтобы не дёргать React на каждом тике playhead.
 */
export function replayClusterTwapPatternsSig(patterns: readonly MoexAlgoPattern[]): string {
  if (patterns.length === 0) return '0';
  const parts: string[] = [String(patterns.length)];
  for (const pattern of patterns) {
    parts.push(
      `${pattern.side}:${pattern.startTime}:${pattern.lastTime}:${pattern.count}:${pattern.volume}:${pattern.active ? 1 : 0}`,
    );
  }
  return parts.join('|');
}
