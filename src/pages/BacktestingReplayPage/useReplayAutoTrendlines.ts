// @ts-nocheck
import { useEffect, useMemo, useState } from 'react';

import type { DataService } from '@/api/common/data.service';

import { fetchBacktestingTest3Candles } from '../BacktestingTest3Page/backtesting-test3-api';
import type { BacktestingTest3Candle } from '../BacktestingTest3Page/backtesting-test3-atrp';
import {
  BACKTESTING_TEST3_TREND_ATR_PERIOD,
  BACKTESTING_TEST3_TREND_LOOKBACK_DAYS,
} from '../BacktestingTest3Page/backtesting-test3-config';
import {
  buildChartLevels,
  resolveTrendlineDrawUntilSec,
  type BacktestingTest3TrendlineOverlay,
} from '../BacktestingTest3Page/backtesting-test3-levels';
import { analyzeTrend } from '../BacktestingTest3Page/backtesting-test3-trend';
import {
  filterTechAnalysisOverlaysById,
  type ChartTechAnalysisFlags,
} from '../../components/TWChart/modules/chart-tech-analysis/chart-tech-analysis';
import type { UserDrawingTrendline } from '../../lwc-plugins/user-drawings';

/** Кэш свечей для walk-forward пересчёта наклонок. */
interface ReplayAutoTrendlineCandles {
  /** Дневки */
  daily: BacktestingTest3Candle[];
  /** 15m */
  m15: BacktestingTest3Candle[];
  /** 5m (или 15m fallback) */
  m5: BacktestingTest3Candle[];
}

/** 15m бар закрыт к asOf (как в trendlineCont). */
const M15_BAR_SEC = 15 * 60;
/** 5m бар закрыт к asOf. */
const M5_BAR_SEC = 5 * 60;

/**
 * Нужна ли загрузка авто-наклонок.
 */
export function isReplayAutoTrendlinesEnabled(flags: ChartTechAnalysisFlags): boolean {
  return (
    flags.showTaDayTrendlines ||
    flags.showTaWeekTrendlines ||
    flags.showTaRegression
  );
}

/**
 * Секунда asOf для геометрии свингов: срез по закрытой минутной свече.
 */
export function resolveReplayTrendlineAsOfSec(playheadMs: number): number {
  if (!(playheadMs > 0)) return 0;
  return Math.floor(playheadMs / 60_000) * 60;
}

/**
 * Правый край луча: max(p2, playhead), выровненный к шагу свечей графика.
 */
export function resolveReplayTrendlineRayToSec(
  playheadMs: number,
  chartStepSec: number,
  fallbackSec: number,
): number {
  if (!(playheadMs > 0)) return fallbackSec;
  const step = chartStepSec > 0 ? chartStepSec : 60;
  const stepMs = Math.max(1, Math.round(step * 1000));
  return (Math.floor(playheadMs / stepMs) * stepMs) / 1000;
}

/**
 * Оверлеи → линии для LWC: якоря p1/p2 сохраняются; луч — отдельно (rayTimeSec).
 */
export function mapReplayAutoTrendlinesToDrawings(
  overlays: readonly BacktestingTest3TrendlineOverlay[],
  flags: ChartTechAnalysisFlags,
  /** Правый край луча, sec */
  rayToSec: number,
): UserDrawingTrendline[] {
  const filtered = filterTechAnalysisOverlaysById(overlays, flags);
  const out: UserDrawingTrendline[] = [];
  for (const overlay of filtered) {
    const p1 = overlay.points?.[0];
    const p2 = overlay.points?.[1];
    if (!p1 || !p2) continue;
    if (!(p1.time > 0) || !(p2.time > 0)) continue;
    if (!(p1.price > 0) || !(p2.price > 0)) continue;
    const item: UserDrawingTrendline = {
      id: overlay.id,
      time1: p1.time,
      price1: p1.price,
      time2: p2.time,
      price2: p2.price,
      color: overlay.lineColor,
    };
    /** Луч до playhead, но не дальше конца свечи close-пробоя */
    let endSec = rayToSec;
    if (overlay.drawUntilSec != null) {
      endSec = Math.min(endSec, overlay.drawUntilSec);
    }
    if (endSec > p2.time) {
      item.rayTimeSec = endSec;
    }
    out.push(item);
  }
  return out;
}

/**
 * Собирает оверлеи Test3 на срез asOfSec (без look-ahead за asOf).
 */
