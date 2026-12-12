// @ts-nocheck
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import { cexTwapsStoreFor } from './cex-twap-store-registry';
import type { TwapStatsExchange } from './futures-day-stats';
import { EMPTY_SERVER_TWAPS_STATE, type ServerTwapsState } from './server-twaps.store';

const EMPTY_MAP: ReadonlyMap<TwapStatsExchange, ServerTwapsState> = new Map();

interface TwapBundleCache {
  /** Ключ набора бирж. */
  key: string;
  /** Снимки в том же порядке, что и биржи. */
  states: ServerTwapsState[];
  /** Снимок для React: та же ссылка, пока сторы не изменились. */
  map: ReadonlyMap<TwapStatsExchange, ServerTwapsState>;
}

/**
 * Снимки TWAP/sizes по биржам. Пустой список не открывает соединения.
 */
export function useCexTwapsByExchange(
  exchanges: readonly TwapStatsExchange[],
): ReadonlyMap<TwapStatsExchange, ServerTwapsState> {
  const key = [...new Set(exchanges)].sort().join('|');
  const list = (key ? key.split('|') : []) as TwapStatsExchange[];
  const listRef = useRef(list);
  listRef.current = list;
  const cacheRef = useRef<TwapBundleCache>({ key: '', states: [], map: EMPTY_MAP });

  useEffect(() => {
    const current = (key ? key.split('|') : []) as TwapStatsExchange[];
    for (const exchange of current) cexTwapsStoreFor(exchange).acquire();
    return () => {
      for (const exchange of current) cexTwapsStoreFor(exchange).release();
    };
  }, [key]);

  const subscribe = useCallback((listener: () => void) => {
    const unsubs = listRef.current.map((exchange) => cexTwapsStoreFor(exchange).subscribe(listener));
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [key]);

  const getSnapshot = useCallback(() => {
    const current = listRef.current;
    const states = current.map((exchange) => cexTwapsStoreFor(exchange).getSnapshot());
    const cache = cacheRef.current;
    if (
      cache.key === key &&
      cache.states.length === states.length &&
      cache.states.every((state, index) => state === states[index])
    ) {
      return cache.map;
    }
    const map = new Map(current.map((exchange, index) => [exchange, states[index] ?? EMPTY_SERVER_TWAPS_STATE]));
    cacheRef.current = { key, states, map };
    return map;
  }, [key]);

  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_MAP);
}
