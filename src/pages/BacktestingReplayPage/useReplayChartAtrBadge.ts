// @ts-nocheck
import { useEffect, useRef, useState } from 'react';

import type { DataService } from '@/api/common/data.service';

import { fetchBacktestingTest3Candles } from '../BacktestingTest3Page/backtesting-test3-api';
import type { BacktestingTest3Candle } from '../BacktestingTest3Page/backtesting-test3-atrp';
import {
  buildChartAtrBadgeSnapshot,
  resolveChartAtrFromSec,
  type ChartAtrBadgeSnapshot,
  type ChartAtrResolution,
} from '../../components/TWChart/modules/chart-atr/chart-atr';

/** Снимок + загрузка для бейджа ATR в реплее. */
export interface UseReplayChartAtrBadgeResult {
  /** Снимок для бейджа */
  snapshot: ChartAtrBadgeSnapshot | null;
  /** Идёт загрузка свечей */
  isLoading: boolean;
}

/**
 * ATR для реплея: окно баров до asOfMs (день реплея), сравнение хода дня с ATR.
 * Текущая цена — с стакана/playhead (не live M1).
 */
export function useReplayChartAtrBadge(
  dataService: DataService | null | undefined,
  ticker: string,
  enabled: boolean,
  resolution: ChartAtrResolution,
  period: number,
  /** Время «сейчас» реплея (playhead) для среза свечей и сессии */
  asOfMs: number,
  currentPrice: number | null,
  /** Ключ перезагрузки (symbol+day) — без тиков playhead */
  reloadKey: string,
): UseReplayChartAtrBadgeResult {
  const [snapshot, setSnapshot] = useState<ChartAtrBadgeSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const asOfMsRef = useRef(asOfMs);
  asOfMsRef.current = asOfMs;
  const currentPriceRef = useRef(currentPrice);
  currentPriceRef.current = currentPrice;
  const candlesRef = useRef<{
    atr: BacktestingTest3Candle[];
    daily: BacktestingTest3Candle[];
    asOfSec: number;
  } | null>(null);

  useEffect(() => {
    if (!enabled || !dataService || !ticker || !reloadKey) {
      candlesRef.current = null;
      setSnapshot(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    const asOfSec = Math.floor((asOfMsRef.current > 0 ? asOfMsRef.current : Date.now()) / 1000);

    const load = async () => {
      setIsLoading(true);
      const atrFrom = resolveChartAtrFromSec(asOfSec, resolution, period);
      const dailyFrom = asOfSec - Math.max(period * 2 + 5, 40) * 86400;
      try {
        const [atrCandles, dailyCandles] = await Promise.all([
          fetchBacktestingTest3Candles(dataService, ticker, resolution, atrFrom, asOfSec),
          resolution === 'D'
            ? Promise.resolve(null)
            : fetchBacktestingTest3Candles(dataService, ticker, 'D', dailyFrom, asOfSec),
        ]);
        if (cancelled) return;
        const daily = dailyCandles ?? atrCandles;
        candlesRef.current = { atr: atrCandles, daily, asOfSec };
        setSnapshot(
          buildChartAtrBadgeSnapshot(
            atrCandles,
            daily,
            resolution,
            period,
            asOfSec,
            currentPriceRef.current,
          ),
        );
      } catch {
        if (!cancelled) {
          candlesRef.current = null;
          setSnapshot(null);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [dataService, ticker, enabled, resolution, period, reloadKey]);

  // Пересчёт % ATR при движении playhead / стакана.
  useEffect(() => {
    if (!enabled) return;
    const cached = candlesRef.current;
    if (!cached) return;
    setSnapshot(
      buildChartAtrBadgeSnapshot(
        cached.atr,
        cached.daily,
        resolution,
        period,
        cached.asOfSec,
        currentPrice,
      ),
    );
  }, [enabled, currentPrice, resolution, period]);

  return { snapshot, isLoading };
}
