// @ts-nocheck
import React, { useEffect, useState, type ReactNode } from 'react';
import { useDataService } from '../../api/market-clients';
import { TWChart } from '../../components/TWChart';
import { cn } from '../../lib/utils';
import { ScreenerCanvasChart } from '../Screener/ScreenerCanvasChart';
import {
  getScalpingOrderbookBoardChartEngine,
  subscribeScalpingOrderbookBoardChartEngine,
  type ScalpingOrderbookBoardChartEngine,
} from './scalping-orderbook-perf';

export interface ScalpingOrderbookEmbeddedChartFrameProps {
  /** Тикер для TWChart / канваса (пустой — панель не рисуется) */
  ticker: string;
  /** Панель графика открыта */
  chartOpen: boolean;
  /** Стакан (верхняя часть) */
  children: ReactNode;
  /** className корня (обычно absolute inset-0) */
  className?: string;
  /** Доля высоты под график, 0…1 */
  chartHeightRatio?: number;
}

/**
 * Рамка стакана: сверху canvas-стакан, снизу опциональный график
 * (TradingView или ScreenerCanvas — переключение в Perf).
 * ТФ как у канвас-графика; без ATR / оснований / риска / быстрого объёма / тейк-стопа / позиций.
 */
export const ScalpingOrderbookEmbeddedChartFrame: React.FC<
  ScalpingOrderbookEmbeddedChartFrameProps
> = ({ ticker, chartOpen, children, className, chartHeightRatio = 0.28 }) => {
  const dataService = useDataService();
  const [chartEngine, setChartEngine] = useState<ScalpingOrderbookBoardChartEngine>(() =>
    getScalpingOrderbookBoardChartEngine(),
  );
  const symbol = ticker.trim();
  const showChart = chartOpen && Boolean(symbol);
  const ratioPct = Math.round(
    Math.min(0.55, Math.max(0.2, chartHeightRatio)) * 100,
  );

  useEffect(() => subscribeScalpingOrderbookBoardChartEngine(setChartEngine), []);

  return (
    <div className={cn('flex min-h-0 min-w-0 flex-col overflow-hidden', className)}>
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">{children}</div>
      {showChart ? (
        <div
          className="min-h-[110px] shrink-0 overflow-hidden border-t border-border bg-background"
          style={{ height: `${ratioPct}%` }}
        >
          {chartEngine === 'canvas' ? (
            <ScreenerCanvasChart
              key={`ob-embed-canvas:${symbol}`}
              ticker={symbol}
              dataService={dataService}
              multiple={1}
              showToolbar
              showTicker={false}
              className="h-full w-full"
            />
          ) : (
            <TWChart
              key={`ob-embed-tv:${symbol}`}
              ticker={symbol}
              height="100%"
              multiple={1}
              small
              embedTfOnly
              fundingExchanges={[]}
            />
          )}
        </div>
      ) : null}
    </div>
  );
};
