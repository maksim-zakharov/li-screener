// @ts-nocheck
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { CexTwapSymbolListFilters } from './cex-twap-symbol-list';
import {
  cexTwapSelectedSlicesEqual,
  EMPTY_CEX_TWAP_SELECTED_SLICE,
  selectCexTwapSelectedSlice,
  type CexTwapSelectedSlice,
} from './cex-twap-selected-slice';
import { cexTwapsStoreFor } from './cex-twap-store-registry';
import type { TwapStatsExchange } from './futures-day-stats';

const subscribeNone = (): (() => void) => () => undefined;

/**
 * Срез выбранного тикера из внешнего стора.
 * Ререндер только если данные именно этого символа изменились (чужие size-update игнорируются).
 */
export function useCexTwapSelectedSlice(
  exchange: TwapStatsExchange,
  symbol: string,
  filters: CexTwapSymbolListFilters,
  enabled: boolean = true,
): CexTwapSelectedSlice {
  const store = cexTwapsStoreFor(exchange);
  const acquiredRef = useRef(false);
  const cacheRef = useRef<{
    symbol: string;
    filtersKey: string;
    slice: CexTwapSelectedSlice;
  }>({ symbol: '', filtersKey: '', slice: EMPTY_CEX_TWAP_SELECTED_SLICE });

  useEffect(() => {
    if (!enabled) {
      if (acquiredRef.current) {
        store.release();
        acquiredRef.current = false;
      }
      return;
    }
    store.acquire();
    acquiredRef.current = true;
    return () => {
      store.release();
      acquiredRef.current = false;
    };
  }, [enabled, store]);

  const filtersKey = `${filters.minVolume}|${filters.minDurationSec}|${filters.minSizeUsdt}`;
  const symbolKey = symbol.trim().toUpperCase();

  const getSnapshot = useCallback((): CexTwapSelectedSlice => {
    if (!enabled) return EMPTY_CEX_TWAP_SELECTED_SLICE;
    const next = selectCexTwapSelectedSlice(store.getSnapshot(), symbolKey, filters);
    const cache = cacheRef.current;
    if (cache.symbol === symbolKey && cache.filtersKey === filtersKey && cexTwapSelectedSlicesEqual(cache.slice, next)) {
      return cache.slice;
    }
    cacheRef.current = { symbol: symbolKey, filtersKey, slice: next };
    return next;
  }, [enabled, filters, filtersKey, store, symbolKey]);

  return useSyncExternalStore(
    enabled ? store.subscribe : subscribeNone,
    getSnapshot,
    () => EMPTY_CEX_TWAP_SELECTED_SLICE,
  );
}
