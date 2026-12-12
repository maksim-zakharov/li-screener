// @ts-nocheck
/**
 * Фильтры CEX TWAP-страниц, сохраняемые в localStorage.
 * Ключи: `{pageKey}-min-volume`, `{pageKey}-list-min-change-percent` и т.д.
 */
export interface CexTwapStoredFilters {
  /** Мин. номинал клипа TWAP, USDT. 0 — без фильтра */
  minVolume: number;
  /** Мин. длительность серии, сек. 0 — без фильтра */
  minDurationSec: number;
  /** Мин. номинал size, USDT. 0 — серверный порог */
  minSizeUsdt: number;
  /** Мин. число TWAP в списке. 0 — без фильтра */
  minListTwapCount: number;
  /** Мин. оборот 24ч списка, USDT. 0 — без фильтра */
  minListTurnoverUsdt: number;
  /** Макс. оборот 24ч списка, USDT. 0 — без фильтра */
  maxListTurnoverUsdt: number;
  /** Мин. 24ч %, null — без фильтра */
  minListChangePercent: number | null;
  /** Макс. 24ч %, null — без фильтра */
  maxListChangePercent: number | null;
}

/** Пустые фильтры (все пороги выключены). */
export const EMPTY_CEX_TWAP_FILTERS: CexTwapStoredFilters = {
  minVolume: 0,
  minDurationSec: 0,
  minSizeUsdt: 0,
  minListTwapCount: 0,
  minListTurnoverUsdt: 0,
  maxListTurnoverUsdt: 0,
  minListChangePercent: null,
  maxListChangePercent: null,
};

interface CexTwapFilterStorage {
  /** Читает все фильтры из localStorage. */
  read: () => CexTwapStoredFilters;
  /** Сохраняет все фильтры в localStorage. */
  write: (filters: CexTwapStoredFilters) => void;
}

/**
 * Читает положительное число из localStorage, иначе 0.
 */
function readPositiveNumber(key: string): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return 0;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

/**
 * Пишет положительное число или удаляет ключ.
 */
function writePositiveNumber(key: string, value: number): void {
  try {
    if (Number.isFinite(value) && value > 0) {
      localStorage.setItem(key, String(value));
      return;
    }
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/**
 * Читает опциональное число (в т.ч. 0 и отрицательное); отсутствие ключа → null.
 */
function readOptionalNumber(key: string): number | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null || raw === '') return null;
    const num = Number(raw);
    return Number.isFinite(num) ? num : null;
  } catch {
    return null;
  }
}

/**
 * Пишет опциональное число или удаляет ключ.
 */
function writeOptionalNumber(key: string, value: number | null): void {
  try {
    if (value != null && Number.isFinite(value)) {
      localStorage.setItem(key, String(value));
      return;
    }
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/**
 * Хранилище фильтров для одной CEX TWAP-страницы (`scalping-bybit-twaps` и т.п.).
 */
export function createCexTwapFilterStorage(pageKey: string): CexTwapFilterStorage {
  const key = (suffix: string) => `${pageKey}-${suffix}`;

  return {
    read(): CexTwapStoredFilters {
      return {
        minVolume: readPositiveNumber(key('min-volume')),
        minDurationSec: readPositiveNumber(key('min-duration-sec')),
        minSizeUsdt: readPositiveNumber(key('min-size-usdt')),
        minListTwapCount: readPositiveNumber(key('list-min-twap-count')),
        minListTurnoverUsdt: readPositiveNumber(key('list-min-turnover-usdt')),
        maxListTurnoverUsdt: readPositiveNumber(key('list-max-turnover-usdt')),
        minListChangePercent: readOptionalNumber(key('list-min-change-percent')),
        maxListChangePercent: readOptionalNumber(key('list-max-change-percent')),
      };
    },
    write(filters: CexTwapStoredFilters): void {
      writePositiveNumber(key('min-volume'), filters.minVolume);
      writePositiveNumber(key('min-duration-sec'), filters.minDurationSec);
      writePositiveNumber(key('min-size-usdt'), filters.minSizeUsdt);
      writePositiveNumber(key('list-min-twap-count'), filters.minListTwapCount);
      writePositiveNumber(key('list-min-turnover-usdt'), filters.minListTurnoverUsdt);
      writePositiveNumber(key('list-max-turnover-usdt'), filters.maxListTurnoverUsdt);
      writeOptionalNumber(key('list-min-change-percent'), filters.minListChangePercent);
      writeOptionalNumber(key('list-max-change-percent'), filters.maxListChangePercent);
    },
  };
}