export function buildReplayAutoTrendlineOverlays(
  daily: readonly BacktestingTest3Candle[],
  m15: readonly BacktestingTest3Candle[],
  m5: readonly BacktestingTest3Candle[],
  asOfSec: number,
): BacktestingTest3TrendlineOverlay[] {
  if (!(asOfSec > 0) || m15.length === 0) return [];
  const dailyCut = daily.filter((c) => c.time <= asOfSec);
  const m15Cut = m15.filter((c) => c.time + M15_BAR_SEC <= asOfSec);
  const m5Cut = m5.filter((c) => c.time + M5_BAR_SEC <= asOfSec);
  if (m15Cut.length === 0) return [];
  const fakeout = m5Cut.length ? m5Cut : m15Cut;
  const levels = buildChartLevels(dailyCut, m15Cut, asOfSec, fakeout);
  const trendlineOverlays = [...levels.trendlineOverlays];
    /** Подстраховка: обрезка луча по концу 15m close-пробоя */
  for (const line of trendlineOverlays) {
    const p1 = line.points?.[0];
    const p2 = line.points?.[1];
    if (!p1 || !p2) continue;
    const kind = line.id.endsWith('-high-tl')
      ? 'high'
      : line.id.endsWith('-low-tl')
        ? 'low'
        : null;
    if (!kind) continue;
    line.drawUntilSec = resolveTrendlineDrawUntilSec(p1, p2, m15Cut, asOfSec, kind);
  }
  const trend = analyzeTrend(
    m15Cut,
    BACKTESTING_TEST3_TREND_LOOKBACK_DAYS,
    BACKTESTING_TEST3_TREND_ATR_PERIOD,
    asOfSec,
  );
  if (trend?.regressionLine?.length === 2) {
    trendlineOverlays.push({
      id: 'mid-regression',
      lineColor: 'var(--tmp-38bdf8)',
      points: trend.regressionLine,
    });
  }
  return trendlineOverlays;
}

/**
 * Авто-наклонки Test3 для реплея: история до конца дня, геометрия — walk-forward по playhead.
 */
export function useReplayAutoTrendlines(
  dataService: DataService | null | undefined,
  ticker: string,
  flags: ChartTechAnalysisFlags,
  /** Текущий playhead реплея, ms */
  playheadMs: number,
  /** Конец дня — верхняя граница загрузки истории */
  historyToMs: number,
  reloadKey: string,
  /** Шаг свечей графика реплея (для правого края луча) */
  chartStepSec: number = 300,
): { lines: UserDrawingTrendline[]; isLoading: boolean } {
  const enabled = isReplayAutoTrendlinesEnabled(flags);
  const [candles, setCandles] = useState<ReplayAutoTrendlineCandles>({
    daily: [],
    m15: [],
    m5: [],
  });
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!enabled || !dataService || !ticker || !reloadKey || !(historyToMs > 0)) {
      setCandles({ daily: [], m15: [], m5: [] });
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    const historyToSec = Math.floor(historyToMs / 1000);
    const dailyFrom = historyToSec - 21 * 86400;
    const m15From = historyToSec - 16 * 86400;
    const m5From = historyToSec - 16 * 86400;

    const load = async () => {
      setIsLoading(true);
      try {
        const [daily, m15, m5] = await Promise.all([
          fetchBacktestingTest3Candles(dataService, ticker, 'D', dailyFrom, historyToSec),
          fetchBacktestingTest3Candles(dataService, ticker, '15', m15From, historyToSec),
          fetchBacktestingTest3Candles(dataService, ticker, '5', m5From, historyToSec),
        ]);
        if (cancelled) return;
        setCandles({
          daily,
          m15,
          m5: m5.length ? m5 : m15,
        });
      } catch {
        if (!cancelled) setCandles({ daily: [], m15: [], m5: [] });
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [dataService, ticker, enabled, historyToMs, reloadKey]);

  const asOfSec = resolveReplayTrendlineAsOfSec(playheadMs);
  const rayToSec = resolveReplayTrendlineRayToSec(playheadMs, chartStepSec, asOfSec);

  const lines = useMemo(() => {
    if (!(asOfSec > 0)) return [];
    const overlays = buildReplayAutoTrendlineOverlays(
      candles.daily,
      candles.m15,
      candles.m5,
      asOfSec,
    );
    return mapReplayAutoTrendlinesToDrawings(overlays, flags, rayToSec > 0 ? rayToSec : asOfSec);
  }, [candles, flags, asOfSec, rayToSec]);

  return { lines, isLoading };
}
