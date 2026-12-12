// @ts-nocheck
import { useEffect, useRef, useSyncExternalStore } from 'react';

import { useDataService } from '../../api/market-clients';
import type { AlorServerIceLevel } from '../../api/private-ws/alor-moex.ws-client';
import {
  EMPTY_SERVER_ICES_STATE,
  serverIcesStore,
  type ServerIcesState,
} from './server-ices.store';

export { fetchAlorServerIces, mergeIceUpdate } from './server-ices.store';

const subscribeNone = (): (() => void) => () => undefined;

/**
 * Хук серверных ice: внешний стор (REST + live WS).
 * items — за день (живые и умершие), список UI фильтрует active сам.
 */
export function useServerIces(enabled: boolean = true): {
  /** День MSK */
  day: string;
  /** Ice за день (active + finished) */
  items: AlorServerIceLevel[];
  /** Загрузка */
  loading: boolean;
  /** Ошибка */
  error: string | null;
} {
  const dataService = useDataService();
  const acquiredRef = useRef(false);

  useEffect(() => {
    if (!enabled || !dataService) {
      if (acquiredRef.current) {
        serverIcesStore.release();
        acquiredRef.current = false;
      }
      return;
    }
    serverIcesStore.acquire(dataService);
    acquiredRef.current = true;
    return () => {
      serverIcesStore.release();
      acquiredRef.current = false;
    };
  }, [enabled, dataService]);

  const state: ServerIcesState = useSyncExternalStore(
    enabled ? serverIcesStore.subscribe : subscribeNone,
    enabled ? serverIcesStore.getSnapshot : () => EMPTY_SERVER_ICES_STATE,
    () => EMPTY_SERVER_ICES_STATE,
  );

  return {
    day: state.day,
    items: state.items as AlorServerIceLevel[],
    loading: state.loading,
    error: state.error,
  };
}
