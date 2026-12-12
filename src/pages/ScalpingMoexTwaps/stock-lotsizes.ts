// @ts-nocheck
import { buildForexAlorGatewayBase } from '../../utils';
import { resolveChartIceBareSymbol } from '../../components/TWChart/modules/chart-ice-constants/chart-ice-constants';

/** Карта lotsize акций (штук в 1 лоте), с alor-server `/alor/stock-lotsizes`. */
let lotSizeBySymbol: Record<string, number> = {};
let loadPromise: Promise<void> | null = null;

/**
 * Лотность тикера; неизвестный → 1.
 */
export function stockLotSize(ticker: string | null | undefined): number {
  const bare = resolveChartIceBareSymbol(ticker) ?? String(ticker ?? '').trim().toUpperCase();
  if (!bare) return 1;
  const lot = lotSizeBySymbol[bare];
  return Number.isFinite(lot) && lot > 0 ? lot : 1;
}

/**
 * Подмена карты (тесты).
 */
export function setStockLotSizesForTests(map: Record<string, number>): void {
  lotSizeBySymbol = { ...map };
}

/**
 * Один раз тянет lotsize с gateway (кэш в памяти).
 */
export function ensureStockLotsizesLoaded(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const url = `${buildForexAlorGatewayBase()}/alor/stock-lotsizes`;
      const res = await fetch(url);
      if (!res.ok) return;
      const data = (await res.json()) as unknown;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const next: Record<string, number> = {};
      for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
        const num = typeof value === 'number' ? value : Number(value);
        if (Number.isFinite(num) && num > 0) {
          next[String(key).trim().toUpperCase()] = num;
        }
      }
      lotSizeBySymbol = next;
    } catch {
      // fallback lotsize=1
    }
  })();
  return loadPromise;
}
