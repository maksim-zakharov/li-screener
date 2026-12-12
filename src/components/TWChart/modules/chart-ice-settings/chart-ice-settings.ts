// @ts-nocheck
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import {
  chartTickerSupportsIce,
  CHART_ICE_BACKEND_SYMBOL,
  CHART_ICE_BACKEND_SYMBOLS,
  DEFAULT_CHART_ICE_MIN_VOLUME_SI,
  resolveChartIceBareSymbol,
  SERVER_ICE_MIN_NOTIONAL_STOCK_RUB,
  SERVER_ICE_MIN_VOLUME_CNY,
  SERVER_ICE_MIN_VOLUME_SI,
  serverIceMinVolume,
  usesStockNotionalRUB,
} from '../chart-ice-constants/chart-ice-constants';
import { normalizeRoundLevelsTickerKey } from '../../../round-levels-settings';

export {
  chartTickerSupportsIce,
  CHART_ICE_BACKEND_SYMBOL,
  CHART_ICE_BACKEND_SYMBOLS,
  DEFAULT_CHART_ICE_MIN_VOLUME_SI,
  resolveChartIceBareSymbol,
  SERVER_ICE_MIN_NOTIONAL_STOCK_RUB,
  SERVER_ICE_MIN_VOLUME_CNY,
  SERVER_ICE_MIN_VOLUME_SI,
  serverIceMinVolume,
  usesStockNotionalRUB,
};

/** Высота зоны от плотности в пунктах инструмента. */
export const DEFAULT_CHART_ICE_ZONE_POINTS = 10;

/** Верхняя граница поля «пунктов от плотности». */
export const MAX_CHART_ICE_ZONE_POINTS = 500;

/** Рендер ice: TV shapes или pane canvas. */
export type ChartIceRenderMode = 'tv' | 'canvas';

/**
 * Пункты зоны ice: целое ≥ 1, иначе дефолт 10.
 */
export function resolveChartIceZonePoints(points: number | null | undefined): number {
  if (points == null || !Number.isFinite(points)) return DEFAULT_CHART_ICE_ZONE_POINTS;
  const floored = Math.floor(points);
  if (floored < 1) return DEFAULT_CHART_ICE_ZONE_POINTS;
  return Math.min(floored, MAX_CHART_ICE_ZONE_POINTS);
}

/**
 * Нормализует режим рендера ice.
 */
export function sanitizeChartIceRenderMode(
  raw: unknown,
  fallback: ChartIceRenderMode = 'tv',
): ChartIceRenderMode {
  return raw === 'canvas' ? 'canvas' : raw === 'tv' ? 'tv' : fallback;
}

/** Настройки отображения ice для одного тикера. */
export interface ChartIceSetting {
  /** Рисовать ice на графике. */
  enabled: boolean;
  /** Мин. объём на фронте (лоты), ≥ серверного порога тикера. */
  minVolume: number;
  /** Высота зоны в пунктах (шаг цены × это число). По умолчанию 10. */
  zonePoints: number;
  /**
   * tv — trend_line + rectangle TradingView; canvas — линии и зоны на pane (быстрее).
   */
  renderMode: ChartIceRenderMode;
}

interface ChartIceSettingsStore {
  /** Ключ — нормализованный тикер. */
  byTicker: Record<string, ChartIceSetting>;
  /** Частичное обновление. */
  patchIceSetting: (ticker: string, patch: Partial<ChartIceSetting>) => void;
}

const STORAGE_KEY = 'twChartIceSettings';

/** Дефолт: выкл., порог SI 1000, TV shapes. */
export const DEFAULT_CHART_ICE_SETTING: ChartIceSetting = {
  enabled: false,
  minVolume: DEFAULT_CHART_ICE_MIN_VOLUME_SI,
  zonePoints: DEFAULT_CHART_ICE_ZONE_POINTS,
  renderMode: 'tv',
};

/**
 * Ключ тикера для ice.
 */
export function normalizeChartIceTickerKey(ticker: string): string {
  return normalizeRoundLevelsTickerKey(ticker);
}

/**
 * Нормализует запись.
 * @param serverFloor — нижняя граница (серверный порог тикера); дефолт фильтра выше не задирает сохранённые значения.
 */
