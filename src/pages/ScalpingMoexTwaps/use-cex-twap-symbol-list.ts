// @ts-nocheck
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { cexTwapSymbolListStoreFor } from './cex-twap-symbol-list.store';
import type { CexTwapSymbolListFilters, CexTwapSymbolListRow } from './cex-twap-symbol-list';
import { cexTwapsStoreFor } from './cex-twap-store-registry';
import type { TwapStatsExchange } from './futures-day-stats';

const EMPTY_ROWS: readonly CexTwapSymbolListRow[] = [];
const subscribeNone = (): (() => void) => () => undefined;

/** Строки + статус первой загрузки сырого TWAP-стора. */
export interface CexTwapSymbolListResult {
  /** Строки левого списка. */
  rows: readonly CexTwapSymbolListRow[];
  /** Первая загрузка snapshot ещё идёт. */
  loading: boolean;
}

/**
 * Строки левого списка тикеров из внешнего стора (debounce + live вне рендера страницы).
 */
export function useCexTwapSymbolList(
  exchange: TwapStatsExchange,
  filters: CexTwapSymbolListFilters,
  enabled: boolean = true,
): CexTwapSymbolListResult {
  const store = cexTwapSymbolListStoreFor(exchange);
  const sourceStore = cexTwapsStoreFor(exchange);
  const acquiredRef = useRef(false);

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

  useEffect(() => {
    if (!enabled) return;
    store.setFilters(filters);
  }, [enabled, store, filters.minVolume, filters.minDurationSec, filters.minSizeUsdt]);

  const rows = useSyncExternalStore(
    enabled ? store.subscribe : subscribeNone,
    enabled ? store.getSnapshot : () => EMPTY_ROWS,
    () => EMPTY_ROWS,
  );
  const loading = useSyncExternalStore(
    enabled ? sourceStore.subscribe : subscribeNone,
    enabled ? () => sourceStore.getSnapshot().loading : () => false,
    () => true,
  );

  return { rows, loading };
}
