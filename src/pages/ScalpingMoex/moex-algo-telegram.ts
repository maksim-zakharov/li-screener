// @ts-nocheck
import { TelegramNotificationsService } from '../../api/telegramNotifications.service';
import { isTelegramBotConfiguredInLocalStorage } from '../../CryptoArbs/telegramConfigured';
import { formatScalpingOrderbookQty } from '../Scalping/scalping-orderbook-draw';
import type { MoexAlgoPattern } from './detection/moex-algo-detection';

/** Мин. длина серии для Telegram-алерта */
export const MOEX_ALGO_TELEGRAM_MIN_COUNT = 10;
/** Не чаще раза в 5 минут на один volume+side тикера */
export const MOEX_ALGO_TELEGRAM_INTERVAL_MS = 5 * 60_000;

const telegramService = new TelegramNotificationsService();

/**
 * Формирует HTML-текст алерта о алгосе.
 */
export function buildMoexAlgoTelegramMessage(symbol: string, algo: MoexAlgoPattern): string {
  const sideRu = algo.side === 'buy' ? 'покупка' : 'продажа';
  const volume = formatScalpingOrderbookQty(algo.volume) || String(algo.volume);
  const intervalSec = (algo.intervalMs / 1000).toFixed(1);
  return [
    `<b>TWAP · ${escapeHtml(symbol)}</b>`,
    `${sideRu} по ${escapeHtml(volume)} каждые ${intervalSec}с ×${algo.count}`,
  ].join('\n');
}

/**
 * Шлёт в Telegram активные алгосы с серией ≥ minCount, не чаще intervalMs на ключ.
 */
export function notifyMoexAlgoTelegram(
  symbol: string,
  algos: readonly MoexAlgoPattern[],
  options: {
    /** Мин. длина серии */
    minCount?: number;
    /** Интервал троттлинга, ms */
    intervalMs?: number;
  } = {},
): void {
  if (!symbol.trim() || !isTelegramBotConfiguredInLocalStorage()) {
    return;
  }

  const minCount = options.minCount ?? MOEX_ALGO_TELEGRAM_MIN_COUNT;
  const intervalMs = options.intervalMs ?? MOEX_ALGO_TELEGRAM_INTERVAL_MS;

  for (const algo of algos) {
    if (!algo.active || algo.count < minCount) {
      continue;
    }
    /** Не чаще периода самого алгоса (и не чаще выбранного шага в настройках). */
    const throttleMs = Math.max(intervalMs, Math.round(algo.intervalMs));
    void telegramService.sendMessage({
      text: buildMoexAlgoTelegramMessage(symbol, algo),
      parseMode: 'HTML',
      throttleKey: `moex-scalping-algo:${symbol}:${algo.side}:${buildMoexAlgoVolumeKey(algo.volume)}:${algo.intervalMs}`,
      throttleIntervalMs: throttleMs,
    });
  }
}

/**
 * Ключ объёма для троттлинга/React key: компактный формат (2.6K), чтобы 2621 и 2622 считались одним алгосом.
 */
export function buildMoexAlgoVolumeKey(volume: number): string {
  return formatScalpingOrderbookQty(volume) || String(volume);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
