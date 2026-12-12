// @ts-nocheck
import { useEffect, useState } from 'react';
import { bitgetFuturesService } from '../../api/common/cex/bitget/bitget-futures.service';
import { gateFuturesService } from '../../api/common/cex/gate/gate-futures.service';
import {
  fetchAsterFuturesTickers,
  fetchBinanceFuturesTickers,
  fetchBitgetFuturesTickers,
  fetchBybitFuturesTickers,
  fetchBybitSpotTickers,
  fetchGateFuturesTickers,
  fetchHyperliquidFuturesTickers,
} from '../../api/exchange-futures-tickers.fetchers';
import {
  dayStatsFromTickerRows,
  type FuturesDayStat,
  type FuturesDayTickerRow,
  type TwapStatsExchange,
} from './futures-day-stats';

export type { TwapStatsExchange };

/** Как часто обновлять last / 24ч % и оборот. Бэкенд кэширует Binance 24hr на 10 с. */
const POLL_MS = 15_000;

/** Тикеры 24ч для колонок списка. null — у биржи нет источника. */
export function fetchExchangeDayTickers(exchange: TwapStatsExchange): Promise<FuturesDayTickerRow[]> | null {
  switch (exchange) {
    case 'BINANCE':
      return fetchBinanceFuturesTickers();
    case 'ASTER':
      return fetchAsterFuturesTickers();
    case 'BYBIT':
      return fetchBybitFuturesTickers();
    case 'BYBIT_SPOT':
      return fetchBybitSpotTickers();
    case 'GATE':
      return fetchGateFuturesTickers();
    case 'GATE_SPOT':
      return gateFuturesService.fetchSpotTickersUsdt() as Promise<FuturesDayTickerRow[]>;
    case 'BITGET':
      return fetchBitgetFuturesTickers();
    case 'BITGET_SPOT':
      return bitgetFuturesService.fetchSpotTickersUsdt() as Promise<FuturesDayTickerRow[]>;
    case 'HYPERLIQUID':
      return fetchHyperliquidFuturesTickers();
    default:
      return null;
  }
}

/**
 * Карта symbol → 24ч % и оборот USDT.
 * Ключ — верхний регистр. Ошибка запроса оставляет предыдущую карту.
 */
export function useFuturesDayStats(
  exchange: TwapStatsExchange,
  enabled: boolean = true,
): Map<string, FuturesDayStat> {
  const [stats, setStats] = useState<Map<string, FuturesDayStat>>(() => new Map());

  useEffect(() => {
    if (!enabled) {
      setStats(new Map());
      return;
    }
    let cancelled = false;

    const load = () => {
      const request = fetchExchangeDayTickers(exchange);
      if (!request) {
        setStats(new Map());
        return;
      }
      void request
        .then((rows) => {
          if (cancelled) return;
          setStats(dayStatsFromTickerRows(rows, exchange));
        })
        .catch(() => {
          // Список тикеров остаётся без 24ч, если тикеры недоступны.
        });
    };

    load();
    const id = window.setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [enabled, exchange]);

  return stats;
}
