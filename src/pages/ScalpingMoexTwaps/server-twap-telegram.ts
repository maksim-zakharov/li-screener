// @ts-nocheck
import { TelegramNotificationsService } from '../../api/telegramNotifications.service';
import type { AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import { isTelegramBotConfiguredInLocalStorage } from '../../CryptoArbs/telegramConfigured';
import { formatScalpingOrderbookQty } from '../Scalping/scalping-orderbook-draw';
import { isServerTwapLive } from './server-twap-live';
import { isTwapNotionalVolume } from './twap-list-canvas-draw';

/** Защитный троттлинг на один ключ паттерна (сек). */
export const SERVER_TWAP_TELEGRAM_THROTTLE_MS = 60_000;

const telegramService = new TelegramNotificationsService();

/**
 * Стабильный ключ серверного TWAP-паттерна.
 */
export function serverTwapPatternKey(item: Pick<AlorServerTwapPattern, 'symbol' | 'side' | 'volume' | 'startTime' | 'intervalMs'>): string {
  return `${item.symbol}:${item.side}:${item.volume}:${item.startTime}:${item.intervalMs}`;
}

/**
 * Ключи всех живых TWAP в списке.
 */
export function collectLiveServerTwapKeys(
  items: readonly AlorServerTwapPattern[],
  nowMs: number = Date.now(),
): Set<string> {
  const keys = new Set<string>();
  for (const item of items) {
    if (isServerTwapLive(item, nowMs)) {
      keys.add(serverTwapPatternKey(item));
    }
  }
  return keys;
}

/**
 * Живые TWAP, которых ещё не было в alreadySeen (новые активные).
 */
export function findNewlyLiveServerTwaps(
  items: readonly AlorServerTwapPattern[],
  alreadySeen: ReadonlySet<string>,
  nowMs: number = Date.now(),
): AlorServerTwapPattern[] {
  const result: AlorServerTwapPattern[] = [];
  for (const item of items) {
    if (!isServerTwapLive(item, nowMs)) continue;
    const key = serverTwapPatternKey(item);
    if (!alreadySeen.has(key)) {
      result.push(item);
    }
  }
  return result;
}

/**
 * HTML-текст алерта о новом активном серверном TWAP.
 */
export function buildServerTwapTelegramMessage(item: AlorServerTwapPattern): string {
  const isSell = String(item.side).toLowerCase() === 'sell';
  const sideRu = isSell ? 'Продажа' : 'Покупка';
  const sideDot = isSell ? '🔴' : '🟢';
  const volumeRaw = formatScalpingOrderbookQty(item.volume) || String(item.volume);
  const volume = isTwapNotionalVolume(item) ? `USDT ${volumeRaw}` : volumeRaw;
  const intervalSec = (item.intervalMs / 1000).toFixed(1);
  return [
    `${sideDot} <b>TWAP · ${escapeHtml(item.symbol)}</b>`,
    `${sideRu} по ${escapeHtml(volume)} каждые ${intervalSec}с ×${item.count} · LIVE`,
  ].join('\n');
}

/**
 * Шлёт в Telegram уведомление о новом активном TWAP (если бот настроен).
 */
export function notifyServerTwapTelegram(item: AlorServerTwapPattern): void {
  if (!item.symbol?.trim() || !isTelegramBotConfiguredInLocalStorage()) {
    return;
  }
  void telegramService.sendMessage({
    text: buildServerTwapTelegramMessage(item),
    parseMode: 'HTML',
    throttleKey: `server-twap:${serverTwapPatternKey(item)}`,
    throttleIntervalMs: SERVER_TWAP_TELEGRAM_THROTTLE_MS,
  });
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
