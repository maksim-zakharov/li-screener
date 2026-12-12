// @ts-nocheck
import type {
  ScalpingOrderbookQtyFormat,
  ScalpingOrderbookVolumeUnit,
} from './scalping-orderbook-draw';
import {
  normalizeScalpingOrderbookCompression,
  SCALPING_ORDERBOOK_DEFAULT_COMPRESSION,
  SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS,
} from './scalping-orderbook-draw';
import {
  normalizeScalpingOrderbookAvgVolumeWindowSec,
  SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC,
} from './scalping-orderbook-volume-rates';
import {
  normalizeScalpingOrderbookClusterBucketMs,
  SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS,
} from './scalping-orderbook-clusters';

/** Ключ localStorage настроек стакана по тикерам. */
export const SCALPING_ORDERBOOK_SETTINGS_STORAGE_KEY = 'scalping-orderbook-ticker-settings-v1';

/** Заполнение строки объёма по умолчанию (лоты / единицы объёма в стакане). */
export const SCALPING_ORDERBOOK_DEFAULT_VOLUME_ROW_FILL = 1000;

export {
  SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC,
  SCALPING_ORDERBOOK_DEFAULT_COMPRESSION,
  normalizeScalpingOrderbookCompression,
};

/** Источник книги и ленты live-стакана MOEX. */
export type ScalpingOrderbookDataSource = 'alor' | 'fsr';

/** Глубины WS-стакана Bybit (`orderbook.{depth}.{symbol}`): spot и linear. */
export const BYBIT_ORDERBOOK_DEPTHS = [50, 200, 1000] as const;

/** @deprecated используйте {@link BYBIT_ORDERBOOK_DEPTHS} */
export const BYBIT_SPOT_ORDERBOOK_DEPTHS = BYBIT_ORDERBOOK_DEPTHS;

/** Глубина WS-стакана Bybit (spot / linear). */
export type BybitOrderbookDepth = (typeof BYBIT_ORDERBOOK_DEPTHS)[number];

/** @deprecated используйте {@link BybitOrderbookDepth} */
export type BybitSpotOrderbookDepth = BybitOrderbookDepth;

/** Глубина Bybit spot по умолчанию. */
export const BYBIT_SPOT_ORDERBOOK_DEFAULT_DEPTH: BybitOrderbookDepth = 50;

/** Глубина Bybit linear по умолчанию. */
export const BYBIT_LINEAR_ORDERBOOK_DEFAULT_DEPTH: BybitOrderbookDepth = 200;

/** Рынок для переключателя глубины Bybit в настройках стакана. */
export type BybitOrderbookDepthKind = 'spot' | 'linear';

/** Глубины стакана MOEX/Alor (лимит alor-server — 50). */
export const MOEX_ORDERBOOK_DEPTHS = [10, 20, 50] as const;

/** Глубина WS-стакана MOEX/Alor. */
export type MoexOrderbookDepth = (typeof MOEX_ORDERBOOK_DEPTHS)[number];

/** Глубина MOEX по умолчанию. */
export const MOEX_ORDERBOOK_DEFAULT_DEPTH: MoexOrderbookDepth = 50;

/** Окно агрегации тиков по умолчанию, мс. */
export const SCALPING_ORDERBOOK_DEFAULT_TICKS_AGGREGATE_MS = SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS;

/** Мин. окно агрегации тиков, мс (0 — без склейки). */
export const SCALPING_ORDERBOOK_MIN_TICKS_AGGREGATE_MS = 0;

/** Макс. окно агрегации тиков, мс. */
export const SCALPING_ORDERBOOK_MAX_TICKS_AGGREGATE_MS = 300;

/** Шаг слайдера агрегации тиков, мс. */
export const SCALPING_ORDERBOOK_TICKS_AGGREGATE_STEP_MS = 50;

