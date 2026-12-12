// @ts-nocheck
import {
  countScalpingOrderbookPriceDecimals,
  inferScalpingOrderbookFillTick,
} from '../Scalping/scalping-orderbook-draw';
import type { ReplayTradeCandle } from './replay-trades-candles';

/**
 * Шаг и число знаков цены: явный minstep с API, иначе инференс по OHLC свечей.
 */
export function resolveReplayChartPriceFormat(
  candles: readonly ReplayTradeCandle[],
  priceTick?: number | null,
): {
  /** Число знаков */
  precision: number;
  /** minMove */
  minMove: number;
} {
  if (priceTick != null && Number.isFinite(priceTick) && priceTick > 0) {
    const precision = countScalpingOrderbookPriceDecimals(priceTick);
    return { precision, minMove: priceTick };
  }
  const prices: number[] = [];
  for (const candle of candles) {
    for (const value of [candle.open, candle.high, candle.low, candle.close]) {
      if (Number.isFinite(value) && value > 0) prices.push(value);
    }
  }
  const tick = inferScalpingOrderbookFillTick(prices);
  const precision = countScalpingOrderbookPriceDecimals(tick);
  const minMove = tick > 0 ? tick : 1;
  return { precision, minMove };
}
