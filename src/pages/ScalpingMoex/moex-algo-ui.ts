// @ts-nocheck
/** Число сегментов прогрессбара кластера айсберга (оценка tip × 100). */
export const MOEX_ICEBERG_CLUSTER_PROGRESS_SEGMENTS = 100;

/**
 * Сколько сегментов из N заполнено по проценту реализации кластера.
 */
export function resolveMoexIcebergClusterProgressFilled(
  percentFilled: number,
  segmentCount: number = MOEX_ICEBERG_CLUSTER_PROGRESS_SEGMENTS,
): number {
  if (!(Number.isFinite(percentFilled) && percentFilled > 0) || !(segmentCount > 0)) return 0;
  return Math.min(segmentCount, Math.max(0, Math.round((percentFilled / 100) * segmentCount)));
}

/**
 * Доля периода алгоса от observedAt (wall-clock) до сейчас (0..1).
 * Не использовать сырой lastTime биржи — он отстаёт, полоска догорает раньше клипа.
 */
export function resolveMoexAlgoIntervalProgress(
  observedAtMs: number,
  intervalMs: number,
  nowMs: number,
): number {
  if (!(intervalMs > 0) || !Number.isFinite(observedAtMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  return Math.min(1, Math.max(0, (nowMs - observedAtMs) / intervalMs));
}

/**
 * Секунды до следующего удара (0, если уже пора / просрочено).
 */
export function resolveMoexAlgoNextHitSec(
  observedAtMs: number,
  intervalMs: number,
  nowMs: number,
): number {
  if (!(intervalMs > 0) || !Number.isFinite(observedAtMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  return Math.max(0, (observedAtMs + intervalMs - nowMs) / 1000);
}

/**
 * Время старта серии алгоса (локальные часы HH:mm:ss).
 */
export function formatMoexAlgoStartClock(startTimeMs: number): string {
  if (!Number.isFinite(startTimeMs) || startTimeMs <= 0) {
    return '—';
  }
  return new Date(startTimeMs).toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
