// @ts-nocheck
import { SCALPING_PRINT_AGGREGATE_MS } from '../Scalping/scalping-print-aggregate-ms';

/** Ключ localStorage настроек детекций по тикерам. */
export const MOEX_DETECTION_SETTINGS_STORAGE_KEY = 'moex-scalping-detection-settings-v1';

/** Мин. видимая часть айсберга по умолчанию (лоты; 0 — без порога). */
export const MOEX_DETECTION_DEFAULT_ICEBERG_MIN_VISIBLE = 0;

/** Мин. объём нового Айс V2 по умолчанию (лоты; как `ice.DefaultMinVolume` на бэке). */
export const MOEX_DETECTION_DEFAULT_ICE_V2_MIN_VOLUME = 100;

/** Мин. объём клипа алгоса по умолчанию (лоты; 0 — без порога). */
export const MOEX_DETECTION_DEFAULT_ALGO_MIN_VOLUME = 10;

/** Мин. длительность серии алгоса по умолчанию, сек (0 — без порога). */
export const MOEX_DETECTION_DEFAULT_ALGO_MIN_DURATION_SEC = 0;

/** Мин. объём плотности по умолчанию (лоты; 0 — детекция выкл.). */
export const MOEX_DETECTION_DEFAULT_DENSITY_MIN_VOLUME = 0;

/** Мин. объём крупной агрегированной сделки по умолчанию (лоты; 0 — выкл.). */
export const MOEX_DETECTION_DEFAULT_LARGE_TRADE_MIN_LOTS = 100;

/** Окно агрегации крупных сделок по умолчанию, ms (= лента). */
export const MOEX_DETECTION_DEFAULT_LARGE_TRADE_AGGREGATE_MS = SCALPING_PRINT_AGGREGATE_MS;

/** Шаг троттлинга Telegram-уведомлений, ms. */
export type MoexDetectionTelegramIntervalMs = 5_000 | 15_000 | 60_000 | 300_000;

/** Допустимые шаги уведомлений. */
export const MOEX_DETECTION_TELEGRAM_INTERVAL_OPTIONS: ReadonlyArray<{
  /** Интервал, ms */
  value: MoexDetectionTelegramIntervalMs;
  /** Подпись в UI */
  label: string;
}> = [
  { value: 5_000, label: '5 сек' },
  { value: 15_000, label: '15 сек' },
  { value: 60_000, label: '1 мин' },
  { value: 300_000, label: '5 мин' },
];

/** Шаг уведомлений по умолчанию (как раньше). */
export const MOEX_DETECTION_DEFAULT_TELEGRAM_INTERVAL_MS: MoexDetectionTelegramIntervalMs = 300_000;

/** Настройки детекций для конкретного тикера. */
export interface MoexDetectionTickerSettings {
  /** Мин. размер видимой «шапки» / refill (лоты) для айсберга */
  icebergMinVisible: number;
  /** Уведомлять в Telegram об айсбергах */
  icebergNotifyTelegram: boolean;
  /** Не чаще чем раз в N ms для айсбергов */
  icebergTelegramIntervalMs: MoexDetectionTelegramIntervalMs;
  /**
   * Мин. объём нового Айс V2 при появлении уровня (лоты).
   * Порог только на создание эпизода; 0 — как дефолт бэка (100).
   */
  iceV2MinVolume: number;
  /** Мин. объём клипа алгоса (лоты; 0 — без порога) */
  algoMinVolume: number;
  /** Мин. длительность серии алгоса, сек (last−start; 0 — без порога) */
  algoMinDurationSec: number;
  /** Уведомлять в Telegram об алгосах */
  algoNotifyTelegram: boolean;
  /** Не чаще чем раз в N ms для алгосов */
  algoTelegramIntervalMs: MoexDetectionTelegramIntervalMs;
  /** Мин. объём уровня плотности (лоты; 0 — детекция выкл.) */
  densityMinVolume: number;
  /** Уведомлять в Telegram о плотностях */
  densityNotifyTelegram: boolean;
  /** Не чаще чем раз в N ms для плотностей */
  densityTelegramIntervalMs: MoexDetectionTelegramIntervalMs;
  /**
   * Мин. объём агрегированной сделки ленты (лоты).
   * 0 — карточки «крупных» выкл.
   */
  largeTradeMinLots: number;
  /** Окно агрегации ленты для крупных сделок, ms */
  largeTradeAggregateMs: number;
}

/** Карта настроек: тикер → настройки. */
export type MoexDetectionSettingsMap = Record<string, MoexDetectionTickerSettings>;

/**
 * Дефолтные настройки детекций.
 */
export function defaultMoexDetectionTickerSettings(): MoexDetectionTickerSettings {
  return {
    icebergMinVisible: MOEX_DETECTION_DEFAULT_ICEBERG_MIN_VISIBLE,
    icebergNotifyTelegram: false,
    icebergTelegramIntervalMs: MOEX_DETECTION_DEFAULT_TELEGRAM_INTERVAL_MS,
    iceV2MinVolume: MOEX_DETECTION_DEFAULT_ICE_V2_MIN_VOLUME,
    algoMinVolume: MOEX_DETECTION_DEFAULT_ALGO_MIN_VOLUME,
    algoMinDurationSec: MOEX_DETECTION_DEFAULT_ALGO_MIN_DURATION_SEC,
    algoNotifyTelegram: false,
    algoTelegramIntervalMs: MOEX_DETECTION_DEFAULT_TELEGRAM_INTERVAL_MS,
    densityMinVolume: MOEX_DETECTION_DEFAULT_DENSITY_MIN_VOLUME,
    densityNotifyTelegram: false,
    densityTelegramIntervalMs: MOEX_DETECTION_DEFAULT_TELEGRAM_INTERVAL_MS,
    largeTradeMinLots: MOEX_DETECTION_DEFAULT_LARGE_TRADE_MIN_LOTS,
    largeTradeAggregateMs: MOEX_DETECTION_DEFAULT_LARGE_TRADE_AGGREGATE_MS,
  };
}