export function sanitizeChartIceSetting(
  raw: Partial<ChartIceSetting> | null | undefined,
  fallback: ChartIceSetting = DEFAULT_CHART_ICE_SETTING,
  serverFloor: number = SERVER_ICE_MIN_VOLUME_SI,
): ChartIceSetting {
  const minVolumeRaw =
    typeof raw?.minVolume === 'number' && Number.isFinite(raw.minVolume)
      ? raw.minVolume
      : fallback.minVolume;
  const floor = Number.isFinite(serverFloor) && serverFloor > 0 ? Math.floor(serverFloor) : SERVER_ICE_MIN_VOLUME_SI;
  return {
    enabled: raw?.enabled === true,
    minVolume: Math.max(floor, Math.floor(minVolumeRaw)),
    zonePoints: resolveChartIceZonePoints(
      typeof raw?.zonePoints === 'number' ? raw.zonePoints : fallback.zonePoints,
    ),
    renderMode: sanitizeChartIceRenderMode(raw?.renderMode, fallback.renderMode),
  };
}

/**
 * Дефолт настроек ice с порогом под тикер (SI/фьючи ≥ 1000 лотов, акции ≥ 5 млн ₽, CNY — серверный).
 */
export function defaultChartIceSettingForTicker(ticker: string): ChartIceSetting {
  const serverFloor = serverIceMinVolume(ticker);
  return {
    enabled: false,
    minVolume: usesStockNotionalRUB(ticker)
      ? serverFloor
      : Math.max(serverFloor, DEFAULT_CHART_ICE_MIN_VOLUME_SI),
    zonePoints: DEFAULT_CHART_ICE_ZONE_POINTS,
    renderMode: DEFAULT_CHART_ICE_SETTING.renderMode,
  };
}

/**
 * Настройки ice для тикера.
 */
export function getChartIceSetting(
  byTicker: Readonly<Record<string, ChartIceSetting>>,
  ticker: string,
): ChartIceSetting {
  const key = normalizeChartIceTickerKey(ticker);
  const fallback = defaultChartIceSettingForTicker(ticker);
  const serverFloor = serverIceMinVolume(ticker);
  if (!key) return fallback;
  const direct = byTicker[key];
  if (direct) return sanitizeChartIceSetting(direct, fallback, serverFloor);
  const legacy = Object.entries(byTicker).find(
    ([stored]) => normalizeChartIceTickerKey(stored) === key,
  );
  return legacy ? sanitizeChartIceSetting(legacy[1], fallback, serverFloor) : fallback;
}

/**
 * Галочка вкл. и порог > 0.
 */
export function isChartIceSettingActive(setting: ChartIceSetting): boolean {
  return setting.enabled === true && Number.isFinite(setting.minVolume) && setting.minVolume > 0;
}

/**
 * Store: ice по тикеру.
 */
export const useChartIceSettingsStore = create<ChartIceSettingsStore>()(
  persist(
    (set, get) => ({
      byTicker: {},
      patchIceSetting: (ticker, patch) => {
        const key = normalizeChartIceTickerKey(ticker);
        if (!key) return;
        const prev = getChartIceSetting(get().byTicker, key);
        set({
          byTicker: {
            ...get().byTicker,
            [key]: sanitizeChartIceSetting(
              { ...prev, ...patch },
              defaultChartIceSettingForTicker(key),
              serverIceMinVolume(key),
            ),
          },
        });
      },
    }),
    {
      name: STORAGE_KEY,
      partialize: (state) => ({ byTicker: state.byTicker }),
      merge: (persisted, current) => {
        const partial = (persisted ?? {}) as { byTicker?: Record<string, ChartIceSetting> };
        const byTicker: Record<string, ChartIceSetting> = {};
        for (const [rawKey, value] of Object.entries(partial.byTicker ?? {})) {
          const key = normalizeChartIceTickerKey(rawKey);
          if (!key) continue;
          byTicker[key] = sanitizeChartIceSetting(
            value,
            defaultChartIceSettingForTicker(key),
            serverIceMinVolume(key),
          );
        }
        return { ...current, byTicker };
      },
    },
  ),
);
