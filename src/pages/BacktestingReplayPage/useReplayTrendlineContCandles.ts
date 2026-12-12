// @ts-nocheck
import { useEffect, useState } from 'react';

import type { DataService } from '@/api/common/data.service';

import { fetchBacktestingTest3Candles } from '../BacktestingTest3Page/backtesting-test3-api';
import type { BacktestingTest3Candle } from '../BacktestingTest3Page/backtesting-test3-atrp';

/** Lookback 15m/5m как в реплее авто-наклонок. */
const LOOKBACK_SEC = 16 * 86400;

export interface ReplayTrendlineContCandles {
  /** 15m */
  m15: BacktestingTest3Candle[];
  /** 5m */
  m5: BacktestingTest3Candle[];
  /** Идёт загрузка */
  isLoading: boolean;
}

/**
 * Свечи 15m/5m для стратегии «Наклонка RR≥1».
 */
export function useReplayTrendlineContCandles(
  dataService: DataService | null | undefined,
  ticker: string,
  enabled: boolean,
  /** Конец дня реплея, ms */
  asOfMs: number,
  reloadKey: string,
): ReplayTrendlineContCandles {
  const [m15, setM15] = useState<BacktestingTest3Candle[]>([]);
  const [m5, setM5] = useState<BacktestingTest3Candle[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!enabled || !dataService || !ticker || !reloadKey || !(asOfMs > 0)) {
      setM15([]);
      setM5([]);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    const asOfSec = Math.floor(asOfMs / 1000);
    const fromSec = asOfSec - LOOKBACK_SEC;

    const load = async () => {
      setIsLoading(true);
      try {
        const [next15, next5] = await Promise.all([
          fetchBacktestingTest3Candles(dataService, ticker, '15', fromSec, asOfSec),
          fetchBacktestingTest3Candles(dataService, ticker, '5', fromSec, asOfSec),
        ]);
        if (cancelled) return;
        setM15(next15);
        setM5(next5.length ? next5 : next15);
      } catch {
        if (!cancelled) {
          setM15([]);
          setM5([]);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [dataService, ticker, enabled, asOfMs, reloadKey]);

  return { m15, m5, isLoading };
}
