// @ts-nocheck
import React, { useEffect, useMemo, useState } from 'react';
import { Switch } from '@max89701/react-bybit-uikit/switch';
import { cn } from '../../lib/utils';
import {
  runSyntheticOrderbookBench,
  type SyntheticBenchResult,
} from '../../pages/TestOrderbookPage/synthetic-orderbook-bench';
import {
  SYNTHETIC_ORDERBOOK_INTERVAL_MS,
  SYNTHETIC_TRADE_INTERVAL_MS,
} from '../../pages/TestOrderbookPage/synthetic-orderbook-feed';
import {
  getScalpingOrderbookBoardChartEngine,
  getScalpingOrderbookPerfSnapshot,
  isScalpingOrderbookAnimDisabled,
  isScalpingOrderbookBatchTapeEnabled,
  isScalpingOrderbookBoardChartsEnabled,
  isScalpingOrderbookBoardWebGlEnabled,
  isScalpingOrderbookCoalesceBookEnabled,
  isScalpingOrderbookPerfEnabled,
  SCALPING_ORDERBOOK_BOOK_COALESCE_MS,
  setScalpingOrderbookAnimDisabled,
  setScalpingOrderbookBatchTapeEnabled,
  setScalpingOrderbookBoardChartEngine,
  setScalpingOrderbookBoardChartsEnabled,
  setScalpingOrderbookBoardWebGlEnabled,
  setScalpingOrderbookCoalesceBookEnabled,
  setScalpingOrderbookPerfEnabled,
  subscribeScalpingOrderbookAnimDisabled,
  subscribeScalpingOrderbookBatchTape,
  subscribeScalpingOrderbookBoardChartEngine,
  subscribeScalpingOrderbookBoardCharts,
  subscribeScalpingOrderbookBoardWebGl,
  subscribeScalpingOrderbookCoalesceBook,
  subscribeScalpingOrderbookPerf,
  type ScalpingOrderbookBoardChartEngine,
  type ScalpingOrderbookPerfSnapshot,
} from './scalping-orderbook-perf';
import {
  isScalpingOrderbookSharedPaintEnabled,
  SCALPING_ORDERBOOK_SHARED_PAINT_BUDGET_MS,
  setScalpingOrderbookSharedPaintEnabled,
  subscribeScalpingOrderbookSharedPaint,
} from './scalping-orderbook-shared-paint';

export interface ScalpingOrderbookPerfOverlayProps {
  /** Доп. классы позиционирования. */
  className?: string;
}

/**
 * Оверлей FPS / book·trade·paint Hz для сравнения нагрузки стаканов.
 * Persist: localStorage `scalping-orderbook-perf=1`; URL `?obPerf=1`.
 * Галочки — глобально для всех стаканов вкладки.
 */
