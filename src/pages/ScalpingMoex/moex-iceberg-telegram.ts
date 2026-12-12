// @ts-nocheck
import { TelegramNotificationsService } from '../../api/telegramNotifications.service';
import { isTelegramBotConfiguredInLocalStorage } from '../../CryptoArbs/telegramConfigured';
import { formatScalpingOrderbookQty } from '../Scalping/scalping-orderbook-draw';
import type { MoexIcebergCandidate } from './detection/moex-iceberg-detection';

/** Не чаще раза в 5 минут на один price+side тикера */
export const MOEX_ICEBERG_TELEGRAM_INTERVAL_MS = 5 * 60_000;

const telegramService = new TelegramNotificationsService();

/**
 * Формирует HTML-текст алерта об айсберге.
 */
export function buildMoexIcebergTelegramMessage(
  symbol: string,
  iceberg: MoexIcebergCandidate,
): string {
  const sideRu = iceberg.side === 'bid' ? 'bid' : 'ask';
  const cluster = formatScalpingOrderbookQty(iceberg.clusterVolume) || String(iceberg.clusterVolume);
  const full =
    formatScalpingOrderbookQty(iceberg.estimatedFullVolume) || String(iceberg.estimatedFullVolume);
  return [
    `<b>Айсберг · ${escapeHtml(symbol)}</b>`,
    `${sideRu} @ ${escapeHtml(String(iceberg.price))} · ${escapeHtml(cluster)}/${escapeHtml(full)} (${iceberg.percentFilled.toFixed(1)}%)`,
  ].join('\n');
}

/**
 * Шлёт в Telegram активные айсберги, не чаще intervalMs на ключ.
 */
export function notifyMoexIcebergTelegram(
  symbol: string,
  icebergs: readonly MoexIcebergCandidate[],
  options: {
    /** Интервал троттлинга, ms */
    intervalMs?: number;
  } = {},
): void {
  if (!symbol.trim() || !isTelegramBotConfiguredInLocalStorage()) {
    return;
  }

  const intervalMs = options.intervalMs ?? MOEX_ICEBERG_TELEGRAM_INTERVAL_MS;

  for (const iceberg of icebergs) {
    void telegramService.sendMessage({
      text: buildMoexIcebergTelegramMessage(symbol, iceberg),
      parseMode: 'HTML',
      throttleKey: `moex-scalping-iceberg:${symbol}:${iceberg.side}:${iceberg.price}`,
      throttleIntervalMs: intervalMs,
    });
  }
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
