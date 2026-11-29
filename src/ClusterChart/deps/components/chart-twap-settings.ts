import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import {
  DEFAULT_LARGEST_SIZE_GROUP_HEIGHT_PRICE,
  DEFAULT_LARGEST_SIZE_GROUP_WIDTH_SEC,
  sanitizeLargestSizeGroupHeightPrice,
  sanitizeLargestSizeGroupWidthSec,
} from './chart-large-size-zones';
import { normalizeRoundLevelsTickerKey } from './round-levels-settings';

/** Рендер TWAP-точек: TV bar marks или один pane canvas. */
export type ChartTwapRenderMode = 'tv' | 'canvas';

/** Настройки TWAP для одного тикера / спреда. */
export interface ChartTwapTickerSetting {
  /**
   * Показывать TWAP на графике: плашки live + точки клипов (отфильтрованные, в т.ч. неактивные).
   */
  enabled: boolean;
  /**
   * tv — DataFeed.getMarks (точки); canvas — единый pane-слой (быстрее при многих клипах).
   */
  renderMode: ChartTwapRenderMode;
  /** Показывать крупные сделки (sizes с TWAP-бэкенда) как L/S на графике. */
  showLargeTrades: boolean;
  /**
   * Мин. объём size (лоты) для маркеров L/S на графике.
   * 0 — без доп. фильтра (остаётся серверный порог).
   */
  largeTradesMinVolume: number;
  /**
   * Группировать фиолетовые («крупнейшие», ≥2× порога) sizes в зоны.
   * Ask → сопротивление, bid → поддержка.
   */
  groupLargestSizes: boolean;
  /** Окно группировки по времени, сек. */
  largestSizeGroupWidthSec: number;
  /** Окно группировки по цене (абсолютная цена инструмента). */
  largestSizeGroupHeightPrice: number;
}

interface ChartTwapSettingsStore {
  /** Ключ — нормализованный тикер. */
  byTicker: Record<string, ChartTwapTickerSetting>;
  /** Частичное обновление TWAP тикера. */
  patchTwapSetting: (ticker: string, patch: Partial<ChartTwapTickerSetting>) => void;
}

const STORAGE_KEY = 'twChartTwapSettings';

/**
 * Нормализует режим рендера TWAP-точек.
 */
export function sanitizeChartTwapRenderMode(
  raw: unknown,
  fallback: ChartTwapRenderMode = 'tv',
): ChartTwapRenderMode {
  return raw === 'canvas' ? 'canvas' : raw === 'tv' ? 'tv' : fallback;
}

/** Значение по умолчанию (выключено). */
export const DEFAULT_CHART_TWAP_TICKER_SETTING: ChartTwapTickerSetting = {
  enabled: false,
  renderMode: 'tv',
  showLargeTrades: false,
  largeTradesMinVolume: 0,
  groupLargestSizes: false,
  largestSizeGroupWidthSec: DEFAULT_LARGEST_SIZE_GROUP_WIDTH_SEC,
  largestSizeGroupHeightPrice: DEFAULT_LARGEST_SIZE_GROUP_HEIGHT_PRICE,
};

/**
 * Канонический ключ тикера для TWAP (как у ATR / круглых уровней).
 */
export function normalizeChartTwapTickerKey(ticker: string): string {
  return normalizeRoundLevelsTickerKey(ticker);
}

/**
 * Нормализует мин. объём крупных сделок (≥ 0, целое).
 */
export function sanitizeLargeTradesMinVolume(raw: unknown, fallback = 0): number {
  const n =
    typeof raw === 'number' && Number.isFinite(raw)
      ? raw
      : typeof raw === 'string' && raw.trim() !== ''
        ? Number(raw.replace(',', '.'))
        : fallback;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

/**
 * Нормализует запись; флаги только при явном true.
 */
export function sanitizeChartTwapTickerSetting(
  raw: Partial<ChartTwapTickerSetting> | null | undefined,
): ChartTwapTickerSetting {
  return {
    enabled: raw?.enabled === true,
    renderMode: sanitizeChartTwapRenderMode(
      raw?.renderMode,
      DEFAULT_CHART_TWAP_TICKER_SETTING.renderMode,
    ),
    showLargeTrades: raw?.showLargeTrades === true,
    largeTradesMinVolume: sanitizeLargeTradesMinVolume(
      raw?.largeTradesMinVolume,
      DEFAULT_CHART_TWAP_TICKER_SETTING.largeTradesMinVolume,
    ),
    groupLargestSizes: raw?.groupLargestSizes === true,
    largestSizeGroupWidthSec: sanitizeLargestSizeGroupWidthSec(
      raw?.largestSizeGroupWidthSec,
      DEFAULT_CHART_TWAP_TICKER_SETTING.largestSizeGroupWidthSec,
    ),
    largestSizeGroupHeightPrice: sanitizeLargestSizeGroupHeightPrice(
      raw?.largestSizeGroupHeightPrice,
      DEFAULT_CHART_TWAP_TICKER_SETTING.largestSizeGroupHeightPrice,
    ),
  };
}

/**
 * Настройки TWAP для тикера; без записи — дефолт (выкл.).
 */
export function getChartTwapTickerSetting(
  byTicker: Readonly<Record<string, ChartTwapTickerSetting>>,
  ticker: string,
): ChartTwapTickerSetting {
  const key = normalizeChartTwapTickerKey(ticker);
  if (!key) {
    return DEFAULT_CHART_TWAP_TICKER_SETTING;
  }
  const direct = byTicker[key];
  if (direct) {
    return sanitizeChartTwapTickerSetting(direct);
  }
  const legacyEntry = Object.entries(byTicker).find(
    ([storedKey]) => normalizeChartTwapTickerKey(storedKey) === key,
  );
  return legacyEntry
    ? sanitizeChartTwapTickerSetting(legacyEntry[1])
    : DEFAULT_CHART_TWAP_TICKER_SETTING;
}

/**
 * Store: TWAP по тикеру (плюс → «Отображение»).
 */
export const useChartTwapSettingsStore = create<ChartTwapSettingsStore>()(
  persist(
    (set, get) => ({
      byTicker: {},

      patchTwapSetting: (ticker, patch) => {
        const key = normalizeChartTwapTickerKey(ticker);
        if (!key) return;
        const prev = getChartTwapTickerSetting(get().byTicker, key);
        set({
          byTicker: {
            ...get().byTicker,
            [key]: sanitizeChartTwapTickerSetting({ ...prev, ...patch }),
          },
        });
      },
    }),
    {
      name: STORAGE_KEY,
      partialize: (state) => ({ byTicker: state.byTicker }),
      merge: (persisted, current) => {
        const partial = (persisted ?? {}) as { byTicker?: Record<string, ChartTwapTickerSetting> };
        const byTicker: Record<string, ChartTwapTickerSetting> = {};
        for (const [rawKey, value] of Object.entries(partial.byTicker ?? {})) {
          const key = normalizeChartTwapTickerKey(rawKey);
          if (!key) continue;
          byTicker[key] = sanitizeChartTwapTickerSetting(value);
        }
        return { ...current, byTicker };
      },
    },
  ),
);
