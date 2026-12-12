// @ts-nocheck
import { TelegramNotificationsService } from '../../api/telegramNotifications.service';
import { isTelegramBotConfiguredInLocalStorage } from '../../CryptoArbs/telegramConfigured';
import { formatScalpingOrderbookQty } from '../Scalping/scalping-orderbook-draw';
import type { MoexDensityLevel } from './detection/moex-density-detection';

/** Не чаще раза в 5 минут на один price+side тикера */
export const MOEX_DENSITY_TELEGRAM_INTERVAL_MS = 5 * 60_000;

const telegramService = new TelegramNotificationsService();

/**
 * Подпись статуса плотности для Telegram.
 */
function formatDensityStatusRu(changeKind: MoexDensityLevel['changeKind']): string {
  if (changeKind === 'eaten') return 'проели';
  if (changeKind === 'removed') return 'сняли';
  if (changeKind === 'eating') return 'проедают';
  return 'активна';
}

/**
 * Формирует HTML-текст алерта о плотности.
 */
export function buildMoexDensityTelegramMessage(symbol: string, density: MoexDensityLevel): string {
  const sideRu = density.side === 'bid' ? 'bid' : 'ask';
  const current = formatScalpingOrderbookQty(density.volume) || String(density.volume);
  const initial = formatScalpingOrderbookQty(density.initialVolume) || String(density.initialVolume);
  const reduced = Math.min(100, density.eatenPercent + density.removedPercent);
  const lines = [
    `<b>Плотность · ${escapeHtml(symbol)}</b>`,
    `${sideRu} @ ${escapeHtml(String(density.price))} · ${escapeHtml(current)}/${escapeHtml(initial)} лот (${reduced.toFixed(1)}%) · ${formatDensityStatusRu(density.changeKind)}`,
  ];
  if (density.eatenPercent > 0 || density.removedPercent > 0) {
    const parts: string[] = [];
    if (density.eatenPercent > 0) {
      parts.push(`проели ${density.eatenPercent.toFixed(1)}%`);
    }
    if (density.removedPercent > 0) {
      parts.push(`сняли ${density.removedPercent.toFixed(1)}%`);
    }
    lines.push(parts.join(' · '));
  }
  return lines.join('\n');
}

/**
 * Шлёт в Telegram активные плотности, не чаще intervalMs на ключ.
 */
export function notifyMoexDensityTelegram(
  symbol: string,
  densities: readonly MoexDensityLevel[],
  options: {
    /** Интервал троттлинга, ms */
    intervalMs?: number;
  } = {},
): void {
  if (!symbol.trim() || !isTelegramBotConfiguredInLocalStorage()) {
    return;
  }

  const intervalMs = options.intervalMs ?? MOEX_DENSITY_TELEGRAM_INTERVAL_MS;

  for (const density of densities) {
    void telegramService.sendMessage({
      text: buildMoexDensityTelegramMessage(symbol, density),
      parseMode: 'HTML',
      throttleKey: `moex-scalping-density:${symbol}:${density.side}:${density.price}`,
      throttleIntervalMs: intervalMs,
    });
  }
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