/**
 * Нормализует число ≥ min.
 */
export function normalizeMoexDetectionSettingNumber(
  raw: unknown,
  fallback: number,
  min: number = 0,
): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < min) return fallback;
  return n;
}

/**
 * Нормализует boolean-флаг настроек.
 */
export function normalizeMoexDetectionSettingBoolean(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw;
  return fallback;
}

/**
 * Нормализует шаг Telegram-уведомлений.
 */
export function normalizeMoexDetectionTelegramIntervalMs(
  raw: unknown,
  fallback: MoexDetectionTelegramIntervalMs = MOEX_DETECTION_DEFAULT_TELEGRAM_INTERVAL_MS,
): MoexDetectionTelegramIntervalMs {
  const n = typeof raw === 'number' ? raw : Number(raw);
  const found = MOEX_DETECTION_TELEGRAM_INTERVAL_OPTIONS.find((option) => option.value === n);
  return found ? found.value : fallback;
}

/**
 * Нормализует настройки тикера.
 */
export function normalizeMoexDetectionTickerSettings(raw: unknown): MoexDetectionTickerSettings {
  const base = defaultMoexDetectionTickerSettings();
  if (raw == null || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  return {
    icebergMinVisible: normalizeMoexDetectionSettingNumber(
      obj.icebergMinVisible,
      base.icebergMinVisible,
      0,
    ),
    icebergNotifyTelegram: normalizeMoexDetectionSettingBoolean(
      obj.icebergNotifyTelegram,
      base.icebergNotifyTelegram,
    ),
    icebergTelegramIntervalMs: normalizeMoexDetectionTelegramIntervalMs(
      obj.icebergTelegramIntervalMs,
      base.icebergTelegramIntervalMs,
    ),
    iceV2MinVolume: normalizeMoexDetectionSettingNumber(
      obj.iceV2MinVolume,
      base.iceV2MinVolume,
      0,
    ),
    algoMinVolume: normalizeMoexDetectionSettingNumber(obj.algoMinVolume, base.algoMinVolume, 0),
    algoMinDurationSec: normalizeMoexDetectionSettingNumber(
      obj.algoMinDurationSec,
      base.algoMinDurationSec,
      0,
    ),
    algoNotifyTelegram: normalizeMoexDetectionSettingBoolean(
      obj.algoNotifyTelegram,
      base.algoNotifyTelegram,
    ),
    algoTelegramIntervalMs: normalizeMoexDetectionTelegramIntervalMs(
      obj.algoTelegramIntervalMs,
      base.algoTelegramIntervalMs,
    ),
    densityMinVolume: normalizeMoexDetectionSettingNumber(
      obj.densityMinVolume,
      base.densityMinVolume,
      0,
    ),
    densityNotifyTelegram: normalizeMoexDetectionSettingBoolean(
      obj.densityNotifyTelegram,
      base.densityNotifyTelegram,
    ),
    densityTelegramIntervalMs: normalizeMoexDetectionTelegramIntervalMs(
      obj.densityTelegramIntervalMs,
      base.densityTelegramIntervalMs,
    ),
    largeTradeMinLots: normalizeMoexDetectionSettingNumber(
      obj.largeTradeMinLots,
      base.largeTradeMinLots,
      0,
    ),
    largeTradeAggregateMs: normalizeMoexDetectionSettingNumber(
      obj.largeTradeAggregateMs,
      base.largeTradeAggregateMs,
      1,
    ),
  };
}

/**
 * Читает карту настроек из localStorage.
 */
export function loadMoexDetectionSettingsMap(): MoexDetectionSettingsMap {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(MOEX_DETECTION_SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: MoexDetectionSettingsMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const k = key.trim();
      if (!k) continue;
      out[k] = normalizeMoexDetectionTickerSettings(value);
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Сохраняет карту настроек.
 */
export function saveMoexDetectionSettingsMap(map: MoexDetectionSettingsMap): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MOEX_DETECTION_SETTINGS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // quota / private mode
  }
}

/**
 * Настройки тикера или дефолт.
 */
export function getMoexDetectionTickerSettings(
  map: MoexDetectionSettingsMap,
  settingsKey: string,
): MoexDetectionTickerSettings {
  const key = settingsKey.trim();
  if (!key) return defaultMoexDetectionTickerSettings();
  const found = map[key];
  return found ? normalizeMoexDetectionTickerSettings(found) : defaultMoexDetectionTickerSettings();
}

/**
 * Пишет настройки тикера.
 */
export function upsertMoexDetectionTickerSettings(
  settingsKey: string,
  patch: Partial<MoexDetectionTickerSettings>,
): MoexDetectionTickerSettings {
  const key = settingsKey.trim();
  const map = loadMoexDetectionSettingsMap();
  const next = normalizeMoexDetectionTickerSettings({
    ...getMoexDetectionTickerSettings(map, key),
    ...patch,
  });
  if (key) {
    map[key] = next;
    saveMoexDetectionSettingsMap(map);
  }
  return next;
}
