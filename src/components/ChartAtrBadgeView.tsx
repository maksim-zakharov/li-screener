// @ts-nocheck
import { useEffect, useState, type CSSProperties } from 'react';

import {
  fetchFsrInstrumentPip,
  getCachedFsrInstrumentPip,
} from '../trade/fsr-trade/fsr-position-pl';
import { cn } from '../lib/utils';
import {
  formatChartAtrPoints,
  formatChartAtrPrice,
  priceDeltaToInstrumentPoints,
  type ChartAtrBadgeSnapshot,
  type ChartAtrResolution,
} from '@/components/TWChart/modules/chart-atr/chart-atr';
import { resolveTwChartThemeColors } from './tw-chart-theme';

interface ChartAtrBadgeViewProps {
  /** Снимок ATR */
  snapshot: ChartAtrBadgeSnapshot | null;
  /** Идёт загрузка */
  isLoading: boolean;
  /** ТФ для подписи */
  resolution: ChartAtrResolution;
  /** Тикер ячейки — для minstep → пункты */
  ticker?: string;
  /** Доп. классы контейнера */
  className?: string;
  /** Inline-стиль (позиция в сетке) */
  style?: CSSProperties;
}

/**
 * Бейдж ATR + ход за сегодня (цена и пункты minstep).
 * Текст — палитра TradingView-графика (`tw-chart-theme`).
 */
export function ChartAtrBadgeView({
  snapshot,
  isLoading,
  resolution,
  ticker,
  className,
  style,
}: ChartAtrBadgeViewProps) {
  const colors = resolveTwChartThemeColors();
  /** Как подписи шкалы TradingView (`scalesProperties.textColor`). */
  const textPrimary = colors.scaleText;
  const textMuted = colors.scaleText;
  const [priceStep, setPriceStep] = useState(() =>
    ticker ? (getCachedFsrInstrumentPip(ticker)?.pipSize ?? 0) : 0,
  );

  useEffect(() => {
    if (!ticker) {
      setPriceStep(0);
      return;
    }
    setPriceStep(getCachedFsrInstrumentPip(ticker)?.pipSize ?? 0);
    let cancelled = false;
    void fetchFsrInstrumentPip(ticker).then((pip) => {
      if (cancelled || pip == null || !(pip.pipSize > 0)) {
        return;
      }
      setPriceStep(pip.pipSize);
    });
    return () => {
      cancelled = true;
    };
  }, [ticker]);

  const todayMoveColor =
    snapshot?.todayMovePoints == null
      ? textMuted
      : snapshot.todayMovePoints > 0
        ? colors.success
        : snapshot.todayMovePoints < 0
          ? colors.destructive
          : textMuted;

  const atrPoints =
    snapshot != null ? priceDeltaToInstrumentPoints(snapshot.atr, priceStep) : null;
  const todayPoints =
    snapshot?.todayMovePoints != null
      ? priceDeltaToInstrumentPoints(snapshot.todayMovePoints, priceStep)
      : null;

  return (
    <div
      className={cn(
        'pointer-events-none absolute z-[25] min-w-[9.5rem] rounded px-2.5 py-1.5 text-xs shadow-sm',
        className,
      )}
      style={{
        ...style,
        /** Тот же тон, что фон графика; alpha 0.4 — иначе bg-card ≈ цвет свечей и «прозрачность» не видна. */
        backgroundColor: 'rgba(16, 16, 20, 0.4)',
      }}
    >
      {isLoading && !snapshot ? (
        <div style={{ color: textMuted }}>ATR…</div>
      ) : snapshot ? (
        <div className="space-y-0.5 tabular-nums leading-tight">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-semibold" style={{ color: textPrimary }}>
              ATR({resolution},{snapshot.period})
            </span>
            <span className="font-medium" style={{ color: textPrimary }}>
              {formatChartAtrPrice(snapshot.atr)}
              {atrPoints != null ? ` · ${formatChartAtrPoints(atrPoints)}п` : ''}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span style={{ color: textPrimary }}>Сегодня</span>
            <span style={{ color: todayMoveColor }}>
              {snapshot.todayMovePoints != null
                ? `${snapshot.todayMovePoints > 0 ? '+' : ''}${formatChartAtrPrice(snapshot.todayMovePoints)}`
                : '—'}
              {todayPoints != null
                ? ` · ${snapshot.todayMovePoints != null && snapshot.todayMovePoints > 0 ? '+' : ''}${formatChartAtrPoints(todayPoints)}п`
                : ''}
              {snapshot.todayOfAtrPercent != null
                ? ` · ${snapshot.todayOfAtrPercent.toFixed(0)}%`
                : ''}
            </span>
          </div>
        </div>
      ) : (
        <div style={{ color: textMuted }}>ATR н/д</div>
      )}
    </div>
  );
}
