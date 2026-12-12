// @ts-nocheck
import type { AlorServerTwapPattern } from '../../../api/private-ws/alor-moex.ws-client';
import { formatTwapListMainLine } from '../../../pages/ScalpingMoexTwaps/twap-list-canvas-draw';

/** Плашка активного TWAP для оверлея графика (как строка списка TWAP). */
export interface ChartActiveTwapBadge {
  /** Стабильный ключ */
  key: string;
  /** Тикер серверного TWAP */
  symbol: string;
  /** Сторона */
  side: 'buy' | 'sell';
  /** Объём клипа */
  volume: number;
  /** Номинал клипа USDT (Aster/Binance), если есть */
  notional?: number;
  /** Интервал, ms */
  intervalMs: number;
  /** Число ударов */
  count: number;
  /** Старт серии, ms */
  startTime: number;
  /** Последний удар, ms */
  lastTime: number;
}

/**
 * Основная строка плашки: `12:00:00→12:01:00 · 100 / 2.0с · 3.0k/мин`
 * (при notional — `USDT 1.0k … · USDT 3.0k/мин`).
 */
export function formatChartActiveTwapMainLine(
  pattern: Pick<AlorServerTwapPattern, 'startTime' | 'lastTime' | 'volume' | 'intervalMs' | 'notional'>,
): string {
  return formatTwapListMainLine(pattern);
}
