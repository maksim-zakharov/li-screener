// @ts-nocheck
import { useCallback, useRef, useSyncExternalStore } from 'react';

import {
  EMPTY_REPLAY_SESSION_STATE,
  replaySessionStore,
  type ReplaySessionState,
} from './replay-session.store';

/**
 * Подписка на срез стора реплея.
 * Ререндер только если selector вернул другое значение (Object.is).
 */
export function useReplaySessionStore<T>(
  selector: (state: ReplaySessionState) => T,
): T {
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const selectedRef = useRef<T>(selector(replaySessionStore.getSnapshot()));

  const subscribe = useCallback((onStoreChange: () => void) => {
    return replaySessionStore.subscribe(() => {
      const next = selectorRef.current(replaySessionStore.getSnapshot());
      if (!Object.is(selectedRef.current, next)) {
        selectedRef.current = next;
        onStoreChange();
      }
    });
  }, []);

  const getSnapshot = useCallback(() => selectedRef.current, []);

  const getServerSnapshot = useCallback(() => {
    return selectorRef.current(EMPTY_REPLAY_SESSION_STATE);
  }, []);

  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