export function ScalpingOrderbookPerfOverlay({ className }: ScalpingOrderbookPerfOverlayProps) {
  const [enabled, setEnabled] = useState(() => isScalpingOrderbookPerfEnabled());
  const [batchTape, setBatchTape] = useState(() => isScalpingOrderbookBatchTapeEnabled());
  const [coalesceBook, setCoalesceBook] = useState(() => isScalpingOrderbookCoalesceBookEnabled());
  const [boardCharts, setBoardCharts] = useState(() => isScalpingOrderbookBoardChartsEnabled());
  const [boardChartEngine, setBoardChartEngine] = useState<ScalpingOrderbookBoardChartEngine>(() =>
    getScalpingOrderbookBoardChartEngine(),
  );
  const [boardWebGl, setBoardWebGl] = useState(() => isScalpingOrderbookBoardWebGlEnabled());
  const [disableAnim, setDisableAnim] = useState(() => isScalpingOrderbookAnimDisabled());
  const [sharedPaint, setSharedPaint] = useState(() => isScalpingOrderbookSharedPaintEnabled());
  const [snapshot, setSnapshot] = useState<ScalpingOrderbookPerfSnapshot>(() =>
    getScalpingOrderbookPerfSnapshot(),
  );
  const [liveSample, setLiveSample] = useState<ScalpingOrderbookPerfSnapshot | null>(null);
  const [sampling, setSampling] = useState(false);

  const offlineBench = useMemo(
    () =>
      runSyntheticOrderbookBench({
        tickers: 64,
        durationMs: 3_000,
        bookIntervalMs: SYNTHETIC_ORDERBOOK_INTERVAL_MS,
        tradeIntervalMs: SYNTHETIC_TRADE_INTERVAL_MS,
      }),
    [],
  );

  useEffect(() => {
    if (!enabled) return;
    return subscribeScalpingOrderbookPerf(setSnapshot);
  }, [enabled]);

  useEffect(() => subscribeScalpingOrderbookBatchTape(setBatchTape), []);
  useEffect(() => subscribeScalpingOrderbookCoalesceBook(setCoalesceBook), []);
  useEffect(() => subscribeScalpingOrderbookBoardCharts(setBoardCharts), []);
  useEffect(() => subscribeScalpingOrderbookBoardChartEngine(setBoardChartEngine), []);
  useEffect(() => subscribeScalpingOrderbookBoardWebGl(setBoardWebGl), []);
  useEffect(() => subscribeScalpingOrderbookAnimDisabled(setDisableAnim), []);
  useEffect(() => subscribeScalpingOrderbookSharedPaint(setSharedPaint), []);

  const onToggle = () => {
    const next = !enabled;
    setScalpingOrderbookPerfEnabled(next);
    setEnabled(next);
    if (!next) {
      setSnapshot(getScalpingOrderbookPerfSnapshot());
    }
  };

  const onBatchTapeChange = (checked: boolean) => {
    setScalpingOrderbookBatchTapeEnabled(checked);
    setBatchTape(checked);
  };

  const onCoalesceBookChange = (checked: boolean) => {
    setScalpingOrderbookCoalesceBookEnabled(checked);
    setCoalesceBook(checked);
  };

  const onBoardChartsChange = (checked: boolean) => {
    setScalpingOrderbookBoardChartsEnabled(checked);
    setBoardCharts(checked);
  };

  const onBoardChartEngineChange = (engine: ScalpingOrderbookBoardChartEngine) => {
    setScalpingOrderbookBoardChartEngine(engine);
    setBoardChartEngine(engine);
  };

  const onBoardWebGlChange = (checked: boolean) => {
    setScalpingOrderbookBoardWebGlEnabled(checked);
    setBoardWebGl(checked);
  };

  const onDisableAnimChange = (checked: boolean) => {
    setScalpingOrderbookAnimDisabled(checked);
    setDisableAnim(checked);
  };

  const onSharedPaintChange = (checked: boolean) => {
    setScalpingOrderbookSharedPaintEnabled(checked);
    setSharedPaint(checked);
  };

  const onLiveSample = () => {
    if (sampling) return;
    setSampling(true);
    setLiveSample(null);
    const startedAt = performance.now();
    const acc = {
      n: 0,
      pageFps: 0,
      paintHzSum: 0,
      paintMsAvg: 0,
      paintMsMax: 0,
      bookHzSum: 0,
      tradeHzSum: 0,
    };
    const timer = window.setInterval(() => {
      const snap = getScalpingOrderbookPerfSnapshot();
      acc.n += 1;
      acc.pageFps += snap.pageFps;
      acc.paintHzSum += snap.paintHzSum;
      acc.paintMsAvg += snap.paintMsAvg;
      acc.paintMsMax = Math.max(acc.paintMsMax, snap.paintMsMax);
      acc.bookHzSum += snap.bookHzSum;
      acc.tradeHzSum += snap.tradeHzSum;
      if (performance.now() - startedAt >= 3_000) {
        window.clearInterval(timer);
        const n = Math.max(1, acc.n);
        setLiveSample({
          ...snap,
          pageFps: round1(acc.pageFps / n),
          paintHzSum: round1(acc.paintHzSum / n),
          paintMsAvg: round1(acc.paintMsAvg / n),
          paintMsMax: round1(acc.paintMsMax),
          bookHzSum: round1(acc.bookHzSum / n),
          tradeHzSum: round1(acc.tradeHzSum / n),
          updatedAtMs: Date.now(),
        });
        setSampling(false);
      }
    }, 250);
  };

  if (!enabled) {
    return (
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          'pointer-events-auto rounded border border-border bg-card/90 px-2 py-1 text-[11px] text-muted-foreground shadow-sm hover:text-foreground',
          className,
        )}
        title="Показать FPS / Hz стаканов"
      >
        Perf
      </button>
    );
  }

  return (
    <div
      className={cn(
        'pointer-events-auto max-h-[70vh] min-w-[220px] max-w-[320px] overflow-auto rounded border border-border bg-card/95 p-2 font-mono text-[10px] leading-tight text-foreground shadow-md backdrop-blur-sm',
        className,
      )}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold">Стакан perf</span>
        <button
          type="button"
          onClick={onToggle}
          className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
        >
          выкл
        </button>
      </div>
      <div className="mb-1.5 space-y-1.5 border-b border-border/60 pb-1.5 font-sans">
        <label className="flex cursor-pointer items-start justify-between gap-2">
          <span className="min-w-0 leading-snug">
            <span className="block text-[11px] font-medium text-foreground">Графики во всех</span>
            <span className="block text-[10px] text-muted-foreground">
              Панель под каждым стаканом · сразу на всю доску
            </span>
          </span>
          <Switch
            checked={boardCharts}
            onCheckedChange={onBoardChartsChange}
            className="mt-0.5 shrink-0"
            aria-label="Показать графики во всех стаканах"
          />
        </label>
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0 leading-snug">
            <span className="block text-[11px] font-medium text-foreground">Движок графика</span>
            <span className="block text-[10px] text-muted-foreground">
              TradingView или лёгкий канвас
            </span>
          </span>
          <div
            className="mt-0.5 flex shrink-0 overflow-hidden rounded border border-border"
            role="group"
            aria-label="Движок встроенного графика"
          >
            <button
              type="button"
              disabled={!boardCharts}
              onClick={() => onBoardChartEngineChange('tradingview')}
              className={cn(
                'px-1.5 py-0.5 text-[10px] disabled:opacity-40',
                boardChartEngine === 'tradingview'
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              TV
            </button>
            <button
              type="button"
              disabled={!boardCharts}
              onClick={() => onBoardChartEngineChange('canvas')}
              className={cn(
                'border-l border-border px-1.5 py-0.5 text-[10px] disabled:opacity-40',
                boardChartEngine === 'canvas'
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Канвас
            </button>
          </div>
        </div>
        <label className="flex cursor-pointer items-start justify-between gap-2">
          <span className="min-w-0 leading-snug">
            <span className="block text-[11px] font-medium text-foreground">WebGL</span>
            <span className="block text-[10px] text-muted-foreground">
              Отрисовка стаканов через WebGL · для всех сразу
            </span>
          </span>
          <Switch
            checked={boardWebGl}
            onCheckedChange={onBoardWebGlChange}
            className="mt-0.5 shrink-0"
            aria-label="WebGL отрисовка всех стаканов"
          />
        </label>
        <label className="flex cursor-pointer items-start justify-between gap-2">
          <span className="min-w-0 leading-snug">
            <span className="block text-[11px] font-medium text-foreground">Схлопывать стакан</span>
            <span className="block text-[10px] text-muted-foreground">
              За {SCALPING_ORDERBOOK_BOOK_COALESCE_MS} мс только последний снимок книги
            </span>
          </span>
          <Switch
            checked={coalesceBook}
            onCheckedChange={onCoalesceBookChange}
            className="mt-0.5 shrink-0"
            aria-label="Схлопывать кадры стакана"
          />
        </label>
        <label className="flex cursor-pointer items-start justify-between gap-2">
          <span className="min-w-0 leading-snug">
            <span className="block text-[11px] font-medium text-foreground">Схлопывать ленту</span>
            <span className="block text-[10px] text-muted-foreground">
              Пачка сделок за кадр · сделки не теряются
            </span>
          </span>
          <Switch
            checked={batchTape}
            onCheckedChange={onBatchTapeChange}
            className="mt-0.5 shrink-0"
            aria-label="Схлопывать сделки в ленту"
          />
        </label>
        <label className="flex cursor-pointer items-start justify-between gap-2">
          <span className="min-w-0 leading-snug">
            <span className="block text-[11px] font-medium text-foreground">Общий paint</span>
            <span className="block text-[10px] text-muted-foreground">
              Стаканы + канвас-графики + TV canvas-оверлеи · бюджет{' '}
              {SCALPING_ORDERBOOK_SHARED_PAINT_BUDGET_MS} мс
            </span>
          </span>
          <Switch
            checked={sharedPaint}
            onCheckedChange={onSharedPaintChange}
            className="mt-0.5 shrink-0"
            aria-label="Общий paint scheduler на страницу"
          />
        </label>
        <label className="flex cursor-pointer items-start justify-between gap-2">
          <span className="min-w-0 leading-snug">
            <span className="block text-[11px] font-medium text-foreground">Без анимации</span>
            <span className="block text-[10px] text-muted-foreground">
              Лента, объёмы книги и recenter без плавности
            </span>
          </span>
          <Switch
            checked={disableAnim}
            onCheckedChange={onDisableAnimChange}
            className="mt-0.5 shrink-0"
            aria-label="Выключить анимации стакана"
          />
        </label>
      </div>
      <div className="mb-1.5 flex items-center justify-between gap-2 font-sans">
        <button
          type="button"
          onClick={onLiveSample}
          disabled={sampling}
          className="rounded border border-border px-1.5 py-0.5 text-[10px] text-foreground hover:bg-muted disabled:opacity-50"
        >
          {sampling ? 'замер 3с…' : 'Замер 3с'}
        </button>
        <span className="text-[10px] text-muted-foreground">
          book=в отрисовку · trade=вход
        </span>
      </div>
      <div className="tabular-nums text-muted-foreground">
        <div>
          page FPS <span className="text-foreground">{fmt(snapshot.pageFps)}</span>
          {' · '}
          paint Σ <span className="text-foreground">{fmt(snapshot.paintHzSum)}</span>/s
          {' · '}
          avg <span className="text-foreground">{fmt(snapshot.paintMsAvg)}</span>ms
          {' · '}
          max <span className="text-foreground">{fmt(snapshot.paintMsMax)}</span>ms
        </div>
        <div>
          book Σ <span className="text-foreground">{fmt(snapshot.bookHzSum)}</span>/s
          {' · '}
          trade Σ <span className="text-foreground">{fmt(snapshot.tradeHzSum)}</span>/s
        </div>
        {liveSample ? (
          <div className="mt-1 rounded border border-border/60 bg-muted/30 p-1 text-[10px] text-foreground">
            live 3с · FPS {fmt(liveSample.pageFps)} · paint {fmt(liveSample.paintHzSum)}/s ·{' '}
            {fmt(liveSample.paintMsAvg)}ms · book {fmt(liveSample.bookHzSum)} · trade{' '}
            {fmt(liveSample.tradeHzSum)}
            <div className="text-muted-foreground">
              режим: {coalesceBook ? 'book' : '—'}/{batchTape ? 'tape' : '—'} /{' '}
              {boardWebGl ? 'webgl' : '2d'} / {sharedPaint ? 'shared' : 'raf×N'} /{' '}
              {boardCharts ? boardChartEngine : 'chart-off'}
            </div>
          </div>
        ) : null}
      </div>
      <BenchTable rows={offlineBench} />
      {snapshot.tickers.length > 0 ? (
        <table className="mt-1.5 w-full border-collapse tabular-nums">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="pr-1 font-normal">тикер</th>
              <th className="pr-1 font-normal">book</th>
              <th className="pr-1 font-normal">trade</th>
              <th className="pr-1 font-normal">paint</th>
              <th className="font-normal">ms</th>
            </tr>
          </thead>
          <tbody>
            {snapshot.tickers.map((row) => (
              <tr key={row.id}>
                <td className="max-w-[88px] truncate pr-1 text-foreground" title={row.id}>
                  {row.id}
                </td>
                <td className="pr-1">{fmt(row.bookHz)}</td>
                <td className="pr-1">{fmt(row.tradeHz)}</td>
                <td className="pr-1">{fmt(row.paintHz)}</td>
                <td>
                  {fmt(row.paintMsAvg)}
                  {row.paintMsMax > row.paintMsAvg + 0.5 ? (
                    <span className="text-muted-foreground">/{fmt(row.paintMsMax)}</span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="mt-1 text-muted-foreground">ждём обновления…</div>
      )}
    </div>
  );
}

function BenchTable({ rows }: { rows: readonly SyntheticBenchResult[] }) {
  return (
    <div className="mt-1.5 border-t border-border/60 pt-1.5 font-sans">
      <div className="mb-0.5 text-[10px] font-medium text-foreground">
        Офлайн-модель (64 тикера, book {SYNTHETIC_ORDERBOOK_INTERVAL_MS}ms / trade{' '}
        {SYNTHETIC_TRADE_INTERVAL_MS}ms)
      </div>
      <table className="w-full border-collapse font-mono text-[9px] tabular-nums">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="pr-1 font-normal">режим</th>
            <th className="pr-1 font-normal">book out</th>
            <th className="pr-1 font-normal">merge</th>
            <th className="font-normal">paint*</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td className="pr-1 text-foreground">{row.label}</td>
              <td className="pr-1">{fmt(row.bookOutHz)}</td>
              <td className="pr-1">{fmt(row.tradeMergeHz)}</td>
              <td>{fmt(row.tapePaintHz)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-0.5 text-[9px] text-muted-foreground">
        * планирований ленты/с (не FPS экрана). Вход: book {fmt(rows[0]?.bookInHz ?? 0)} · trade{' '}
        {fmt(rows[0]?.tradeInHz ?? 0)}.
      </div>
    </div>
  );
}

function fmt(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return value >= 100 ? String(Math.round(value)) : value.toFixed(1);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
