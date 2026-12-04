import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { UnderlineTabsList, UnderlineTabsTrigger } from '@/components/ui/underline-tabs';
import { cn } from '@/lib/utils';
import {
  ReplayTimelineBar,
  type ReplayTimelineBarHandle,
} from '@/ClusterChart/deps/replay-timeline/ReplayTimelineBar';
import type { ReplayCoverageSegment } from '@/ClusterChart/deps/replay-timeline/replay-coverage';
import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types';
import {
  buildClusterChartPositionRow,
  collectClusterChartPositionFills,
  collectClusterChartPositionFillsFromLargeTrades,
  mergeClusterChartPositionFills,
  type ClusterChartPnlScale,
  type ClusterChartPositionFill,
} from './cluster-chart-position';
import type { ClusterChartIcebergLevel } from './use-cluster-chart-icebergs';
import type { ClusterChartTrade } from './cluster-chart-types';

export interface ClusterChartPositionDockProps {
  /** Тикер */
  symbol: string;
  /** Market-ice уровни (айс с прострелом) */
  marketIceLevels: readonly ClusterChartIcebergLevel[];
  /** Крупные сделки (входы в позицию) */
  largeTradeSizes?: readonly AlorServerSizeHit[];
  /** Сделки дня */
  trades: readonly ClusterChartTrade[];
  /** Начало дня таймлайна, ms */
  dayFromMs: number;
  /** Конец дня таймлайна, ms */
  dayToMs: number;
  /** minstep / стоимость шага для PnL в ₽ */
  pnlScale?: ClusterChartPnlScale | null;
  /** Показать таймлайн (тайминг) */
  showTiming?: boolean;
  /** Показать таблицу позиций / историю */
  showPositions?: boolean;
  /** className */
  className?: string;
}

/** Вкладка дока позиции. */
type ClusterChartPositionDockTab = 'positions' | 'history';

const volumeNumberFmt = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 0,
});

const pnlCurrencyFmt = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});

/**
 * Форматирует объём позиции.
 */
function formatPositionVolume(qty: number): string {
  if (!(qty !== 0)) return '—';
  return volumeNumberFmt.format(Math.floor(Math.abs(qty)));
}

/**
 * Объём fill со знаком (buy +, sell −).
 */
function formatFillVolume(fill: ClusterChartPositionFill): string {
  if (!(fill.volume > 0)) return '—';
  const abs = volumeNumberFmt.format(Math.floor(fill.volume));
  return fill.side === 'bid' ? `+${abs}` : `−${abs}`;
}

/**
 * Цена для таблицы.
 */
function formatPx(value: number): string {
  if (!(Number.isFinite(value) && value > 0)) return '—';
  const abs = Math.abs(value);
  const decimals = abs >= 100 ? 2 : abs >= 1 ? 3 : 4;
  return value.toFixed(decimals).replace(/\.?0+$/, '') || '0';
}

/**
 * Локальное время fill, HH:mm:ss.
 */
