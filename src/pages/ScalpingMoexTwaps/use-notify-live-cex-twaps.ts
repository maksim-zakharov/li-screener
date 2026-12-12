// @ts-nocheck
import { useEffect, useRef } from 'react';
import { isTelegramBotConfiguredInLocalStorage } from '../../CryptoArbs/telegramConfigured';
import type { CexTwapSymbolListFilters } from './cex-twap-symbol-list';
import { cexTwapsStoreFor } from './cex-twap-store-registry';
import type { TwapStatsExchange } from './futures-day-stats';
import { passesTwapMinDuration } from './twap-filters';
import {
  collectLiveServerTwapKeys,
  findNewlyLiveServerTwaps,
  notifyServerTwapTelegram,
  serverTwapPatternKey,
} from './server-twap-telegram';

/**
 * Telegram-алерты по новым live TWAP без React-ререндеров страницы:
 * читает внешний стор напрямую в подписке.
 */
export function useNotifyLiveCexTwaps(
  exchange: TwapStatsExchange,
  filters: CexTwapSymbolListFilters,
  ready: boolean,
  resetKey: string,
): void {
  const seededRef = useRef(false);
  const seenLiveKeysRef = useRef<Set<string>>(new Set());
  const lastResetKeyRef = useRef(resetKey);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  useEffect(() => {
    if (lastResetKeyRef.current === resetKey) return;
    lastResetKeyRef.current = resetKey;
    seededRef.current = false;
    seenLiveKeysRef.current = new Set();
  }, [resetKey]);

  useEffect(() => {
    if (!ready) return;
    if (!isTelegramBotConfiguredInLocalStorage()) return;

    const store = cexTwapsStoreFor(exchange);

    const check = () => {
      const { minVolume, minDurationSec } = filtersRef.current;
      const items = store.getSnapshot().items.filter(
        (item) =>
          (!(minVolume > 0) || item.volume >= minVolume) &&
          passesTwapMinDuration(item.startTime, item.lastTime, minDurationSec),
      );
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
    };

    check();
    return store.subscribe(check);
  }, [exchange, ready, resetKey]);
}
