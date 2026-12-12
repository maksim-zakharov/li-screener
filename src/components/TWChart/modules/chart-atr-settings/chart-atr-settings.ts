// @ts-nocheck
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import {
  DEFAULT_CHART_ATR_PERIOD,
  DEFAULT_CHART_ATR_RESOLUTION,
  isChartAtrResolution,
  normalizeChartAtrPeriod,
  type ChartAtrResolution,
} from '../chart-atr/chart-atr';
import { normalizeRoundLevelsTickerKey } from '../../../round-levels-settings';

/** Настройки ATR для одного тикера / спреда. */
export interface ChartAtrTickerSetting {
  /** Показывать бейдж ATR на графике. */
  enabled: boolean;
  /** Таймфрейм баров для ATR. */
  resolution: ChartAtrResolution;
  /** Число баров периода ATR. */
  period: number;
}

interface ChartAtrSettingsStore {
  /** Ключ — нормализованный тикер (`LEG1/LEG2`, UPPERCASE). */
  byTicker: Record<string, ChartAtrTickerSetting>;
  /** Полная запись ATR для тикера. */
  setAtrSetting: (ticker: string, next: ChartAtrTickerSetting) => void;
  /** Частичное обновление ATR тикера. */
  patchAtrSetting: (ticker: string, patch: Partial<ChartAtrTickerSetting>) => void;
}

const STORAGE_KEY = 'twChartAtrSettings';

/** Значение по умолчанию (выключено). */
export const DEFAULT_CHART_ATR_TICKER_SETTING: ChartAtrTickerSetting = {
  enabled: false,
  resolution: DEFAULT_CHART_ATR_RESOLUTION,
  period: DEFAULT_CHART_ATR_PERIOD,
};

/**
 * Канонический ключ тикера для ATR (тот же, что у круглых уровней).
 */
export function normalizeChartAtrTickerKey(ticker: string): string {
  return normalizeRoundLevelsTickerKey(ticker);
}

/**
 * Нормализует resolution/period; enabled только при явном true.
 */
export function sanitizeChartAtrTickerSetting(
  raw: Partial<ChartAtrTickerSetting> | null | undefined,
): ChartAtrTickerSetting {
  return {
    enabled: raw?.enabled === true,
    resolution: isChartAtrResolution(raw?.resolution)
      ? raw.resolution
      : DEFAULT_CHART_ATR_RESOLUTION,
    period: normalizeChartAtrPeriod(raw?.period ?? DEFAULT_CHART_ATR_PERIOD),
  };
}

/**
 * Настройки ATR для тикера; без записи — дефолт (выкл.).
 */
export function getChartAtrTickerSetting(
  byTicker: Readonly<Record<string, ChartAtrTickerSetting>>,
  ticker: string,
): ChartAtrTickerSetting {
  const key = normalizeChartAtrTickerKey(ticker);
  if (!key) {
    return DEFAULT_CHART_ATR_TICKER_SETTING;
  }
  const direct = byTicker[key];
  if (direct) {
    return sanitizeChartAtrTickerSetting(direct);
  }
  const legacyEntry = Object.entries(byTicker).find(
    ([storedKey]) => normalizeChartAtrTickerKey(storedKey) === key,
  );
  return legacyEntry
    ? sanitizeChartAtrTickerSetting(legacyEntry[1])
    : DEFAULT_CHART_ATR_TICKER_SETTING;
}

/**
 * Store: ATR по тикеру (плюс → «Отображение»).
 */
export const useChartAtrSettingsStore = create<ChartAtrSettingsStore>()(
  persist(
    (set, get) => ({
      byTicker: {},

      setAtrSetting: (ticker, next) => {
        const key = normalizeChartAtrTickerKey(ticker);
        if (!key) return;
        set({
          byTicker: {
            ...get().byTicker,
            [key]: sanitizeChartAtrTickerSetting(next),
          },
        });
      },

      patchAtrSetting: (ticker, patch) => {
        const key = normalizeChartAtrTickerKey(ticker);
        if (!key) return;
        const prev = getChartAtrTickerSetting(get().byTicker, key);
        set({
          byTicker: {
            ...get().byTicker,
            [key]: sanitizeChartAtrTickerSetting({ ...prev, ...patch }),
          },
        });
      },
    }),
    {
      name: STORAGE_KEY,
      partialize: (state) => ({ byTicker: state.byTicker }),
      merge: (persisted, current) => {
        const partial = (persisted ?? {}) as { byTicker?: Record<string, ChartAtrTickerSetting> };
        const byTicker: Record<string, ChartAtrTickerSetting> = {};
        for (const [key, value] of Object.entries(partial.byTicker ?? {})) {
          const normalized = normalizeChartAtrTickerKey(key);
          if (!normalized) continue;
          byTicker[normalized] = sanitizeChartAtrTickerSetting(value);
        }
        return { ...current, byTicker };
      },
    },
  ),
);
