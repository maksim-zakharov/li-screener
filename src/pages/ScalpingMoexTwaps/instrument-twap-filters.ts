// @ts-nocheck
/**
 * Фильтры TWAP / Sizes / Айсы для одного инструмента (нижние таблицы).
 * Хранятся в localStorage картой `{ [symbol]: InstrumentTwapFilters }`.
 */

/** Пороги по выбранному тикеру. */
export interface InstrumentTwapFilters {
  /** Мин. объём клипа TWAP. 0 — без фильтра */
  minTwapVolume: number;
  /** Мин. длительность серии, сек. 0 — без фильтра */
  minDurationSec: number;
  /** Мин. объём size. 0 — без доп. фильтра */
  minSizeVolume: number;
  /** Мин. объём ice. 0 — без доп. фильтра */
  minIceVolume: number;
}

/** Пустые пороги. */
export const EMPTY_INSTRUMENT_TWAP_FILTERS: InstrumentTwapFilters = {
  minTwapVolume: 0,
  minDurationSec: 0,
  minSizeVolume: 0,
  minIceVolume: 0,
};

/** Карта фильтров по символу (UPPER). */
export type InstrumentTwapFiltersBySymbol = Record<string, InstrumentTwapFilters>;

interface InstrumentTwapFiltersStorage {
  /** Читает карту по всем символам. */
  readAll: () => InstrumentTwapFiltersBySymbol;
  /** Читает фильтры символа. */
  readSymbol: (symbol: string) => InstrumentTwapFilters;
  /** Пишет фильтры символа (0/пусто — удаляет запись). */
  writeSymbol: (symbol: string, filters: InstrumentTwapFilters) => void;
}

/**
 * Нормализует одно число-порог (> 0 или 0).
 */
function normalizePositive(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Нормализует объект фильтров инструмента.
 */
export function normalizeInstrumentTwapFilters(raw: unknown): InstrumentTwapFilters {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...EMPTY_INSTRUMENT_TWAP_FILTERS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    minTwapVolume: normalizePositive(obj.minTwapVolume),
    minDurationSec: normalizePositive(obj.minDurationSec),
    minSizeVolume: normalizePositive(obj.minSizeVolume),
    minIceVolume: normalizePositive(obj.minIceVolume),
  };
}

/**
 * Есть ли хотя бы один активный порог.
 */
export function hasActiveInstrumentTwapFilters(filters: InstrumentTwapFilters): boolean {
  return (
    filters.minTwapVolume > 0 ||
    filters.minDurationSec > 0 ||
    filters.minSizeVolume > 0 ||
    filters.minIceVolume > 0
  );
}

/**
 * Все пороги нулевые.
 */
function isEmptyInstrumentFilters(filters: InstrumentTwapFilters): boolean {
  return !hasActiveInstrumentTwapFilters(filters);
}

/**
 * Хранилище фильтров по инструменту для страницы (`scalping-binance-twaps` и т.п.).
 */
export function createInstrumentTwapFiltersStorage(pageKey: string): InstrumentTwapFiltersStorage {
  const storageKey = `${pageKey}-instrument-filters`;

  const readAll = (): InstrumentTwapFiltersBySymbol => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const result: InstrumentTwapFiltersBySymbol = {};
      for (const [symbol, value] of Object.entries(parsed as Record<string, unknown>)) {
        const key = String(symbol).trim().toUpperCase();
        if (!key) continue;
        const normalized = normalizeInstrumentTwapFilters(value);
        if (!isEmptyInstrumentFilters(normalized)) {
          result[key] = normalized;
        }
      }
      return result;
    } catch {
      return {};
    }
  };

  const writeAll = (map: InstrumentTwapFiltersBySymbol): void => {
    try {
      if (Object.keys(map).length === 0) {
        localStorage.removeItem(storageKey);
        return;
      }
      localStorage.setItem(storageKey, JSON.stringify(map));
    } catch {
      // ignore
    }
  };

  return {
    readAll,
    readSymbol(symbol: string): InstrumentTwapFilters {
      const key = String(symbol).trim().toUpperCase();
      if (!key) return { ...EMPTY_INSTRUMENT_TWAP_FILTERS };
      return { ...EMPTY_INSTRUMENT_TWAP_FILTERS, ...(readAll()[key] ?? {}) };
    },
    writeSymbol(symbol: string, filters: InstrumentTwapFilters): void {
      const key = String(symbol).trim().toUpperCase();
      if (!key) return;
      const next = { ...readAll() };
      const normalized = normalizeInstrumentTwapFilters(filters);
      if (isEmptyInstrumentFilters(normalized)) {
        delete next[key];
      } else {
        next[key] = normalized;
      }
      writeAll(next);
    },
  };
}
