// @ts-nocheck
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import { useDataService } from '../../api/market-clients';
import type {
  AlorServerSizeHit,
  AlorServerTwapPattern,
} from '../../api/private-ws/alor-moex.ws-client';
import {
  EMPTY_SERVER_TWAPS_STATE,
  serverTwapsStore,
  type ServerTwapsState,
} from './server-twaps.store';

export { fetchAlorServerTwaps } from './server-twaps.store';
export { mergeTwapUpdate } from './merge-server-twaps';
export { mergeSizeUpdate } from './merge-server-sizes';

const subscribeNone = (): (() => void) => () => undefined;

/**
 * Хук списка серверных TWAP + sizes: внешний стор (REST + live WS).
 * @param enabled — false: не ходим в REST/WS.
 * @param symbols — тикеры; пусто/omit = полный экран (страница TWAP).
 */
export function useServerTwaps(
  enabled: boolean = true,
  symbols?: readonly string[] | null,
): {
  /** День MSK */
  day: string;
  /** Паттерны TWAP */
  items: AlorServerTwapPattern[];
  /** Крупные объёмы */
  sizes: AlorServerSizeHit[];
  /** Загрузка */
  loading: boolean;
  /** Ошибка */
  error: string | null;
} {
  const dataService = useDataService();
  const acquiredRef = useRef(false);
  const interestSymbols = useMemo(() => {
    if (!symbols || symbols.length === 0) {
      return null;
    }
    return [
      ...new Set(symbols.map((symbol) => symbol.trim()).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b));
  }, [symbols]);
  const interestKey = interestSymbols?.join(',') ?? '*';

  useEffect(() => {
    if (!enabled || !dataService) {
      if (acquiredRef.current) {
        serverTwapsStore.release(interestSymbols);
        acquiredRef.current = false;
      }
      return;
    }
    serverTwapsStore.acquire(dataService, interestSymbols);
    acquiredRef.current = true;
    return () => {
      serverTwapsStore.release(interestSymbols);
      acquiredRef.current = false;
    };
  }, [enabled, dataService, interestKey, interestSymbols]);

  const state: ServerTwapsState = useSyncExternalStore(
    enabled ? serverTwapsStore.subscribe : subscribeNone,
    enabled ? serverTwapsStore.getSnapshot : () => EMPTY_SERVER_TWAPS_STATE,
    () => EMPTY_SERVER_TWAPS_STATE,
  );

  return {
    day: state.day,
    items: state.items as AlorServerTwapPattern[],
    sizes: state.sizes as AlorServerSizeHit[],
    loading: state.loading,
    error: state.error,
  };
}
