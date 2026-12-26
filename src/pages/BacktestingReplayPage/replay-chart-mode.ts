/** Режим основного графика реплея. */
export type ReplayChartMode = 'candles' | 'cluster';

/** localStorage: свечи или кластеры на Replay. */
export const REPLAY_CHART_MODE_STORAGE_KEY = 'replay-chart-mode';

/**
 * Нормализует режим графика.
 */
export function normalizeReplayChartMode(value: unknown): ReplayChartMode {
  return value === 'cluster' ? 'cluster' : 'candles';
}

/**
 * Читает сохранённый режим графика реплея.
 */
export function loadReplayChartMode(): ReplayChartMode {
  try {
    if (typeof localStorage === 'undefined') return 'candles';
    return normalizeReplayChartMode(localStorage.getItem(REPLAY_CHART_MODE_STORAGE_KEY));
  } catch {
    return 'candles';
  }
}

/**
 * Сохраняет режим графика реплея.
 */
export function saveReplayChartMode(mode: ReplayChartMode): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(REPLAY_CHART_MODE_STORAGE_KEY, normalizeReplayChartMode(mode));
  } catch {
    // ignore quota / private mode
  }
}
