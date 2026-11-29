import { normalizeClusterChartMinVolumeFilterInput } from '@/ClusterChart/cluster-chart-min-volume-filter';

/** localStorage: карта фильтра мин. объёма айс по тикеру. */
const BY_SYMBOL_KEY = 'cluster-chart-ice-min-volume-by-symbol';

/** localStorage: карта фильтра «айс по рынку» по тикеру. */
const MARKET_BY_SYMBOL_KEY = 'cluster-chart-market-ice-min-volume-by-symbol';

/** Карта «тикер → строка фильтра айс». */
export type ClusterChartIceMinVolumeFilterBySymbol = Record<string, string>;

/**
 * Нормализует ключ тикера.
 */
function normalizeSymbolKey(symbol: string): string {
  return String(symbol ?? '')
    .trim()
    .toUpperCase();
}

/**
 * Читает карту фильтров айс по тикерам.
 */
export function readClusterChartIceMinVolumeFilterBySymbol(): ClusterChartIceMinVolumeFilterBySymbol {
  try {
    const raw = localStorage.getItem(BY_SYMBOL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: ClusterChartIceMinVolumeFilterBySymbol = {};
    for (const [symbol, value] of Object.entries(parsed as Record<string, unknown>)) {
      const key = normalizeSymbolKey(symbol);
      if (!key) continue;
      const normalized = normalizeClusterChartMinVolumeFilterInput(value);
      if (normalized) result[key] = normalized;
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Пишет карту фильтров айс по тикерам.
 */
export function writeClusterChartIceMinVolumeFilterBySymbol(
  map: ClusterChartIceMinVolumeFilterBySymbol,
): void {
  try {
    const cleaned: ClusterChartIceMinVolumeFilterBySymbol = {};
    for (const [symbol, value] of Object.entries(map)) {
      const key = normalizeSymbolKey(symbol);
      if (!key) continue;
      const normalized = normalizeClusterChartMinVolumeFilterInput(value);
      if (normalized) cleaned[key] = normalized;
    }
    if (Object.keys(cleaned).length === 0) {
      localStorage.removeItem(BY_SYMBOL_KEY);
    } else {
      localStorage.setItem(BY_SYMBOL_KEY, JSON.stringify(cleaned));
    }
  } catch {
    // ignore quota / private mode
  }
}

/**
 * Читает фильтр мин. объёма айс для тикера.
 */
export function readClusterChartIceMinVolumeFilterForSymbol(symbol: string): string {
  const key = normalizeSymbolKey(symbol);
  if (!key) return '';
  return readClusterChartIceMinVolumeFilterBySymbol()[key] ?? '';
}

/**
 * Обновляет фильтр айс одного тикера и сохраняет.
 */
export function writeClusterChartIceMinVolumeFilterForSymbol(
  symbol: string,
  input: string,
): ClusterChartIceMinVolumeFilterBySymbol {
  const key = normalizeSymbolKey(symbol);
  const map = { ...readClusterChartIceMinVolumeFilterBySymbol() };
  if (!key) {
    writeClusterChartIceMinVolumeFilterBySymbol(map);
    return map;
  }
  const normalized = normalizeClusterChartMinVolumeFilterInput(input);
  if (normalized) {
    map[key] = normalized;
  } else {
    delete map[key];
  }
  writeClusterChartIceMinVolumeFilterBySymbol(map);
  return map;
}

/**
 * Парсит строку фильтра айс в число (> 0) или 0.
 */
export function parseClusterChartIceMinVolumeFilter(input: string): number {
  const n = Number(String(input ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Читает фильтр «айс по рынку» для тикера.
 */
export function readClusterChartMarketIceMinVolumeFilterForSymbol(symbol: string): string {
  const key = normalizeSymbolKey(symbol);
  if (!key) return '';
  try {
    const raw = localStorage.getItem(MARKET_BY_SYMBOL_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return '';
    return normalizeClusterChartMinVolumeFilterInput(
      (parsed as Record<string, unknown>)[key],
    );
  } catch {
    return '';
  }
}

/**
 * Обновляет фильтр «айс по рынку» одного тикера.
 */
export function writeClusterChartMarketIceMinVolumeFilterForSymbol(
  symbol: string,
  input: string,
): void {
  const key = normalizeSymbolKey(symbol);
  if (!key) return;
  try {
    const raw = localStorage.getItem(MARKET_BY_SYMBOL_KEY);
    const map: Record<string, string> =
      raw && raw.trim()
        ? (() => {
            try {
              const parsed = JSON.parse(raw) as unknown;
              return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
                ? { ...(parsed as Record<string, string>) }
                : {};
            } catch {
              return {};
            }
          })()
        : {};
    const normalized = normalizeClusterChartMinVolumeFilterInput(input);
    if (normalized) map[key] = normalized;
    else delete map[key];
    if (Object.keys(map).length === 0) localStorage.removeItem(MARKET_BY_SYMBOL_KEY);
    else localStorage.setItem(MARKET_BY_SYMBOL_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}
