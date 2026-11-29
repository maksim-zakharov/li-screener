import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Визуальный уровень цены (L) — без Telegram-алерта. */
export interface ScalpingVisualLevel {
  /** Тикер */
  ticker: string;
  /** Цена */
  price: number;
  /** Когда поставили, ms (дата в ленте принтов) */
  createdAtMs: number;
}

interface ScalpingVisualLevelsState {
  /** Все уровни */
  levels: ScalpingVisualLevel[];
  /** Уровни тикера */
  getLevels: (ticker: string) => ScalpingVisualLevel[];
  /** Цены уровней тикера */
  getLevelPrices: (ticker: string) => number[];
  /** Toggle уровня (повтор по цене снимает) */
  toggleLevel: (ticker: string, price: number, priceEps?: number) => boolean;
  /** Удалить все уровни тикера */
  clearTicker: (ticker: string) => void;
}

const EMPTY_LEVELS: ScalpingVisualLevel[] = [];
const EMPTY_PRICES: number[] = [];

/** Нормализация тикера для индекса. */
export function normalizeScalpingVisualLevelTicker(ticker: string): string {
  return ticker.trim().toUpperCase();
}

function pricesMatch(a: number, b: number, eps: number): boolean {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps;
}

function filterLevelsForTicker(
  levels: readonly ScalpingVisualLevel[],
  ticker: string,
): ScalpingVisualLevel[] {
  const key = normalizeScalpingVisualLevelTicker(ticker);
  if (!key) return EMPTY_LEVELS;
  const filtered = levels.filter(
    (level) => normalizeScalpingVisualLevelTicker(level.ticker) === key,
  );
  return filtered.length === 0 ? EMPTY_LEVELS : filtered;
}

/**
 * Persist-store горизонтальных уровней стакана/графика (горячая L).
 */
export const useScalpingVisualLevelsStore = create<ScalpingVisualLevelsState>()(
  persist(
    (set, get) => ({
      levels: [],
      getLevels: (ticker) => filterLevelsForTicker(get().levels, ticker),
      getLevelPrices: (ticker) => {
        const levels = filterLevelsForTicker(get().levels, ticker);
        if (levels === EMPTY_LEVELS) return EMPTY_PRICES;
        return levels.map((level) => level.price);
      },
      toggleLevel: (ticker, price, priceEps = 1e-9) => {
        const key = normalizeScalpingVisualLevelTicker(ticker);
        if (!key || !(price > 0) || !Number.isFinite(price)) return false;
        const current = get().levels;
        const existingIdx = current.findIndex(
          (level) =>
            normalizeScalpingVisualLevelTicker(level.ticker) === key &&
            pricesMatch(level.price, price, priceEps),
        );
        if (existingIdx >= 0) {
          set({ levels: current.filter((_, idx) => idx !== existingIdx) });
          return false;
        }
        set({
          levels: [
            ...current,
            { ticker: ticker.trim(), price, createdAtMs: Date.now() },
          ],
        });
        return true;
      },
      clearTicker: (ticker) => {
        const key = normalizeScalpingVisualLevelTicker(ticker);
        if (!key) return;
        set({
          levels: get().levels.filter(
            (level) => normalizeScalpingVisualLevelTicker(level.ticker) !== key,
          ),
        });
      },
    }),
    {
      name: 'scalping-visual-levels-v1',
      partialize: (state) => ({ levels: state.levels }),
      merge: (persisted, current) => ({
        ...current,
        ...migrateVisualLevelsState(persisted),
      }),
    },
  ),
);

/**
 * Визуальные уровни тикера (стабильная ссылка — без infinite re-render).
 */
export function useScalpingVisualLevels(ticker: string | undefined): readonly ScalpingVisualLevel[] {
  const levels = useScalpingVisualLevelsStore((state) => state.levels);
  return useMemo(() => {
    if (!ticker?.trim()) return EMPTY_LEVELS;
    return filterLevelsForTicker(levels, ticker);
  }, [levels, ticker]);
}

/**
 * Цены визуальных уровней тикера (стабильная ссылка — без infinite re-render).
 * Нельзя селектить `getLevelPrices` напрямую: каждый вызов даёт новый массив.
 */
export function useScalpingVisualLevelPrices(ticker: string | undefined): readonly number[] {
  const levels = useScalpingVisualLevels(ticker);
  return useMemo(() => {
    if (levels === EMPTY_LEVELS || levels.length === 0) return EMPTY_PRICES;
    return levels.map((level) => level.price);
  }, [levels]);
}

/**
 * Миграция persist: дописать createdAtMs старым уровням.
 */
function migrateVisualLevelsState(persisted: unknown): { levels: ScalpingVisualLevel[] } {
  const raw =
    persisted && typeof persisted === 'object' && Array.isArray((persisted as { levels?: unknown }).levels)
      ? ((persisted as { levels: unknown[] }).levels)
      : [];
  const now = Date.now();
  const levels: ScalpingVisualLevel[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Partial<ScalpingVisualLevel>;
    const ticker = typeof row.ticker === 'string' ? row.ticker.trim() : '';
    const price = typeof row.price === 'number' ? row.price : Number(row.price);
    if (!ticker || !(price > 0) || !Number.isFinite(price)) continue;
    const createdAtMs =
      typeof row.createdAtMs === 'number' && Number.isFinite(row.createdAtMs) && row.createdAtMs > 0
        ? row.createdAtMs
        : now;
    levels.push({ ticker, price, createdAtMs });
  }
  return { levels };
}

/** Imperative API для TWChart / canvas. */
export const scalpingVisualLevelsApi = {
  getLevels: (ticker: string) => useScalpingVisualLevelsStore.getState().getLevels(ticker),
  getLevelPrices: (ticker: string) =>
    useScalpingVisualLevelsStore.getState().getLevelPrices(ticker),
  toggleLevel: (ticker: string, price: number, priceEps?: number) =>
    useScalpingVisualLevelsStore.getState().toggleLevel(ticker, price, priceEps),
  subscribe: (listener: () => void) => useScalpingVisualLevelsStore.subscribe(listener),
};
