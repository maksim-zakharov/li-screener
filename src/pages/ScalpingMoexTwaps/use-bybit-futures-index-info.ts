// @ts-nocheck
import { useEffect, useState } from 'react';
import type { BybitIndexPriceComponentsSnapshot } from '../../api/common/cex/bybit/bybit-index-price-components';
import type { BybitFuturesTicker } from '../../api/common/cex/bybit/bybit.models';
import { bybitService, transformBybitLinearTicker24hResponse } from '../../api/common/cex/bybit/bybit.service';

/** Сводка по linear-фьючерсу для карточки над графиком. */
export interface BybitFuturesIndexInfo {
  /** Тикер фьючерса */
  symbol: string;
  /** Last / mark / index / funding из market/tickers */
  ticker: BybitFuturesTicker | null;
  /** Состав индекса (биржи и веса) */
  index: BybitIndexPriceComponentsSnapshot | null;
}

const POLL_MS = 30_000;

function parseTickerRow(raw: unknown): BybitFuturesTicker | null {
  const row = transformBybitLinearTicker24hResponse(raw);
  if (row == null || typeof row !== 'object') {
    return null;
  }
  return row as BybitFuturesTicker;
}

/**
 * Поллит тикер и состав индекса выбранного Bybit linear-символа.
 * При `enabled=false` или пустом символе состояние сбрасывается.
 */
export function useBybitFuturesIndexInfo(symbol: string, enabled: boolean): {
  data: BybitFuturesIndexInfo | null;
  loading: boolean;
  error: string | null;
} {
  const [data, setData] = useState<BybitFuturesIndexInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sym = symbol.trim().toUpperCase();
    if (!enabled || !sym) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    let timerId = 0;

    const load = async (isFirst: boolean) => {
      if (isFirst) {
        setLoading(true);
      }
      try {
        const [tickerResult, index] = await Promise.all([
          bybitService.fetchLinearMarketTicker(sym),
          bybitService.fetchIndexPriceComponents(sym),
        ]);
        if (cancelled) {
          return;
        }
        const ticker =
          'data' in tickerResult ? parseTickerRow(tickerResult.data) : null;
        setData({ symbol: sym, ticker, index });
        setError(null);
      } catch (e) {
        if (cancelled) {
          return;
        }
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled && isFirst) {
          setLoading(false);
        }
      }
    };

    void load(true);
    timerId = window.setInterval(() => {
      void load(false);
    }, POLL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timerId);
    };
  }, [enabled, symbol]);

  return { data, loading, error };
}
