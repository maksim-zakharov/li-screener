// @ts-nocheck
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import {
  type ChartTechAnalysisFlags,
  isAnyTechAnalysisEnabled,
} from '../chart-tech-analysis/chart-tech-analysis';
import { normalizeRoundLevelsTickerKey } from '../../../round-levels-settings';

interface ChartTechAnalysisSettingsStore {
  /** Ключ — нормализованный тикер (`LEG1/LEG2`, UPPERCASE). */
  byTicker: Record<string, ChartTechAnalysisFlags>;
  /**
   * Сид из старого глобального persist `twChartDisplaySettings`
   * (пока у тикера нет своей записи).
   */
  legacySeed: ChartTechAnalysisFlags | null;
  /** Полная запись теханализа для тикера. */
  setTechAnalysisSetting: (ticker: string, next: ChartTechAnalysisFlags) => void;
  /** Частичное обновление теханализа тикера. */
  patchTechAnalysisSetting: (ticker: string, patch: Partial<ChartTechAnalysisFlags>) => void;
}

const STORAGE_KEY = 'twChartTechAnalysisSettings';

/** Все галочки выкл. */
export const DEFAULT_CHART_TECH_ANALYSIS_FLAGS: ChartTechAnalysisFlags = {
  showTaDayTrendlines: false,
  showTaWeekTrendlines: false,
  showTaTrendlineFakeouts: false,
  showTaDayLevels: false,
  showTaWeekLevels: false,
  showTaSrLevels: false,
  showTaRegression: false,
};

/**
 * Канонический ключ тикера для теханализа (как у ATR / круглых уровней).
 */
export function normalizeChartTechAnalysisTickerKey(ticker: string): string {
  return normalizeRoundLevelsTickerKey(ticker);
}

/**
 * Нормализует флаги; каждый ключ только при явном true.
 */
export function sanitizeChartTechAnalysisFlags(
  raw: Partial<ChartTechAnalysisFlags> | null | undefined,
): ChartTechAnalysisFlags {
  return {
    showTaDayTrendlines: raw?.showTaDayTrendlines === true,
    showTaWeekTrendlines: raw?.showTaWeekTrendlines === true,
    showTaTrendlineFakeouts: raw?.showTaTrendlineFakeouts === true,
    showTaDayLevels: raw?.showTaDayLevels === true,
    showTaWeekLevels: raw?.showTaWeekLevels === true,
    showTaSrLevels: raw?.showTaSrLevels === true,
    showTaRegression: raw?.showTaRegression === true,
  };
}

/**
 * Читает старые глобальные флаги из `twChartDisplaySettings` (один раз при merge).
 */
export function readLegacyGlobalTechAnalysisSeed(): ChartTechAnalysisFlags | null {
  try {
    const raw = localStorage.getItem('twChartDisplaySettings');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      state?: Partial<ChartTechAnalysisFlags> & { showTrendlines?: boolean };
    };
    const state = parsed?.state ?? {};
    const hasNewKeys =
      typeof state.showTaDayTrendlines === 'boolean' ||
      typeof state.showTaWeekTrendlines === 'boolean' ||
      typeof state.showTaTrendlineFakeouts === 'boolean' ||
      typeof state.showTaDayLevels === 'boolean' ||
      typeof state.showTaWeekLevels === 'boolean' ||
      typeof state.showTaSrLevels === 'boolean' ||
      typeof state.showTaRegression === 'boolean';

    let flags: ChartTechAnalysisFlags;
    if (hasNewKeys) {
      flags = sanitizeChartTechAnalysisFlags(state);
    } else if (state.showTrendlines === true) {
      flags = {
        showTaDayTrendlines: true,
        showTaWeekTrendlines: true,
        showTaTrendlineFakeouts: false,
        showTaDayLevels: true,
        showTaWeekLevels: true,
        showTaSrLevels: true,
        showTaRegression: true,
      };
    } else {
      return null;
    }
    return isAnyTechAnalysisEnabled(flags) ? flags : null;
  } catch {
    return null;
  }
}

/**
 * Настройки теханализа для тикера; без записи — legacySeed или дефолт (выкл.).
 */
export function getChartTechAnalysisSetting(
  byTicker: Readonly<Record<string, ChartTechAnalysisFlags>>,
  ticker: string,
  legacySeed: ChartTechAnalysisFlags | null = null,
): ChartTechAnalysisFlags {
  const key = normalizeChartTechAnalysisTickerKey(ticker);
  if (!key) {
    return DEFAULT_CHART_TECH_ANALYSIS_FLAGS;
  }
  const direct = byTicker[key];
  if (direct) {
    return sanitizeChartTechAnalysisFlags(direct);
  }
  const legacyEntry = Object.entries(byTicker).find(
    ([storedKey]) => normalizeChartTechAnalysisTickerKey(storedKey) === key,
  );
  if (legacyEntry) {
    return sanitizeChartTechAnalysisFlags(legacyEntry[1]);
  }
  if (legacySeed && isAnyTechAnalysisEnabled(legacySeed)) {
    return sanitizeChartTechAnalysisFlags(legacySeed);
  }
  return DEFAULT_CHART_TECH_ANALYSIS_FLAGS;
}

/**
 * Store: теханализ по тикеру (плюс → «Отображение»).
 */
export const useChartTechAnalysisSettingsStore = create<ChartTechAnalysisSettingsStore>()(
  persist(
    (set, get) => ({
      byTicker: {},
      legacySeed: null,

      setTechAnalysisSetting: (ticker, next) => {
        const key = normalizeChartTechAnalysisTickerKey(ticker);
        if (!key) return;
        set({
          byTicker: {
            ...get().byTicker,
            [key]: sanitizeChartTechAnalysisFlags(next),
          },
        });
      },

      patchTechAnalysisSetting: (ticker, patch) => {
        const key = normalizeChartTechAnalysisTickerKey(ticker);
        if (!key) return;
        const prev = getChartTechAnalysisSetting(get().byTicker, key, get().legacySeed);
        set({
          byTicker: {
            ...get().byTicker,
            [key]: sanitizeChartTechAnalysisFlags({ ...prev, ...patch }),
          },
        });
      },
    }),
    {
      name: STORAGE_KEY,
      partialize: (state) => ({
        byTicker: state.byTicker,
        legacySeed: state.legacySeed,
      }),
      merge: (persisted, current) => {
        const partial = (persisted ?? {}) as {
          byTicker?: Record<string, ChartTechAnalysisFlags>;
          legacySeed?: ChartTechAnalysisFlags | null;
        };
        const byTicker: Record<string, ChartTechAnalysisFlags> = {};
        for (const [key, value] of Object.entries(partial.byTicker ?? {})) {
          const normalized = normalizeChartTechAnalysisTickerKey(key);
          if (!normalized) continue;
          byTicker[normalized] = sanitizeChartTechAnalysisFlags(value);
        }
        const persistedSeed =
          partial.legacySeed != null
            ? sanitizeChartTechAnalysisFlags(partial.legacySeed)
            : null;
        const legacySeed =
          persistedSeed && isAnyTechAnalysisEnabled(persistedSeed)
            ? persistedSeed
            : readLegacyGlobalTechAnalysisSeed();
        return { ...current, byTicker, legacySeed };
      },
    },
  ),
);