/** Настройки canvas-стакана для конкретного тикера. */
export interface ScalpingOrderbookTickerSettings {
  /**
   * Источник данных стакана и ленты (только этот тикер).
   * FSR доступен при admin + ключе.
   */
  dataSource: ScalpingOrderbookDataSource;
  /**
   * Глубина WS Bybit spot (50 / 200 / 1000).
   * Для других бирж игнорируется.
   */
  bybitSpotDepth: BybitOrderbookDepth;
  /**
   * Глубина WS Bybit linear (50 / 200 / 1000).
   * Для других бирж игнорируется.
   */
  bybitLinearDepth: BybitOrderbookDepth;
  /**
   * Глубина WS MOEX/Alor (10 / 20 / 50).
   * Для CEX игнорируется.
   */
  moexOrderbookDepth: MoexOrderbookDepth;
  /** Порог полной золотой полосы объёма в стакане */
  volumeRowFill: number;
  /**
   * Крупный объём 1 (оранжевая подсветка зоны объёма).
   * 0 — выключено.
   */
  largeVolume1: number;
  /**
   * Крупный объём 2 (фиолетовая подсветка, приоритетнее 1).
   * 0 — выключено.
   */
  largeVolume2: number;
  /**
   * Мин. объём тика для фильтра ленты (0 — без фильтра).
   * Единица — {@link ticksVolumeUnit} (лоты или деньги).
   */
  ticksMinLots: number;
  /**
   * Скрывать тики ниже порога (false — кружок/овал без цифр).
   * По умолчанию true (как раньше).
   */
  ticksHideFiltered: boolean;
  /**
   * Окно агрегации сделок в шарик ленты, мс.
   * Сделки одной стороны в одном бакете склеиваются.
   */
  ticksAggregateMs: number;
  /** Единица объёма на ленте тиков и для фильтра мин. объёма */
  ticksVolumeUnit: ScalpingOrderbookVolumeUnit;
  /** Формат объёма на ленте (1.5K / 1500) */
  tapeQtyFormat: ScalpingOrderbookQtyFormat;
  /** Формат объёма в стакане (1.5K / 1500) */
  bookQtyFormat: ScalpingOrderbookQtyFormat;
  /** Период среднего объёма/с в ленте сделок, сек */
  avgVolumeWindowSec: number;
  /**
   * Сжатие лестницы: шаг цены = tick × compression (×1…×10).
   * ЛКМ +1, ПКМ −1 на бейдже у «Ср. объём».
   */
  bookCompression: number;
  /**
   * Показывать позицию FSR в футере/подсветке стакана (вместо дневника).
   * UI-свитч только для admin; по умолчанию выкл.
   */
  showFsrPosition: boolean;
  /**
   * Рисовать геометрию стакана через WebGL (текст — Canvas 2D overlay).
   * По умолчанию выкл. — чистый Canvas 2D.
   */
  useWebGl: boolean;
  /**
   * Столбики кластеров объёмов (footprint) слева от ленты.
   * По умолчанию выкл.
   */
  showClusterColumns: boolean;
  /**
   * ТФ столбика кластеров, мс (15с / 1м / 5м / 15м / 30м).
   * ПКМ по зоне кластеров.
   */
  clusterBucketMs: number;
  /**
   * TV-график под стаканом (кнопка TV).
   * По умолчанию выкл.
   */
  embeddedChartOpen: boolean;
  /**
   * Аккумулятивные объёмы в стакане (кнопка Σ рядом с TV).
   * Ask: сумма от лучшего ask вверх; bid — от лучшего bid вниз.
   * По умолчанию выкл.
   */
  bookCumulativeVolumes: boolean;
  /**
   * Озвучка сигналов стакана (айсберги, плотности, уровни).
   * По умолчанию вкл.
   */
  signalSoundsEnabled: boolean;
}

/** Карта настроек: ключ тикера → настройки. */
export type ScalpingOrderbookSettingsMap = Record<string, ScalpingOrderbookTickerSettings>;

/**
 * Дефолтные настройки стакана (MOEX / реплей — тики в лотах).
 */
/**
 * Нормализует источник данных Alor/FSR.
 */
export function normalizeScalpingOrderbookDataSource(
  raw: unknown,
  fallback: ScalpingOrderbookDataSource = 'alor',
): ScalpingOrderbookDataSource {
  return raw === 'fsr' || raw === 'alor' ? raw : fallback;
}

/**
 * Нормализует глубину Bybit (50 / 200 / 1000).
 */
export function normalizeBybitOrderbookDepth(
  raw: unknown,
  fallback: BybitOrderbookDepth = BYBIT_SPOT_ORDERBOOK_DEFAULT_DEPTH,
): BybitOrderbookDepth {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return n === 50 || n === 200 || n === 1000 ? n : fallback;
}

/** @deprecated используйте {@link normalizeBybitOrderbookDepth} */
export const normalizeBybitSpotOrderbookDepth = normalizeBybitOrderbookDepth;

/**
 * Нормализует глубину MOEX/Alor (10 / 20 / 50).
 */
export function normalizeMoexOrderbookDepth(
  raw: unknown,
  fallback: MoexOrderbookDepth = MOEX_ORDERBOOK_DEFAULT_DEPTH,
): MoexOrderbookDepth {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return n === 10 || n === 20 || n === 50 ? n : fallback;
}

