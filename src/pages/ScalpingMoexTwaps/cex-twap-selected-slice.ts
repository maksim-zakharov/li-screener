// @ts-nocheck
import type { AlorServerSizeHit, AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import type { CexTwapSymbolListFilters } from './cex-twap-symbol-list';
import type { ServerTwapsState } from './server-twaps.store';
import { passesTwapMinDuration } from './twap-filters';

/** Срез данных выбранного тикера для графика и нижних canvas-списков. */
export interface CexTwapSelectedSlice {
  /** День MSK. */
  day: string;
  /** Первая загрузка. */
  loading: boolean;
  /** Ошибка REST. */
  error: string | null;
  /** Отфильтрованные TWAP выбранного символа. */
  patterns: readonly AlorServerTwapPattern[];
  /** Отфильтрованные sizes выбранного символа. */
  sizes: readonly AlorServerSizeHit[];
}

const EMPTY_PATTERNS: readonly AlorServerTwapPattern[] = [];
const EMPTY_SIZES: readonly AlorServerSizeHit[] = [];

/** Пустой стабильный срез. */
export const EMPTY_CEX_TWAP_SELECTED_SLICE: CexTwapSelectedSlice = {
  day: '',
  loading: false,
  error: null,
  patterns: EMPTY_PATTERNS,
  sizes: EMPTY_SIZES,
};

/**
 * Выбирает TWAP/sizes одного символа с учётом фильтров страницы.
 */
export function selectCexTwapSelectedSlice(
  state: ServerTwapsState,
  symbol: string,
  filters: CexTwapSymbolListFilters,
): CexTwapSelectedSlice {
  const target = symbol.trim().toUpperCase();
  if (!target) {
    return {
      day: state.day,
      loading: state.loading,
      error: state.error,
      patterns: EMPTY_PATTERNS,
      sizes: EMPTY_SIZES,
    };
  }

  const patterns: AlorServerTwapPattern[] = [];
  for (const item of state.items) {
    if (item.symbol.trim().toUpperCase() !== target) continue;
    if (filters.minVolume > 0 && !(item.volume >= filters.minVolume)) continue;
    if (!passesTwapMinDuration(item.startTime, item.lastTime, filters.minDurationSec)) continue;
    patterns.push(item);
  }

  const sizes: AlorServerSizeHit[] = [];
  for (const hit of state.sizes) {
    if (hit.symbol.trim().toUpperCase() !== target) continue;
    if (filters.minSizeUsdt > 0 && !(hit.qty >= filters.minSizeUsdt)) continue;
    sizes.push(hit);
  }

  return {
    day: state.day,
    loading: state.loading,
    error: state.error,
    patterns,
    sizes,
  };
}

/** Сравнение срезов для стабильного getSnapshot (без ререндера). */
export function cexTwapSelectedSlicesEqual(left: CexTwapSelectedSlice, right: CexTwapSelectedSlice): boolean {
  if (left === right) return true;
  if (
    left.day !== right.day ||
    left.loading !== right.loading ||
    left.error !== right.error ||
    left.patterns.length !== right.patterns.length ||
    left.sizes.length !== right.sizes.length
  ) {
    return false;
  }
  for (let i = 0; i < left.patterns.length; i += 1) {
    const a = left.patterns[i];
    const b = right.patterns[i];
    if (!a || !b) return false;
    if (
      a.symbol !== b.symbol ||
      a.side !== b.side ||
      a.volume !== b.volume ||
      a.startTime !== b.startTime ||
      a.lastTime !== b.lastTime ||
      a.intervalMs !== b.intervalMs ||
      a.count !== b.count ||
      a.active !== b.active
    ) {
      return false;
    }
  }
  for (let i = 0; i < left.sizes.length; i += 1) {
    const a = left.sizes[i];
    const b = right.sizes[i];
    if (!a || !b) return false;
    if (
      a.symbol !== b.symbol ||
      a.side !== b.side ||
      a.timeMs !== b.timeMs ||
      a.qty !== b.qty ||
      a.minPrice !== b.minPrice ||
      a.maxPrice !== b.maxPrice ||
      a.count !== b.count
    ) {
      return false;
    }
  }
  return true;
}
