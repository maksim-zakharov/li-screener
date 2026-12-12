// @ts-nocheck
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { resolveChartIceBareSymbol } from '../chart-ice-constants/chart-ice-constants';
import { normalizeRoundLevelsTickerKey } from '../../../round-levels-settings';

/** Тикеры бэкенда групп плотностей (паритет densityzone.TrackedSpecs). */
export const CHART_DENSITY_ZONE_BACKEND_SYMBOLS = [
  'SI-12.26',
  'CNY-12.26',
  'CNYRUBF',
  'USDRUBF',
] as const;

/** @deprecated используйте CHART_DENSITY_ZONE_BACKEND_SYMBOLS */
export const CHART_DENSITY_ZONE_BACKEND_SYMBOL = CHART_DENSITY_ZONE_BACKEND_SYMBOLS[0];

/** Серверный порог суммы группы SI, лоты. */
export const SERVER_DENSITY_ZONE_MIN_VOLUME_SI = 500;

/** Серверный порог CNY-12.26 / CNYRUBF, лоты. */
export const SERVER_DENSITY_ZONE_MIN_VOLUME_CNY = 20_000;

/** Серверный порог USDRUBF, лоты. */
export const SERVER_DENSITY_ZONE_MIN_VOLUME_USDRUBF = 5_000;

/**
 * @deprecated используйте serverDensityZoneMinVolume(ticker)
 * Оставлен как SI-порог для старых импортов.
 */
export const SERVER_DENSITY_ZONE_MIN_VOLUME = SERVER_DENSITY_ZONE_MIN_VOLUME_SI;

/**
 * Дефолт фильтра на графике для SI (выше серверного): меньше оверлеев → меньше лагов.
 */
export const DEFAULT_CHART_DENSITY_ZONE_MIN_VOLUME = 2000;

/** Число пунктов окна группы на сервере. */
export const DENSITY_ZONE_RANGE_POINTS = 30;

/** Рендер зон: TV shapes или один canvas path. */
export type ChartDensityZoneRenderMode = 'tv' | 'canvas';

/** Настройки отображения групп плотностей для одного тикера. */
export interface ChartDensityZoneSetting {
  /** Рисовать группы на графике. */
  enabled: boolean;
  /** Мин. сумма объёма группы на фронте (лоты), ≥ серверного порога. */
  minVolume: number;
  /**
   * Обрезать зону по контуру свечей (ступеньки).
   * false — классический прямоугольник [minPrice; maxPrice].
   */
  stairClip: boolean;
  /**
   * tv — rectangle shapes TradingView; canvas — один path на зону (быстрее при stair).
   */
  renderMode: ChartDensityZoneRenderMode;
}

interface ChartDensityZoneSettingsStore {
  /** Ключ — нормализованный тикер. */
  byTicker: Record<string, ChartDensityZoneSetting>;
  /** Частичное обновление. */
  patchDensityZoneSetting: (ticker: string, patch: Partial<ChartDensityZoneSetting>) => void;
}

const STORAGE_KEY = 'twChartDensityZoneSettings';

const BACKEND_SET = new Set<string>(CHART_DENSITY_ZONE_BACKEND_SYMBOLS);

/**
 * Нормализует режим рендера.
 */
export function sanitizeChartDensityZoneRenderMode(
  raw: unknown,
  fallback: ChartDensityZoneRenderMode = 'canvas',
): ChartDensityZoneRenderMode {
  return raw === 'tv' ? 'tv' : raw === 'canvas' ? 'canvas' : fallback;
}

/** Дефолт SI: выкл., порог 2000, stair-clip вкл., canvas. */
export const DEFAULT_CHART_DENSITY_ZONE_SETTING: ChartDensityZoneSetting = {
  enabled: false,
  minVolume: DEFAULT_CHART_DENSITY_ZONE_MIN_VOLUME,
  stairClip: true,
  renderMode: 'canvas',
};

/**
 * Ключ тикера для групп плотностей.
 */
export function normalizeChartDensityZoneTickerKey(ticker: string): string {
  return normalizeRoundLevelsTickerKey(ticker);
}

/**
 * Серверный порог группы / стены по тикеру.
 */
export function serverDensityZoneMinVolume(ticker: string | null | undefined): number {
  const bare = resolveChartIceBareSymbol(ticker) ?? String(ticker ?? '').trim().toUpperCase();
  if (bare === 'USDRUBF') return SERVER_DENSITY_ZONE_MIN_VOLUME_USDRUBF;
  if (bare === 'CNYRUBF' || bare.startsWith('CNY-') || bare.startsWith('CNY')) {
    return SERVER_DENSITY_ZONE_MIN_VOLUME_CNY;
  }
  return SERVER_DENSITY_ZONE_MIN_VOLUME_SI;
}

/**
 * Minstep тикера для окна 30 пунктов (паритет бэкенда).
 */
export function densityZonePointSize(ticker: string | null | undefined): number {
  const bare = resolveChartIceBareSymbol(ticker) ?? String(ticker ?? '').trim().toUpperCase();
  if (bare === 'USDRUBF') return 0.0025;
  if (bare === 'CNYRUBF' || bare.startsWith('CNY-') || bare.startsWith('CNY')) return 0.001;
  return 1;
}

/**
 * Макс. зазор склейки соседних зон в цене (= 30 × minstep).
 */
export function densityZoneMergeGapPrice(ticker: string | null | undefined): number {
  return DENSITY_ZONE_RANGE_POINTS * densityZonePointSize(ticker);
}

