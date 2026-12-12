// @ts-nocheck
import type { AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';

/**
 * Для Aster/Binance: в UI `volume` = номинал USDT (серверное `notional`),
 * если номинал есть. Иначе оставляем лоты (старые снимки / без цены).
 */
export function mapCexTwapPatternToNotionalDisplay(item: AlorServerTwapPattern): AlorServerTwapPattern {
  const notional = item.notional;
  if (typeof notional === 'number' && Number.isFinite(notional) && notional > 0) {
    return { ...item, volume: notional };
  }
  return item;
}

/** Маппинг списка TWAP для отображения по номиналу. */
export function mapCexTwapPatternsToNotionalDisplay(
  items: readonly AlorServerTwapPattern[],
): AlorServerTwapPattern[] {
  return items.map(mapCexTwapPatternToNotionalDisplay);
}