function formatFillClock(ms: number): string {
  if (!(Number.isFinite(ms) && ms > 0)) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Тон ячейки PnL по знаку.
 */
function pnlTone(value: number): 'pos' | 'neg' | 'flat' {
  if (value > 0) return 'pos';
  if (value < 0) return 'neg';
  return 'flat';
}

/**
 * Класс цвета для PnL.
 */
function pnlToneClass(tone: 'pos' | 'neg' | 'flat'): string {
  if (tone === 'pos') return 'text-emerald-500';
  if (tone === 'neg') return 'text-red-500';
  return 'text-muted-foreground';
}

/**
 * Таблица истории fills (компакт / fullscreen).
 */
function ClusterChartPositionHistoryTable(opts: {
  symbol: string;
  fills: readonly ClusterChartPositionFill[];
  historyFills: readonly ClusterChartPositionFill[];
}): React.ReactElement {
  const { symbol, fills, historyFills } = opts;
  return (
    <Table className="table-fixed">
      <colgroup>
        <col className="w-[28%]" />
        <col className="w-[24%]" />
        <col className="w-[24%]" />
        <col className="w-[24%]" />
      </colgroup>
      <TableHeader>
        <TableRow>
          <TableHead>Тикер</TableHead>
          <TableHead className="text-right">Время</TableHead>
          <TableHead className="text-right">Объём</TableHead>
          <TableHead className="text-right">Ср. цена</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {historyFills.length > 0 ? (
          historyFills.map((fill, index) => (
            <TableRow key={`${fill.timeMs}|${fill.side}|${fill.price}|${fill.volume}|${index}`}>
              <TableCell
                className={cn(
                  'truncate font-medium border-l-4',
                  fill.side === 'bid' ? 'border-l-emerald-500' : 'border-l-red-500',
                )}
              >
                {symbol}
              </TableCell>
              <TableCell className="truncate text-right tabular-nums">
                {formatFillClock(fill.timeMs)}
              </TableCell>
              <TableCell
                className={cn(
                  'truncate text-right tabular-nums',
                  fill.side === 'bid' ? 'text-emerald-500' : 'text-red-500',
                )}
              >
                {formatFillVolume(fill)}
              </TableCell>
              <TableCell className="truncate text-right tabular-nums">
                {formatPx(fill.price)}
              </TableCell>
            </TableRow>
          ))
        ) : (
          <TableRow>
            <TableCell colSpan={4} className="text-center text-muted-foreground">
              {fills.length
                ? 'Нет сделок до playhead'
                : 'Нет входов (айс с дисконтом / крупные сделки)'}
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}

/**
 * Док под кластерным графиком: таймлайн + вкладки Позиции / История сделок.
 */
export const ClusterChartPositionDock: React.FC<ClusterChartPositionDockProps> = ({
  symbol,
  marketIceLevels,
  largeTradeSizes = [],
  trades,
  dayFromMs,
  dayToMs,
  pnlScale = null,
  showTiming = true,
  showPositions = true,
  className,
}) => {
  const timelineRef = useRef<ReplayTimelineBarHandle | null>(null);
  const liveEndMs = useMemo(() => {
    let max = 0;
    for (const t of trades) {
      if (t.timeMs > max) max = t.timeMs;
    }
    for (const level of marketIceLevels) {
      const to = level.toMs != null && level.toMs > 0 ? level.toMs : 0;
      const from = level.fromMs != null && level.fromMs > 0 ? level.fromMs : 0;
      if (to > max) max = to;
      if (from > max) max = from;
    }
    for (const hit of largeTradeSizes) {
      if (hit.timeMs > max) max = hit.timeMs;
    }
    if (!(max > 0) && dayToMs > dayFromMs) return dayToMs;
    return max;
  }, [trades, marketIceLevels, largeTradeSizes, dayFromMs, dayToMs]);

  const [live, setLive] = useState(true);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [tab, setTab] = useState<ClusterChartPositionDockTab>('positions');
  const [historyFullscreen, setHistoryFullscreen] = useState(false);

  const fills: ClusterChartPositionFill[] = useMemo(
    () =>
      mergeClusterChartPositionFills(
        collectClusterChartPositionFills(marketIceLevels),
        collectClusterChartPositionFillsFromLargeTrades(largeTradeSizes),
      ),
    [marketIceLevels, largeTradeSizes],
  );

  /** Fills до playhead — те же, что входят в позицию. Новые сверху. */
  const historyFills = useMemo(() => {
    if (!(playheadMs > 0)) return [] as ClusterChartPositionFill[];
    const visible: ClusterChartPositionFill[] = [];
    for (const fill of fills) {
      if (fill.timeMs > playheadMs) continue;
      visible.push(fill);
    }
    visible.reverse();
    return visible;
  }, [fills, playheadMs]);

  const coverage: readonly ReplayCoverageSegment[] = useMemo(() => {
    if (!(liveEndMs > dayFromMs)) return [];
    let from = liveEndMs;
    for (const t of trades) {
      if (t.timeMs > 0 && t.timeMs < from) from = t.timeMs;
    }
    if (!(from < liveEndMs)) from = dayFromMs;
    return [{ fromMs: Math.max(dayFromMs, from), toMs: Math.min(dayToMs, Math.max(liveEndMs, from + 1)) }];
  }, [trades, dayFromMs, dayToMs, liveEndMs]);

  /**
   * Смена тикера / календарного дня — один раз в конец.
   * dayToMs намеренно не в deps: он растёт с каждой новой сделкой и раньше
   * насильно возвращал Live при появлении свечи.
   */
  const daySessionKey = `${symbol}|${dayFromMs}`;
  const snappedDaySessionRef = useRef('');
  useEffect(() => {
    if (!(liveEndMs > 0)) return;
    if (snappedDaySessionRef.current === daySessionKey) return;
    snappedDaySessionRef.current = daySessionKey;
    setLive(true);
    setPlayheadMs(liveEndMs);
    timelineRef.current?.setPlayheadMs(liveEndMs);
  }, [daySessionKey, liveEndMs]);

  /** Live-режим: только после кнопки Live — follow хвоста; scrub его выключает. */
  useEffect(() => {
    if (!live || !(liveEndMs > 0)) return;
    setPlayheadMs(liveEndMs);
    timelineRef.current?.setPlayheadMs(liveEndMs);
  }, [live, liveEndMs]);

  const onSeekMs = useCallback((ms: number) => {
    setLive(false);
    const clamped = Math.min(dayToMs, Math.max(dayFromMs, ms));
    setPlayheadMs(clamped);
  }, [dayFromMs, dayToMs]);

  const goLive = useCallback(() => {
    setLive(true);
    if (liveEndMs > 0) {
      setPlayheadMs(liveEndMs);
      timelineRef.current?.setPlayheadMs(liveEndMs);
    }
  }, [liveEndMs]);

  const openHistoryFullscreen = useCallback((event?: React.SyntheticEvent) => {
    event?.preventDefault();
    event?.stopPropagation();
    setHistoryFullscreen(true);
  }, []);

  const closeHistoryFullscreen = useCallback(() => {
    setHistoryFullscreen(false);
  }, []);

  useEffect(() => {
    if (!historyFullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setHistoryFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [historyFullscreen]);

  const row = useMemo(() => {
    if (!(playheadMs > 0)) return null;
    return buildClusterChartPositionRow({
      ticker: symbol,
      fills,
      trades,
      playheadMs,
      pnlScale,
    });
  }, [symbol, fills, trades, playheadMs, pnlScale]);

  const disabled = !(dayToMs > dayFromMs);

  if (!showTiming && !showPositions) return null;

  return (
    <div
      className={cn(
        'flex shrink-0 flex-col gap-2 bg-background py-2',
        className,
      )}
      data-slot="cluster-chart-position-dock"
    >
      {showTiming ? (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <ReplayTimelineBar
              ref={timelineRef}
              dayFromMs={dayFromMs}
              dayToMs={dayToMs}
              tradesCoverage={coverage}
              orderbooksCoverage={[]}
              showOrderbookLane={false}
              playheadMs={playheadMs > 0 ? playheadMs : liveEndMs || dayFromMs}
              onSeekMs={onSeekMs}
              scrubSeekDebounceMs={0}
              disabled={disabled}
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant={live ? 'default' : 'outline'}
            className="h-7 shrink-0 px-2.5 text-xs"
            onClick={goLive}
            disabled={disabled || !(liveEndMs > 0)}
            title="Перевести playhead в конец данных"
          >
            Live
          </Button>
        </div>
      ) : null}

      {showPositions ? (
      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (value === 'positions' || value === 'history') setTab(value);
        }}
        className="gap-2"
      >
        <div className="flex items-end gap-2">
          <UnderlineTabsList className="min-w-0 max-w-xs flex-1 justify-stretch gap-0">
            <UnderlineTabsTrigger value="positions" className="flex-1 justify-center text-xs">
              Позиции
            </UnderlineTabsTrigger>
            <UnderlineTabsTrigger value="history" className="flex-1 justify-center text-xs">
              История сделок
            </UnderlineTabsTrigger>
          </UnderlineTabsList>
          {tab === 'history' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mb-0.5 h-7 shrink-0 gap-1.5 px-2 text-xs"
              title="История сделок на весь экран"
              aria-label="История сделок на весь экран"
              onPointerDown={(event) => {
                event.stopPropagation();
              }}
              onClick={openHistoryFullscreen}
            >
              <Maximize2 className="size-3.5" />
              На весь экран
            </Button>
          ) : null}
        </div>

        <TabsContent value="positions" className="mt-0">
          <Table className="table-fixed">
            <colgroup>
              <col className="w-[22%]" />
              <col className="w-[14%]" />
              <col className="w-[14%]" />
              <col className="w-[14%]" />
              <col className="w-[18%]" />
              <col className="w-[18%]" />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead>Тикер</TableHead>
                <TableHead className="text-right">Объём</TableHead>
                <TableHead className="text-right">Ср. цена</TableHead>
                <TableHead className="text-right">Тек. цена</TableHead>
                <TableHead className="text-right">Реализ.</TableHead>
                <TableHead className="text-right">Нереализ.</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {row ? (
                <TableRow>
                  <TableCell
                    className={cn(
                      'truncate font-medium border-l-4',
                      row.qty > 0
                        ? 'border-l-emerald-500'
                        : row.qty < 0
                          ? 'border-l-red-500'
                          : 'border-l-transparent',
                    )}
                  >
                    {row.ticker}
                  </TableCell>
                  <TableCell className="truncate text-right tabular-nums">
                    {formatPositionVolume(row.qty)}
                  </TableCell>
                  <TableCell className="truncate text-right tabular-nums">
                    {row.qty !== 0 ? formatPx(row.avgPrice) : '—'}
                  </TableCell>
                  <TableCell className="truncate text-right tabular-nums">
                    {formatPx(row.markPrice)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      'truncate text-right tabular-nums',
                      pnlToneClass(pnlTone(row.realizedPnl)),
                    )}
                  >
                    {pnlCurrencyFmt.format(row.realizedPnl)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      'truncate text-right tabular-nums',
                      pnlToneClass(pnlTone(row.unrealizedPnl)),
                    )}
                  >
                    {pnlCurrencyFmt.format(row.unrealizedPnl)}
                  </TableCell>
                </TableRow>
              ) : (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    {fills.length
                      ? 'Нет позиции на playhead'
                      : 'Нет входов (айс с дисконтом / крупные сделки)'}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TabsContent>

        <TabsContent value="history" className="mt-0">
          <div className="max-h-48 overflow-y-auto overscroll-contain">
            <ClusterChartPositionHistoryTable
              symbol={symbol}
              fills={fills}
              historyFills={historyFills}
            />
          </div>
        </TabsContent>
      </Tabs>
      ) : null}

      {historyFullscreen && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="fixed inset-0 z-[200] flex flex-col bg-background"
              data-slot="cluster-chart-position-history-fullscreen"
              role="dialog"
              aria-modal="true"
              aria-label={`История сделок${symbol ? ` · ${symbol}` : ''}`}
            >
              <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2">
                <div className="min-w-0 flex-1 truncate text-sm font-semibold">
                  История сделок{symbol ? ` · ${symbol}` : ''}
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 shrink-0"
                  title="Закрыть"
                  aria-label="Закрыть"
                  onClick={closeHistoryFullscreen}
                >
                  <X className="size-4" />
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2">
                <ClusterChartPositionHistoryTable
                  symbol={symbol}
                  fills={fills}
                  historyFills={historyFills}
                />
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
};
