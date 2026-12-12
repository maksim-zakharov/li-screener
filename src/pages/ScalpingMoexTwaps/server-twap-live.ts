// @ts-nocheck
import type { AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import { MOEX_ALGO_DEFAULT_DEBOUNCE_MULTIPLIER } from '../ScalpingMoex/detection/moex-algo-detection';

/**
 * Жива ли TWAP-серия прямо сейчас (как на сервере: lastTime + interval × debounce).
 * Не опирается на item.active — флаг с бэка может залипнуть без новых сделок.
 */
export function isServerTwapLive(
  pattern: Pick<AlorServerTwapPattern, 'lastTime' | 'intervalMs'>,
  nowMs: number = Date.now(),
  debounceMultiplier: number = MOEX_ALGO_DEFAULT_DEBOUNCE_MULTIPLIER,
): boolean {
  if (!(pattern.lastTime > 0) || !(pattern.intervalMs > 0) || !(debounceMultiplier > 0)) {
    return false;
  }
  const aliveUntil = pattern.lastTime + pattern.intervalMs * debounceMultiplier;
  return nowMs <= aliveUntil;
}

/** Прогресс ожидания следующего удара live TWAP. */
export interface ServerTwapNextHitProgress {
  /** Доля интервала 0…1 (1 = срок следующего удара наступил или просрочен) */
  progress: number;
  /** Сейчас позже ожидаемого next = lastTime + intervalMs */
  overdue: boolean;
  /** Осталось до ожидаемого удара, ms (0 если overdue) */
  remainingMs: number;
  /** Ожидаемое время следующего удара, ms */
  nextHitAtMs: number;
}

/**
 * Прогресс до следующего ожидаемого удара TWAP (lastTime + intervalMs).
 * Только для live-серий; иначе null.
 */
export function getServerTwapNextHitProgress(
  pattern: Pick<AlorServerTwapPattern, 'lastTime' | 'intervalMs'>,
  nowMs: number = Date.now(),
  debounceMultiplier: number = MOEX_ALGO_DEFAULT_DEBOUNCE_MULTIPLIER,
): ServerTwapNextHitProgress | null {
  if (!isServerTwapLive(pattern, nowMs, debounceMultiplier)) {
    return null;
  }
  const nextHitAtMs = pattern.lastTime + pattern.intervalMs;
  const remainingMs = nextHitAtMs - nowMs;
  if (remainingMs <= 0) {
    return {
      progress: 1,
      overdue: true,
      remainingMs: 0,
      nextHitAtMs,
    };
  }
  const elapsed = nowMs - pattern.lastTime;
  const progress = Math.min(1, Math.max(0, elapsed / pattern.intervalMs));
  return {
    progress,
    overdue: false,
    remainingMs,
    nextHitAtMs,
  };
}
