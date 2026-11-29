import {
  CLUSTER_CHART_BUCKET_MS,
  normalizeClusterChartBucketMs,
} from '@/ClusterChart/cluster-chart-build';

/** Карта «тикер → bucketMs». */
export type ClusterChartBucketMsBySymbol = Record<string, number>;

/** localStorage: карта ТФ кластеров по тикеру. */
export const CLUSTER_CHART_BUCKET_MS_BY_SYMBOL_KEY = 'cluster-chart-bucket-ms-by-symbol';

/**
 * Нормализует ключ тикера.
 */
function normalizeSymbolKey(symbol: string): string {
  return String(symbol ?? '')
    .trim()
    .toUpperCase();
}

/**
 * Читает карту ТФ по тикерам.
 */
export function readClusterChartBucketMsBySymbol(): ClusterChartBucketMsBySymbol {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_BUCKET_MS_BY_SYMBOL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: ClusterChartBucketMsBySymbol = {};
    for (const [symbol, value] of Object.entries(parsed as Record<string, unknown>)) {
      const key = normalizeSymbolKey(symbol);
      if (!key) continue;
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(n) || n <= 0) continue;
      result[key] = normalizeClusterChartBucketMs(n);
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Пишет карту ТФ по тикерам.
 */
export function writeClusterChartBucketMsBySymbol(map: ClusterChartBucketMsBySymbol): void {
  try {
    const cleaned: ClusterChartBucketMsBySymbol = {};
    for (const [symbol, value] of Object.entries(map)) {
      const key = normalizeSymbolKey(symbol);
      if (!key) continue;
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(n) || n <= 0) continue;
      cleaned[key] = normalizeClusterChartBucketMs(n);
    }
    if (Object.keys(cleaned).length === 0) {
      localStorage.removeItem(CLUSTER_CHART_BUCKET_MS_BY_SYMBOL_KEY);
    } else {
      localStorage.setItem(CLUSTER_CHART_BUCKET_MS_BY_SYMBOL_KEY, JSON.stringify(cleaned));
    }
  } catch {
    // ignore quota / private mode
  }
}

/**
 * Читает ТФ кластера для тикера (дефолт {@link CLUSTER_CHART_BUCKET_MS}).
 */
export function readClusterChartBucketMsForSymbol(
  symbol: string,
  fallback: number = CLUSTER_CHART_BUCKET_MS,
): number {
  const key = normalizeSymbolKey(symbol);
  if (!key) return normalizeClusterChartBucketMs(fallback);
  const map = readClusterChartBucketMsBySymbol();
  if (Object.prototype.hasOwnProperty.call(map, key)) {
    return map[key] ?? normalizeClusterChartBucketMs(fallback);
  }
  return normalizeClusterChartBucketMs(fallback);
}

/**
 * Сохраняет ТФ кластера для одного тикера.
 */
export function writeClusterChartBucketMsForSymbol(
  symbol: string,
  bucketMs: number,
): ClusterChartBucketMsBySymbol {
  const key = normalizeSymbolKey(symbol);
  const map = { ...readClusterChartBucketMsBySymbol() };
  if (!key) {
    writeClusterChartBucketMsBySymbol(map);
    return map;
  }
  map[key] = normalizeClusterChartBucketMs(bucketMs);
  writeClusterChartBucketMsBySymbol(map);
  return map;
}
