// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DataService } from '../../api/common/data.service';
import {
  fetchScalpingCandleWindowMetrics,
  getCachedScalpingNatr,
  getScalpingNatrTimeframe,
  runScalpingNatrPool,
  SCALPING_NATR_CACHE_TTL_MS,
  SCALPING_NATR_CONCURRENCY,
  SCALPING_NATR_FETCH_MAX_FILTER,
  SCALPING_NATR_FETCH_MAX_IDLE,
  scalpingNatrCacheKey,
  setCachedScalpingNatr,
  shouldSkipScalpingNatrRest,
  type ScalpingCandleWindowMetrics,
  type ScalpingNatrTimeframe,
} from './scalping-natr';

/** Строка для расчёта NATR и оборота окна. */
export interface ScalpingNatrTargetRow {
  /** Биржа */
  exchange: string;
  /** Рынок */
  market: string;
  /** Символ */
  symbol: string;
  /** Объём 24ч — для приоритета загрузки */
  volume24hUsdt: number;
}

/**
 * Подгружает NATR % и оборот $ по одним и тем же свечам (кэш + пул REST).
 */
export function useScalpingNatrMap(params: {
  /** DataService для getChartData */
  dataService: DataService | undefined;
  /** Кандидаты после дешёвых фильтров */
  rows: ScalpingNatrTargetRow[];
  /** Таймфрейм NATR */
  tf: ScalpingNatrTimeframe;
  /** Включён ли расчёт */
  enabled: boolean;
  /** Задан min/max NATR или оборота — грузим больше тикеров */
  filterActive: boolean;
  /** Chart-тикер для REST свечей */
  getChartTicker: (row: ScalpingNatrTargetRow) => string;
  /** Ключ строки в таблице */
  rowKey: (row: ScalpingNatrTargetRow) => string;
}): {
  metricsByRowKey: Record<string, ScalpingCandleWindowMetrics>;
  natrLoading: boolean;
} {
  const { dataService, rows, tf, enabled, filterActive, getChartTicker, rowKey } = params;
  const [metricsByRowKey, setMetricsByRowKey] = useState<Record<string, ScalpingCandleWindowMetrics>>({});
  const [natrLoading, setNatrLoading] = useState(false);
  const getChartTickerRef = useRef(getChartTicker);
  const rowKeyRef = useRef(rowKey);
  getChartTickerRef.current = getChartTicker;
  rowKeyRef.current = rowKey;

  const tfConfig = useMemo(() => getScalpingNatrTimeframe(tf), [tf]);
  const cap = filterActive ? SCALPING_NATR_FETCH_MAX_FILTER : SCALPING_NATR_FETCH_MAX_IDLE;
  const targets = useMemo(() => {
    return [...rows]
      .filter((row) => !shouldSkipScalpingNatrRest(row.exchange))
      .sort((a, b) => b.volume24hUsdt - a.volume24hUsdt)
      .slice(0, cap);
  }, [rows, cap]);
  const targetSignature = useMemo(() => targets.map((row) => `${row.exchange}|${row.market}|${row.symbol}`).join(','), [targets]);
  const targetsRef = useRef(targets);
  targetsRef.current = targets;

  useEffect(() => {
    setMetricsByRowKey({});
  }, [tf]);

  useEffect(() => {
    const currentTargets = targetsRef.current;
    if (!enabled || !dataService || currentTargets.length === 0) {
      setNatrLoading(false);
      return;
    }
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const fromCache: Record<string, ScalpingCandleWindowMetrics> = {};
    const toFetch: ScalpingNatrTargetRow[] = [];
    for (const row of currentTargets) {
      const cacheKey = scalpingNatrCacheKey(row.exchange, row.market, row.symbol, tf);
      const cached = getCachedScalpingNatr(cacheKey, nowMs, SCALPING_NATR_CACHE_TTL_MS);
      if (cached === undefined) {
        toFetch.push(row);
      } else if (cached != null) {
        fromCache[rowKeyRef.current(row)] = cached;
      }
    }
    if (Object.keys(fromCache).length > 0) {
      setMetricsByRowKey((prev) => ({ ...prev, ...fromCache }));
    }
    if (toFetch.length === 0) {
      setNatrLoading(false);
      return;
    }
    const abort = new AbortController();
    setNatrLoading(true);
    void (async () => {
      await runScalpingNatrPool(
        toFetch,
        SCALPING_NATR_CONCURRENCY,
        async (row) => {
          if (abort.signal.aborted) return;
          const cacheKey = scalpingNatrCacheKey(row.exchange, row.market, row.symbol, tf);
          const tableKey = rowKeyRef.current(row);
          try {
            const metrics = await fetchScalpingCandleWindowMetrics(dataService, getChartTickerRef.current(row), tfConfig, nowSec, {
              exchange: row.exchange,
              market: row.market,
              symbol: row.symbol,
            });
            if (abort.signal.aborted) return;
            if (metrics != null && (metrics.natrPercent != null || metrics.turnoverUsdt != null || metrics.tradeCount != null)) {
              setCachedScalpingNatr(cacheKey, metrics, Date.now());
              setMetricsByRowKey((prev) => ({ ...prev, [tableKey]: metrics }));
            } else {
              setCachedScalpingNatr(cacheKey, null, Date.now());
            }
          } catch {
            if (!abort.signal.aborted) {
              setCachedScalpingNatr(cacheKey, null, Date.now());
            }
          }
        },
        abort.signal,
      );
      if (!abort.signal.aborted) setNatrLoading(false);
    })();
    return () => {
      abort.abort();
    };
  }, [dataService, enabled, targetSignature, tf, tfConfig]);

  return { metricsByRowKey, natrLoading };
}
