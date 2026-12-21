/** Режим раскраски бара индикатора объёма. */
export type ClusterChartVolumeColorMode = 'candle' | 'delta';

/** По умолчанию бар красится как свеча: close ≥ open. */
export const CLUSTER_CHART_VOLUME_COLOR_MODE_DEFAULT: ClusterChartVolumeColorMode = 'candle';

/** localStorage: режим цвета бара Vol. */
export const CLUSTER_CHART_VOLUME_COLOR_MODE_KEY = 'cluster-chart-volume-color-mode';

/**
 * Нормализует режим цвета бара объёма.
 */
export function normalizeClusterChartVolumeColorMode(
  raw: string | null | undefined,
): ClusterChartVolumeColorMode {
  return raw === 'delta' ? 'delta' : CLUSTER_CHART_VOLUME_COLOR_MODE_DEFAULT;
}

/**
 * Читает сохранённый режим цвета бара Vol.
 */
export function readClusterChartVolumeColorMode(): ClusterChartVolumeColorMode {
  try {
    return normalizeClusterChartVolumeColorMode(
      localStorage.getItem(CLUSTER_CHART_VOLUME_COLOR_MODE_KEY),
    );
  } catch {
    return CLUSTER_CHART_VOLUME_COLOR_MODE_DEFAULT;
  }
}

/**
 * Сохраняет режим цвета бара Vol.
 */
export function writeClusterChartVolumeColorMode(mode: ClusterChartVolumeColorMode): void {
  try {
    localStorage.setItem(
      CLUSTER_CHART_VOLUME_COLOR_MODE_KEY,
      normalizeClusterChartVolumeColorMode(mode),
    );
  } catch {
    // ignore
  }
}
