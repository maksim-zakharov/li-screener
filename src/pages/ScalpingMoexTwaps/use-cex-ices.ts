// @ts-nocheck
import { useEffect, useSyncExternalStore } from 'react';

import {
  asterIcesStore,
  binanceIcesStore,
  bitgetFuturesIcesStore,
  bitgetSpotIcesStore,
  bybitLinearIcesStore,
  bybitSpotIcesStore,
  gateFuturesIcesStore,
  gateSpotIcesStore,
  hyperliquidIcesStore,
  type CexIcesStore,
} from './cex-ices.store';
import { EMPTY_SERVER_ICES_STATE, type ServerIcesState } from './server-ices.store';
import type { TwapStatsExchange } from './futures-day-stats';

/** Выбирает ice-стор по бирже. */
export function cexIcesStoreFor(exchange: TwapStatsExchange): CexIcesStore {
  switch (exchange) {
    case 'BINANCE':
      return binanceIcesStore;
    case 'BYBIT':
      return bybitLinearIcesStore;
    case 'BYBIT_SPOT':
      return bybitSpotIcesStore;
    case 'GATE':
      return gateFuturesIcesStore;
    case 'GATE_SPOT':
      return gateSpotIcesStore;
    case 'BITGET':
      return bitgetFuturesIcesStore;
    case 'BITGET_SPOT':
      return bitgetSpotIcesStore;
    case 'HYPERLIQUID':
      return hyperliquidIcesStore;
    case 'ASTER':
    default:
      return asterIcesStore;
  }
}

/**
 * Подписка на CEX ice (acquire/release).
 * Без bare-тикера запрос не стартует — полный день `/ices` больше не тянем.
 */
export function useCexIces(
  exchange: TwapStatsExchange,
  enabled = true,
  symbol?: string | null,
): ServerIcesState {
  const store = cexIcesStoreFor(exchange);
  const symbolKey = symbol?.trim().toUpperCase() ?? '';
  const active = Boolean(enabled) && Boolean(symbolKey);

  useEffect(() => {
    if (!active) return undefined;
    store.acquire([symbolKey]);
    return () => store.release();
  }, [active, store, symbolKey]);

  return useSyncExternalStore(
    store.subscribe,
    () => (active ? store.getSnapshot() : EMPTY_SERVER_ICES_STATE),
    () => EMPTY_SERVER_ICES_STATE,
  );
}
