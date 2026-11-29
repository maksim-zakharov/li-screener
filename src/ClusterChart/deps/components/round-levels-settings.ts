import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Стиль линии TradingView: 0 solid, 1 dotted, 2 dashed. */
export type RoundLevelLineStyle = 0 | 1 | 2;

/** Толщина линии TradingView (1–4). */
export type RoundLevelLineWidth = 1 | 2 | 3 | 4;

/** Настройки круглых уровней для одного тикера / спреда. */
export interface RoundLevelsSetting {
  /** Рисовать круглые уровни на графике. */
  enabled: boolean;
  /** Шаг между уровнями (в единицах оси графика). */
  step: number;
  /** Число уровней вверх и вниз от якоря (ближайший круглый к текущей цене). */
  count: number;
  /** Цвет линии. */
  color: string;
  /** Стиль линии TradingView. */
  lineStyle: RoundLevelLineStyle;
  /** Толщина линии TradingView. */
  lineWidth: RoundLevelLineWidth;
}

interface RoundLevelsSettingsStore {
  /** Ключ — нормализованный тикер (`LEG1/LEG2`, UPPERCASE). */
  byTicker: Record<string, RoundLevelsSetting>;
  /** Полная запись настроек для тикера. */
  setRoundLevels: (ticker: string, next: RoundLevelsSetting) => void;
  /** Частичное обновление настроек тикера. */
  patchRoundLevels: (ticker: string, patch: Partial<RoundLevelsSetting>) => void;
}

const STORAGE_KEY = 'twRoundLevelsSettings';

/** Значение по умолчанию (выключено, пока пользователь не задаст шаг). */
export const DEFAULT_ROUND_LEVELS_SETTING: RoundLevelsSetting = {
  enabled: false,
  step: 1,
  count: 5,
  color: 'var(--tmp-94a3b8)',
  lineStyle: 2,
  lineWidth: 1,
};

/** Пресеты «уровней в каждую сторону» в UI. */
export const ROUND_LEVELS_COUNT_PRESETS = [1, 2, 3, 4, 5] as const;

/** Максимум уровней в каждую сторону (= последний пресет). */
export const ROUND_LEVELS_MAX_COUNT = ROUND_LEVELS_COUNT_PRESETS[ROUND_LEVELS_COUNT_PRESETS.length - 1];

/**
 * Канонический ключ тикера / спреда для map.
 * `MOEX:SI-12.26/MOEX:CNY-12.26` → `SI-12.26/CNY-12.26`.
 */
export function normalizeRoundLevelsTickerKey(ticker: string): string {
  return ticker
    .split('/')
    .map((part) => {
      const trimmed = part.trim();
      if (!trimmed) return '';
      const colon = trimmed.lastIndexOf(':');
      const symbol = colon >= 0 ? trimmed.slice(colon + 1).trim() : trimmed;
      return symbol.toUpperCase();
    })
    .filter(Boolean)
    .join('/');
}

/**
 * Дефолтный шаг круглых уровней по инструменту.
 * SI (~80k) → 250 (паритет с trendlineCont roundStep); иначе общий дефолт.
 */
export function resolveDefaultRoundLevelsStep(ticker: string): number {
  const key = normalizeRoundLevelsTickerKey(ticker);
  const leg = key.split('/')[0] ?? key;
  if (/^SI/i.test(leg)) {
    return 250;
  }
  return DEFAULT_ROUND_LEVELS_SETTING.step;
}

/**
 * Дефолт настроек для тикера (шаг зависит от инструмента).
 */
export function defaultRoundLevelsSettingForTicker(ticker: string): RoundLevelsSetting {
  return {
    ...DEFAULT_ROUND_LEVELS_SETTING,
    step: resolveDefaultRoundLevelsStep(ticker),
  };
}

/**
 * Настройки для тикера; без записи — дефолт (для SI шаг 200).
 * Ключи сравниваются case-insensitive (в т.ч. старый persist).
 */
export function getRoundLevelsSetting(
  byTicker: Readonly<Record<string, RoundLevelsSetting>>,
  ticker: string,
): RoundLevelsSetting {
  const key = normalizeRoundLevelsTickerKey(ticker);
  const fallback = defaultRoundLevelsSettingForTicker(ticker);
  if (!key) {
    return fallback;
  }
  const direct = byTicker[key];
  if (direct) {
    return sanitizeRoundLevelsSetting(direct, fallback);
  }
  const legacyEntry = Object.entries(byTicker).find(
    ([storedKey]) => normalizeRoundLevelsTickerKey(storedKey) === key,
  );
  return legacyEntry ? sanitizeRoundLevelsSetting(legacyEntry[1], fallback) : fallback;
}

/**
 * Нормализует числа и clamp count. Невалидный step → дефолт (рисование смотрит step > 0 + enabled).
 */
export function sanitizeRoundLevelsSetting(
  raw: Partial<RoundLevelsSetting> | null | undefined,
  fallback: RoundLevelsSetting = DEFAULT_ROUND_LEVELS_SETTING,
): RoundLevelsSetting {
  const step =
    typeof raw?.step === 'number' && Number.isFinite(raw.step) && raw.step > 0
      ? raw.step
      : fallback.step;
  const countRaw =
    typeof raw?.count === 'number' && Number.isFinite(raw.count)
      ? Math.floor(raw.count)
      : fallback.count;
  const count = Math.min(ROUND_LEVELS_MAX_COUNT, Math.max(1, countRaw));
  const lineStyleRaw = raw?.lineStyle;
  const lineStyle: RoundLevelLineStyle =
    lineStyleRaw === 0 || lineStyleRaw === 1 || lineStyleRaw === 2
      ? lineStyleRaw
      : fallback.lineStyle;
  const lineWidthRaw = raw?.lineWidth;
  const lineWidth: RoundLevelLineWidth =
    lineWidthRaw === 1 || lineWidthRaw === 2 || lineWidthRaw === 3 || lineWidthRaw === 4
      ? lineWidthRaw
      : fallback.lineWidth;
  const color =
    typeof raw?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color.trim())
      ? raw.color.trim()
      : fallback.color;
  return {
    enabled: raw?.enabled === true,
    step,
    count,
    color,
    lineStyle,
    lineWidth,
  };
}

/** Можно ли рисовать уровни по настройке. */
export function isRoundLevelsSettingActive(setting: RoundLevelsSetting): boolean {
  return setting.enabled === true && Number.isFinite(setting.step) && setting.step > 0 && setting.count >= 1;
}

/**
 * Store: круглые уровни по тикеру (плюс → «Отображение»).
 */
export const useRoundLevelsSettingsStore = create<RoundLevelsSettingsStore>()(
  persist(
    (set, get) => ({
      byTicker: {},

      setRoundLevels: (ticker, next) => {
        const key = normalizeRoundLevelsTickerKey(ticker);
        if (!key) return;
        set({
          byTicker: {
            ...get().byTicker,
            [key]: sanitizeRoundLevelsSetting(next),
          },
        });
      },

      patchRoundLevels: (ticker, patch) => {
        const key = normalizeRoundLevelsTickerKey(ticker);
        if (!key) return;
        const prev = getRoundLevelsSetting(get().byTicker, key);
        set({
          byTicker: {
            ...get().byTicker,
            [key]: sanitizeRoundLevelsSetting({ ...prev, ...patch }),
          },
        });
      },
    }),
    {
      name: STORAGE_KEY,
      partialize: (state) => ({ byTicker: state.byTicker }),
    },
  ),
);
