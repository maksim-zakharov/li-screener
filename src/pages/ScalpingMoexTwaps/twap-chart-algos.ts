// @ts-nocheck
import type { AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import { MOEX_SCREEN_TWAP_SYMBOLS } from './moex-screen-symbols';

/**
 * Тикеры серверного TWAP/sizes (паритет с alor-server screensymbols.TwapSymbols).
 * Страница показывает этот список + любые лишние символы из snapshot.
 */
export const SCALPING_TWAP_SYMBOLS: readonly string[] = MOEX_SCREEN_TWAP_SYMBOLS;

/**
 * Приводит серверный TWAP к формату маркеров реплея (`MoexAlgoPattern`).
 */
export function toMoexAlgoPatterns(patterns: readonly AlorServerTwapPattern[]): MoexAlgoPattern[] {
  return patterns
    .filter((item) => item.count > 0 && item.intervalMs > 0 && item.startTime > 0)
    .map((item) => ({
      volume: item.volume,
      side: String(item.side).toLowerCase() === 'sell' ? 'sell' : 'buy',
      intervalMs: item.intervalMs,
      count: item.count,
      startTime: item.startTime,
      lastTime: item.lastTime,
      active: item.active,
    }));
}
