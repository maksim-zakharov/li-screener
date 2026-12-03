import type { MoexAlgoPattern } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-algo-detection';

/** localStorage: карта фильтров «объём в минуту» TWAP по тикеру. */
const BY_SYMBOL_KEY = 'cluster-chart-twap-min-volume-per-min-by-symbol';

/** Карта «тикер → строка фильтра». */
export type ClusterChartTwapMinVolumePerMinBySymbol = Record<string, string>;

/**
 * Нормализует ключ тикера.
 */
function normalizeSymbolKey(symbol: string): string {
  return String(symbol ?? '')
    .trim()
    .toUpperCase();
}

/**
 * Нормализует строку фильтра (> 0 или пусто).
 */
export function normalizeClusterChartTwapMinVolumePerMinInput(raw: unknown): string {
  if (raw == null) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  const n = Number(trimmed.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? trimmed : '';
}

/**
 * Парсит порог объёма в минуту (0 — без фильтра).
 */
export function parseClusterChartTwapMinVolumePerMin(input: string): number {
  const n = Number(String(input ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Объём TWAP в минуту: клип × (60с / период).
 * 611 лот каждые 1.1с → ≈33 327 лот/мин.
 */
export function resolveClusterChartTwapVolumePerMin(pattern: Pick<MoexAlgoPattern, 'volume' | 'intervalMs'>): number {
  const volume = Number(pattern.volume);
  const intervalMs = Number(pattern.intervalMs);
  if (!(volume > 0) || !(intervalMs > 0)) return 0;
  return volume * (60_000 / intervalMs);
}

/**
 * Проходит ли TWAP фильтр «мин. объём в минуту».
 * Порог ≤ 0 — все проходят.
 */
export function clusterChartTwapPassesVolumePerMinFilter(
  pattern: Pick<MoexAlgoPattern, 'volume' | 'intervalMs'>,
  minVolumePerMin: number,
): boolean {
  if (!(minVolumePerMin > 0)) return true;
  return resolveClusterChartTwapVolumePerMin(pattern) >= minVolumePerMin;
}

/**
 * Читает карту фильтров по тикерам.
 */
export function readClusterChartTwapMinVolumePerMinBySymbol(): ClusterChartTwapMinVolumePerMinBySymbol {
  try {
    const raw = localStorage.getItem(BY_SYMBOL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: ClusterChartTwapMinVolumePerMinBySymbol = {};
    for (const [symbol, value] of Object.entries(parsed as Record<string, unknown>)) {
      const key = normalizeSymbolKey(symbol);
      if (!key) continue;
      const normalized = normalizeClusterChartTwapMinVolumePerMinInput(value);
      if (normalized) result[key] = normalized;
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Пишет карту фильтров по тикерам.
 */
export function writeClusterChartTwapMinVolumePerMinBySymbol(
  map: ClusterChartTwapMinVolumePerMinBySymbol,
): void {
  try {
    const cleaned: ClusterChartTwapMinVolumePerMinBySymbol = {};
    for (const [symbol, value] of Object.entries(map)) {
      const key = normalizeSymbolKey(symbol);
      if (!key) continue;
      const normalized = normalizeClusterChartTwapMinVolumePerMinInput(value);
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
 * Читает фильтр для конкретного тикера.
 */
export function readClusterChartTwapMinVolumePerMinForSymbol(symbol: string): string {
  const key = normalizeSymbolKey(symbol);
  if (!key) return '';
  const map = readClusterChartTwapMinVolumePerMinBySymbol();
  return map[key] ?? '';
}

/**
 * Обновляет фильтр одного тикера и сохраняет.
 */
export function writeClusterChartTwapMinVolumePerMinForSymbol(
  symbol: string,
  input: string,
): ClusterChartTwapMinVolumePerMinBySymbol {
  const key = normalizeSymbolKey(symbol);
  const map = { ...readClusterChartTwapMinVolumePerMinBySymbol() };
  if (!key) {
    writeClusterChartTwapMinVolumePerMinBySymbol(map);
    return map;
  }
  const normalized = normalizeClusterChartTwapMinVolumePerMinInput(input);
  if (normalized) {
    map[key] = normalized;
  } else {
    delete map[key];
  }
  writeClusterChartTwapMinVolumePerMinBySymbol(map);
  return map;
}