/**
 * Отступ stair-clip от high/low свечи (= 1 minstep).
 * Для SI это 1 ₽; для CNY 0.001 — иначе tick=1 съедает зону шириной 0.03.
 */
export function densityZoneStairTick(ticker: string | null | undefined): number {
  return densityZonePointSize(ticker);
}

/**
 * Полувысота бара гистограммы (= 0.45 × minstep, как SI 0.45 при step=1).
 */
export function densityZoneBarHalfTick(ticker: string | null | undefined): number {
  return densityZonePointSize(ticker) * 0.45;
}

/**
 * Тикер поддерживает серверные группы плотностей.
 */
export function chartTickerSupportsDensityZones(ticker: string | null | undefined): boolean {
  const bare = resolveChartIceBareSymbol(ticker);
  return bare != null && BACKEND_SET.has(bare);
}

/**
 * Дефолт настроек с порогом под тикер.
 */
export function defaultChartDensityZoneSettingForTicker(ticker: string): ChartDensityZoneSetting {
  const serverFloor = serverDensityZoneMinVolume(ticker);
  const bare = resolveChartIceBareSymbol(ticker);
  const minVolume =
    bare === 'SI-12.26'
      ? Math.max(serverFloor, DEFAULT_CHART_DENSITY_ZONE_MIN_VOLUME)
      : serverFloor;
  return {
    enabled: false,
    minVolume,
    stairClip: true,
    renderMode: 'canvas',
  };
}

/**
 * Нормализует запись.
 */
export function sanitizeChartDensityZoneSetting(
  raw: Partial<ChartDensityZoneSetting> | null | undefined,
  fallback: ChartDensityZoneSetting = DEFAULT_CHART_DENSITY_ZONE_SETTING,
  serverFloor: number = SERVER_DENSITY_ZONE_MIN_VOLUME_SI,
): ChartDensityZoneSetting {
  const minVolumeRaw =
    typeof raw?.minVolume === 'number' && Number.isFinite(raw.minVolume)
      ? raw.minVolume
      : fallback.minVolume;
  const floor =
    Number.isFinite(serverFloor) && serverFloor > 0
      ? Math.floor(serverFloor)
      : SERVER_DENSITY_ZONE_MIN_VOLUME_SI;
  return {
    enabled: raw?.enabled === true ? true : fallback.enabled === true,
    minVolume: Math.max(floor, Math.floor(minVolumeRaw)),
    stairClip:
      typeof raw?.stairClip === 'boolean' ? raw.stairClip : fallback.stairClip === true,
    renderMode: sanitizeChartDensityZoneRenderMode(raw?.renderMode, fallback.renderMode),
  };
}

/**
 * Настройки групп плотностей для тикера.
 */
export function getChartDensityZoneSetting(
  byTicker: Readonly<Record<string, ChartDensityZoneSetting>>,
  ticker: string,
): ChartDensityZoneSetting {
  const key = normalizeChartDensityZoneTickerKey(ticker);
  if (!key) return DEFAULT_CHART_DENSITY_ZONE_SETTING;
  const fallback = defaultChartDensityZoneSettingForTicker(ticker);
  const serverFloor = serverDensityZoneMinVolume(ticker);
  const direct = byTicker[key];
  if (direct) return sanitizeChartDensityZoneSetting(direct, fallback, serverFloor);
  const legacy = Object.entries(byTicker).find(
    ([stored]) => normalizeChartDensityZoneTickerKey(stored) === key,
  );
  return legacy
    ? sanitizeChartDensityZoneSetting(legacy[1], fallback, serverFloor)
    : fallback;
}

/**
 * Галочка вкл. и порог > 0.
 */
export function isChartDensityZoneSettingActive(setting: ChartDensityZoneSetting): boolean {
  return setting.enabled === true && Number.isFinite(setting.minVolume) && setting.minVolume > 0;
}

/**
 * Store: группы плотностей по тикеру.
 */
export const useChartDensityZoneSettingsStore = create<ChartDensityZoneSettingsStore>()(
  persist(
    (set, get) => ({
      byTicker: {},
      patchDensityZoneSetting: (ticker, patch) => {
        const key = normalizeChartDensityZoneTickerKey(ticker);
        if (!key) return;
        const prev = getChartDensityZoneSetting(get().byTicker, key);
        const serverFloor = serverDensityZoneMinVolume(key);
        set({
          byTicker: {
            ...get().byTicker,
            [key]: sanitizeChartDensityZoneSetting(
              { ...prev, ...patch },
              defaultChartDensityZoneSettingForTicker(key),
              serverFloor,
            ),
          },
        });
      },
    }),
    {
      name: STORAGE_KEY,
      partialize: (state) => ({ byTicker: state.byTicker }),
      merge: (persisted, current) => {
        const partial = (persisted ?? {}) as { byTicker?: Record<string, ChartDensityZoneSetting> };
        const byTicker: Record<string, ChartDensityZoneSetting> = {};
        for (const [rawKey, value] of Object.entries(partial.byTicker ?? {})) {
          const key = normalizeChartDensityZoneTickerKey(rawKey);
          if (!key) continue;
          byTicker[key] = sanitizeChartDensityZoneSetting(
            value,
            defaultChartDensityZoneSettingForTicker(key),
            serverDensityZoneMinVolume(key),
          );
        }
        return { ...current, byTicker };
      },
    },
  ),
);