export function defaultScalpingOrderbookTickerSettings(): ScalpingOrderbookTickerSettings {
  return {
    dataSource: 'alor',
    bybitSpotDepth: BYBIT_SPOT_ORDERBOOK_DEFAULT_DEPTH,
    bybitLinearDepth: BYBIT_LINEAR_ORDERBOOK_DEFAULT_DEPTH,
    moexOrderbookDepth: MOEX_ORDERBOOK_DEFAULT_DEPTH,
    volumeRowFill: SCALPING_ORDERBOOK_DEFAULT_VOLUME_ROW_FILL,
    largeVolume1: 0,
    largeVolume2: 0,
    ticksMinLots: 0,
    ticksHideFiltered: false,
    ticksAggregateMs: SCALPING_ORDERBOOK_DEFAULT_TICKS_AGGREGATE_MS,
    ticksVolumeUnit: 'lots',
    tapeQtyFormat: 'compact',
    bookQtyFormat: 'compact',
    avgVolumeWindowSec: SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC,
    bookCompression: SCALPING_ORDERBOOK_DEFAULT_COMPRESSION,
    showFsrPosition: false,
    useWebGl: false,
    showClusterColumns: false,
    clusterBucketMs: SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS,
    embeddedChartOpen: false,
    bookCumulativeVolumes: false,
    signalSoundsEnabled: true,
  };
}

/**
 * Нормализует окно агрегации тиков (мс): 0…300, шаг 50.
 */
export function normalizeScalpingOrderbookTicksAggregateMs(
  raw: unknown,
  fallback: number = SCALPING_ORDERBOOK_DEFAULT_TICKS_AGGREGATE_MS,
): number {
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  const n = Number.isFinite(parsed)
    ? parsed
    : Number.isFinite(fallback)
      ? fallback
      : SCALPING_ORDERBOOK_DEFAULT_TICKS_AGGREGATE_MS;
  const step = SCALPING_ORDERBOOK_TICKS_AGGREGATE_STEP_MS;
  const stepped = Math.round(n / step) * step;
  const clamped = Math.min(
    SCALPING_ORDERBOOK_MAX_TICKS_AGGREGATE_MS,
    Math.max(SCALPING_ORDERBOOK_MIN_TICKS_AGGREGATE_MS, stepped),
  );
  /** Убираем −0 от округления отрицательных. */
  return clamped === 0 ? 0 : clamped;
}

/**
 * Дефолт для CEX/крипты: тики и пороги в деньгах (USDT).
 */
export function defaultCryptoScalpingOrderbookTickerSettings(): ScalpingOrderbookTickerSettings {
  return {
    ...defaultScalpingOrderbookTickerSettings(),
    ticksVolumeUnit: 'notional',
  };
}

/**
 * Нормализует число из настроек (конечное ≥ min).
 */
export function normalizeScalpingOrderbookSettingNumber(
  raw: unknown,
  fallback: number,
  min: number = 0,
): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < min) return fallback;
  return n;
}

/**
 * Нормализует единицу объёма тиков.
 */
export function normalizeScalpingOrderbookTicksVolumeUnit(
  raw: unknown,
  fallback: ScalpingOrderbookVolumeUnit = 'lots',
): ScalpingOrderbookVolumeUnit {
  return raw === 'notional' || raw === 'lots' ? raw : fallback;
}

/**
 * Нормализует флаг «скрывать отфильтрованные тики».
 */
export function normalizeScalpingOrderbookTicksHideFiltered(
  raw: unknown,
  fallback: boolean = false,
): boolean {
  if (raw === true || raw === '1' || raw === 'true') return true;
  if (raw === false || raw === '0' || raw === 'false') return false;
  return fallback;
}

/**
 * Нормализует формат числа объёма.
 */
export function normalizeScalpingOrderbookQtyFormat(
  raw: unknown,
  fallback: ScalpingOrderbookQtyFormat = 'compact',
): ScalpingOrderbookQtyFormat {
  return raw === 'exact' || raw === 'compact' ? raw : fallback;
}

/**
 * Парсит и нормализует настройки одного тикера.
 */
