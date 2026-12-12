// @ts-nocheck
import { useEffect, useMemo, useState } from 'react';
import { useAppSelector } from '../../store';
import { fetchBacktestingTest3Candles } from '../../pages/BacktestingTest3Page/backtesting-test3-api';
import type { AlorServerSizeHit, AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import type { ReplayTradeCandle } from '../../pages/BacktestingReplayPage/replay-trades-candles';
import { toMoexAlgoPatterns } from './twap-chart-algos';
import { extendCandlesForAlgoHits, twapPatternsEpoch } from './twap-chart-candles';
import { useDataService } from '../../api/market-clients';

const CANDLE_REFRESH_MS = 30_000;
const CANDLE_RESOLUTION = '1';
/** Дебаунс перезагрузки свечей при появлении/росте TWAP. */
const PATTERN_CANDLE_RELOAD_DEBOUNCE_MS = 400;

/**
 * Границы торгового дня YYYY-MM-DD в MSK → unix sec.
 */
export function dayBoundsMskSec(day: string): { fromSec: number; toSec: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const fromMs = Date.parse(`${day}T00:00:00+03:00`);
  if (!Number.isFinite(fromMs)) return null;
  const fromSec = Math.floor(fromMs / 1000);
  const toSec = Math.min(Math.floor(Date.now() / 1000) + 60, fromSec + 86400);
  return { fromSec, toSec };
}

/**
 * Свечи 1m за день + алгосы в формате реплея (L/S маркеры).
 * При новых TWAP / росте count — догружает свечи и достраивает минуты ударов.
 */
export function useTwapChartData(
  symbol: string,
  day: string,
  patterns: readonly AlorServerTwapPattern[],
  sizes: readonly AlorServerSizeHit[] = [],
): {
  /** Свечи для маркеров (с заглушками на минуты ударов) */
  candles: ReplayTradeCandle[];
  /** TWAP как MoexAlgoPattern */
  algos: MoexAlgoPattern[];
  /** Playhead = сейчас */
  playheadMs: number;
  /** Идёт загрузка свечей */
  candlesLoading: boolean;
} {
  const dataService = useDataService();
  const [candles, setCandles] = useState<ReplayTradeCandle[]>([]);
  const [candlesLoading, setCandlesLoading] = useState(false);
  const [playheadMs, setPlayheadMs] = useState(() => Date.now());

  const algos = useMemo(() => toMoexAlgoPatterns(patterns), [patterns]);
  const patternsEpoch = useMemo(() => twapPatternsEpoch(patterns), [patterns]);
  const sizeTimesMs = useMemo(() => sizes.map((hit) => hit.timeMs), [sizes]);
  const sizesEpoch = useMemo(
    () =>
      sizes
        .map((hit) => `${hit.side}:${hit.qty}:${hit.timeMs}`)
        .sort()
        .join('|'),
    [sizes],
  );

  useEffect(() => {
    if (!dataService || !symbol || !day) {
      setCandles([]);
      return;
    }
    const bounds = dayBoundsMskSec(day);
    if (!bounds) {
      setCandles([]);
      return;
    }

    let cancelled = false;

    const load = async (showLoading: boolean) => {
      if (showLoading) setCandlesLoading(true);
      try {
        const rows = await fetchBacktestingTest3Candles(
          dataService,
          symbol,
          CANDLE_RESOLUTION,
          bounds.fromSec,
          Math.min(Math.floor(Date.now() / 1000) + 60, bounds.fromSec + 86400),
        );
        if (cancelled) return;
        setCandles(
          rows.map((row) => ({
            time: row.time,
            open: row.open,
            high: row.high,
            low: row.low,
            close: row.close,
            volume: 0,
          })),
        );
        setPlayheadMs(Date.now());
      } catch {
        if (!cancelled) setCandles([]);
      } finally {
        if (!cancelled && showLoading) setCandlesLoading(false);
      }
    };

    void load(true);
    const intervalId = window.setInterval(() => {
      void load(false);
    }, CANDLE_REFRESH_MS);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [dataService, symbol, day]);

  /** Новые/обновлённые TWAP / sizes — сразу догружаем свечи (дебаунс). */
  useEffect(() => {
    if (!dataService || !symbol || !day || (!patternsEpoch && !sizesEpoch)) return;
    const bounds = dayBoundsMskSec(day);
    if (!bounds) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const rows = await fetchBacktestingTest3Candles(
            dataService,
            symbol,
            CANDLE_RESOLUTION,
            bounds.fromSec,
            Math.min(Math.floor(Date.now() / 1000) + 60, bounds.fromSec + 86400),
          );
          if (cancelled) return;
          setCandles(
            rows.map((row) => ({
              time: row.time,
              open: row.open,
              high: row.high,
              low: row.low,
              close: row.close,
              volume: 0,
            })),
          );
          setPlayheadMs(Date.now());
        } catch {
          // оставляем предыдущие свечи
        }
      })();
    }, PATTERN_CANDLE_RELOAD_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [dataService, symbol, day, patternsEpoch, sizesEpoch]);

  const chartCandles = useMemo(
    () => extendCandlesForAlgoHits(candles, algos, sizeTimesMs),
    [candles, algos, sizeTimesMs],
  );

  return { candles: chartCandles, algos, playheadMs, candlesLoading };
}
