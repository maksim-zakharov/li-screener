// @ts-nocheck
import { useEffect, useRef } from 'react';
import type { AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import { isTelegramBotConfiguredInLocalStorage } from '../../CryptoArbs/telegramConfigured';
import {
  collectLiveServerTwapKeys,
  findNewlyLiveServerTwaps,
  notifyServerTwapTelegram,
  serverTwapPatternKey,
} from './server-twap-telegram';

/**
 * Уведомляет в Telegram о новых активных TWAP.
 * При первом готовом снимке (и при смене resetKey) только засевает уже живые — без спама.
 * Дальше — алерт на каждый новый live-паттерн, если в настройках заданы user/token.
 */
export function useNotifyLiveServerTwaps(
  items: readonly AlorServerTwapPattern[],
  ready: boolean,
  /** Сброс «уже видели» (например, отпечаток фильтров) */
  resetKey: string = '',
): void {
  const seededRef = useRef(false);
  const seenLiveKeysRef = useRef<Set<string>>(new Set());
  const lastResetKeyRef = useRef(resetKey);

  useEffect(() => {
    if (lastResetKeyRef.current === resetKey) return;
    lastResetKeyRef.current = resetKey;
    seededRef.current = false;
    seenLiveKeysRef.current = new Set();
  }, [resetKey]);

  useEffect(() => {
    if (!ready) return;
    if (!isTelegramBotConfiguredInLocalStorage()) return;

    const nowMs = Date.now();
    if (!seededRef.current) {
      seenLiveKeysRef.current = collectLiveServerTwapKeys(items, nowMs);
      seededRef.current = true;
      return;
    }

    const newlyLive = findNewlyLiveServerTwaps(items, seenLiveKeysRef.current, nowMs);
    for (const item of newlyLive) {
      seenLiveKeysRef.current.add(serverTwapPatternKey(item));
      notifyServerTwapTelegram(item);
    }
  }, [items, ready, resetKey]);
}
