// @ts-nocheck
import { useEffect, useRef, useSyncExternalStore } from 'react';

import type {
  AlorServerSizeHit,
  AlorServerTwapPattern,
} from '../../api/private-ws/alor-moex.ws-client';
import { asterTwapsStore } from './aster-twaps.store';
import { EMPTY_SERVER_TWAPS_STATE, type ServerTwapsState } from './server-twaps.store';

const subscribeNone = (): (() => void) => () => undefined;

/**
 * Серверные TWAP + sizes Aster (crypto-signals-bot, namespace `/aster`).
 * @param enabled — false: не ходим в REST/WS.
 */
export function useAsterTwaps(enabled: boolean = true): {
  /** День MSK */
  day: string;
  /** Паттерны TWAP */
  items: AlorServerTwapPattern[];
  /** Крупные объёмы (qty — номинал USDT) */
  sizes: AlorServerSizeHit[];
  /** Загрузка */
  loading: boolean;
  /** Ошибка */
  error: string | null;
} {
  const acquiredRef = useRef(false);

  useEffect(() => {
    if (!enabled) {
      if (acquiredRef.current) {
        asterTwapsStore.release();
        acquiredRef.current = false;
      }
      return;
    }
    asterTwapsStore.acquire();
    acquiredRef.current = true;
    return () => {
      asterTwapsStore.release();
      acquiredRef.current = false;
    };
  }, [enabled]);

  const state: ServerTwapsState = useSyncExternalStore(
    enabled ? asterTwapsStore.subscribe : subscribeNone,
    enabled ? asterTwapsStore.getSnapshot : () => EMPTY_SERVER_TWAPS_STATE,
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