export function normalizeScalpingOrderbookTickerSettings(
  raw: unknown,
): ScalpingOrderbookTickerSettings {
  const base = defaultScalpingOrderbookTickerSettings();
  if (raw == null || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  return {
    dataSource: normalizeScalpingOrderbookDataSource(obj.dataSource, base.dataSource),
    bybitSpotDepth: normalizeBybitOrderbookDepth(obj.bybitSpotDepth, base.bybitSpotDepth),
    bybitLinearDepth: normalizeBybitOrderbookDepth(obj.bybitLinearDepth, base.bybitLinearDepth),
    moexOrderbookDepth: normalizeMoexOrderbookDepth(obj.moexOrderbookDepth, base.moexOrderbookDepth),
    volumeRowFill: normalizeScalpingOrderbookSettingNumber(
      obj.volumeRowFill,
      base.volumeRowFill,
      1,
    ),
    largeVolume1: normalizeScalpingOrderbookSettingNumber(obj.largeVolume1, base.largeVolume1, 0),
    largeVolume2: normalizeScalpingOrderbookSettingNumber(obj.largeVolume2, base.largeVolume2, 0),
    ticksMinLots: normalizeScalpingOrderbookSettingNumber(obj.ticksMinLots, base.ticksMinLots, 0),
    ticksHideFiltered: normalizeScalpingOrderbookTicksHideFiltered(
      obj.ticksHideFiltered,
      base.ticksHideFiltered,
    ),
    ticksAggregateMs: normalizeScalpingOrderbookTicksAggregateMs(
      obj.ticksAggregateMs,
      base.ticksAggregateMs,
    ),
    ticksVolumeUnit: normalizeScalpingOrderbookTicksVolumeUnit(obj.ticksVolumeUnit, base.ticksVolumeUnit),
    tapeQtyFormat: normalizeScalpingOrderbookQtyFormat(obj.tapeQtyFormat, base.tapeQtyFormat),
    bookQtyFormat: normalizeScalpingOrderbookQtyFormat(obj.bookQtyFormat, base.bookQtyFormat),
    avgVolumeWindowSec: normalizeScalpingOrderbookAvgVolumeWindowSec(
      obj.avgVolumeWindowSec,
      base.avgVolumeWindowSec,
    ),
    bookCompression: normalizeScalpingOrderbookCompression(
      obj.bookCompression,
      base.bookCompression,
    ),
    showFsrPosition: obj.showFsrPosition === true,
    useWebGl: obj.useWebGl === true,
    showClusterColumns: obj.showClusterColumns === true,
    clusterBucketMs: normalizeScalpingOrderbookClusterBucketMs(
      obj.clusterBucketMs,
      base.clusterBucketMs,
    ),
    embeddedChartOpen: obj.embeddedChartOpen === true,
    bookCumulativeVolumes: obj.bookCumulativeVolumes === true,
    /** Старые сохранения без поля — озвучка включена. */
    signalSoundsEnabled: obj.signalSoundsEnabled !== false,
  };
}

/**
 * Читает карту настроек из localStorage.
 */
export function loadScalpingOrderbookSettingsMap(): ScalpingOrderbookSettingsMap {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SCALPING_ORDERBOOK_SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ScalpingOrderbookSettingsMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const k = key.trim();
      if (!k) continue;
      out[k] = normalizeScalpingOrderbookTickerSettings(value);
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Сохраняет карту настроек в localStorage.
 */
export function saveScalpingOrderbookSettingsMap(map: ScalpingOrderbookSettingsMap): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SCALPING_ORDERBOOK_SETTINGS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // quota / private mode
  }
}

/**
 * Настройки тикера или дефолт.
 * @param defaultsFactory — фабрика дефолта (крипта: {@link defaultCryptoScalpingOrderbookTickerSettings})
 */
export function getScalpingOrderbookTickerSettings(
  map: ScalpingOrderbookSettingsMap,
  settingsKey: string,
  defaultsFactory: () => ScalpingOrderbookTickerSettings = defaultScalpingOrderbookTickerSettings,
): ScalpingOrderbookTickerSettings {
  const key = settingsKey.trim();
  if (!key) return defaultsFactory();
  const found = map[key];
  return found ? normalizeScalpingOrderbookTickerSettings(found) : defaultsFactory();
}

/**
 * Пишет настройки тикера в карту и localStorage.
 */
export function upsertScalpingOrderbookTickerSettings(
  settingsKey: string,
  patch: Partial<ScalpingOrderbookTickerSettings>,
): ScalpingOrderbookTickerSettings {
  const key = settingsKey.trim();
  const map = loadScalpingOrderbookSettingsMap();
  const next = normalizeScalpingOrderbookTickerSettings({
    ...getScalpingOrderbookTickerSettings(map, key),
    ...patch,
  });
  if (key) {
    map[key] = next;
    saveScalpingOrderbookSettingsMap(map);
  }
  return next;
}
