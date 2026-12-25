// @ts-nocheck
import React, { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@max89701/react-bybit-uikit/table';
import { Tabs, TabsContent } from '@max89701/react-bybit-uikit/tabs';
import { UnderlineTabsList, UnderlineTabsTrigger } from '@max89701/react-bybit-uikit/underline-tabs';
import { cn } from '../../lib/utils';
import type { ReplayMoexPnlScale } from './replay-strategy-engine';
import {
  REPLAY_VIRTUAL_DRAWDOWN_RUB,
  replayVirtualPnlToPointsAndRub,
  replayVirtualUnrealizedPnl,
  type ReplayVirtualFill,
  type ReplayVirtualTradeSnapshot,
  type ReplayVirtualWorkingOrder,
} from './replay-virtual-trade';

export interface ReplayVirtualTradePanelProps {
  /** Снимок виртуальной торговли */
  snapshot: ReplayVirtualTradeSnapshot;
  /** Mark для unrealized */
  markPrice: number | null;
  /** Тикер инструмента (колонка как в CEX) */
  symbol?: string;
  /** Знаков цены */
  priceDecimals?: number;
  /** minstep/pricestep инструмента */
  pnlScale?: ReplayMoexPnlScale | null;
  /** Торговля заблокирована просадкой */
  tradeLocked?: boolean;
  /** Лимит просадки, ₽ */
  drawdownLimitRub?: number;
  /** Сброс сессии после просадки */
  onResetSession?: () => void;
  /** Отмена лимитки */
  onCancelOrder?: (order: ReplayVirtualWorkingOrder) => void;
  /** Seek ко времени fill */
  onSeekMs?: (ms: number) => void;
  /** className */
  className?: string;
}

type TradeTab = 'positions' | 'orders' | 'trades';

/**
 * Дата/время как в CEX open orders: YYYY-MM-DD HH:mm:ss.
 */
function formatOrderDateTimeMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * Цена с фиксированными знаками.
 */
function formatPrice(price: number, decimals: number): string {
  if (!Number.isFinite(price)) return '—';
  return price.toFixed(Math.max(0, Math.min(12, Math.floor(decimals))));
}

/**
 * Подпись PnL в ₽.
 */
function formatRubPnl(
  priceLotsProduct: number,
  scale?: ReplayMoexPnlScale | null,
): string {
  const { rub } = replayVirtualPnlToPointsAndRub(priceLotsProduct, scale);
  const rounded = Math.round(rub);
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return `${sign}${Math.abs(rounded).toLocaleString('ru-RU')} ₽`;
}

/**
 * Класс profit/loss по знаку (как profitCell / lossCell в CEX).
 */
function pnlCellClass(value: number): string {
  if (value > 0) return 'profitCell';
  if (value < 0) return 'lossCell';
  return '';
}

/**
 * Цвет PnL по знаку (не по стороне long/short).
 */
function pnlToneClass(value: number): string {
  if (value > 0) return 'text-success';
  if (value < 0) return 'text-destructive';
  return 'text-muted-foreground';
}

/**
 * Сделки дня — fills по убыванию времени.
 */
function buildFillRows(fills: readonly ReplayVirtualFill[]): ReplayVirtualFill[] {
  return [...fills].sort((a, b) => b.timeMs - a.timeMs);
}

/**
 * Секция торговли под стаканом: Позиции / Заявки / Сделки дня + просадка.
 */
export const ReplayVirtualTradePanel: React.FC<ReplayVirtualTradePanelProps> = ({
  snapshot,
  markPrice,
  symbol = '',
  priceDecimals = 4,
  pnlScale = null,
  tradeLocked = false,
  drawdownLimitRub = REPLAY_VIRTUAL_DRAWDOWN_RUB,
  onResetSession,
  onCancelOrder,
  onSeekMs,
  className,
}) => {
  const [tab, setTab] = useState<TradeTab>('positions');

  const unrealized = useMemo(
    () => replayVirtualUnrealizedPnl(snapshot.position, markPrice),
    [snapshot.position, markPrice],
  );
  const dayPnl = snapshot.realizedPnl + unrealized;

  const position = snapshot.position;
  const fillRows = useMemo(() => buildFillRows(snapshot.fills), [snapshot.fills]);
  const orders = snapshot.workingOrders;
  const openPositionsCount = position && position.qty !== 0 ? 1 : 0;
  const tickerLabel = symbol.trim() || '—';
  const canCancelOrders = Boolean(onCancelOrder) && !tradeLocked;

  const handleCancelAll = () => {
    if (!onCancelOrder || tradeLocked) return;
    for (const order of orders) {
      onCancelOrder(order);
    }
  };

  return (
    <div
      className={cn(
        'flex min-h-0 flex-col overflow-hidden rounded-[2px] bg-card',
        className,
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 px-2 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="text-xs font-medium text-foreground">Торговля</span>
          <span className="truncate text-[10px] text-muted-foreground tabular-nums">
            просадка {Math.abs(drawdownLimitRub).toLocaleString('ru-RU')} ₽
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className="text-[10px] text-muted-foreground">Сегодня</span>
            <span className={cn('text-sm font-semibold', pnlToneClass(dayPnl))}>
              {formatRubPnl(dayPnl, pnlScale)}
            </span>
          </div>
          {onResetSession ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 w-7 shrink-0 p-0"
              title="Обновить сессию торговли"
              onClick={onResetSession}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          ) : null}
        </div>
      </div>

      {tradeLocked ? (
        <div className="shrink-0 bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
          Просадка — позиции закрыты, новые заявки недоступны. Нажмите ↻ для сброса.
        </div>
      ) : null}

      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as TradeTab)}
        className="flex min-h-0 flex-1 flex-col gap-2"
      >
        <div className="relative mx-2 mt-0.5 shrink-0">
          <UnderlineTabsList>
            <UnderlineTabsTrigger value="positions">
              Позиции ({openPositionsCount})
            </UnderlineTabsTrigger>
            <UnderlineTabsTrigger value="orders">
              Заявки ({orders.length})
            </UnderlineTabsTrigger>
            <UnderlineTabsTrigger value="trades">
              Сделки ({fillRows.length})
            </UnderlineTabsTrigger>
          </UnderlineTabsList>
        </div>

        <TabsContent value="positions" className="min-h-0 flex-1 overflow-auto p-0 data-[state=inactive]:hidden">
          <Table wrapperClassName="pt-1">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[120px]">Тикер</TableHead>
                <TableHead className="text-right">Кол-во</TableHead>
                <TableHead className="text-right">Ср. цена</TableHead>
                <TableHead className="text-right">Mark</TableHead>
                <TableHead className="text-right">PnL</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!position || position.qty === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-[11px] text-foreground">
                    Нет открытых позиций
                  </TableCell>
                </TableRow>
              ) : (
                (() => {
                  const isLong = position.qty > 0;
                  const sideKind = isLong ? 'long' : 'short';
                  const signedQty = isLong ? Math.abs(position.qty) : -Math.abs(position.qty);
                  return (
                    <TableRow>
                      <TableCell
                        className={cn(
                          'pl-1.5',
                          sideKind === 'long' && 'border-l-[3px] border-l-[color:var(--success)]',
                          sideKind === 'short' && 'border-l-[3px] border-l-[color:var(--destructive)]',
                        )}
                      >
                        <div className="flex flex-col">
                          <span className="font-medium">{tickerLabel}</span>
                          <span
                            className={cn(
                              'text-[10px]',
                              sideKind === 'long' ? 'profitCell' : 'lossCell',
                            )}
                          >
                            {isLong ? 'Long' : 'Short'}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell
                        className={cn(
                          'text-right tabular-nums',
                          sideKind === 'long' && 'text-success',
                          sideKind === 'short' && 'text-destructive',
                        )}
                      >
                        {signedQty}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatPrice(position.avgPrice, priceDecimals)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {markPrice != null ? formatPrice(markPrice, priceDecimals) : '—'}
                      </TableCell>
                      <TableCell className={cn('text-right', pnlCellClass(unrealized))}>
                        {formatRubPnl(unrealized, pnlScale)}
                      </TableCell>
                    </TableRow>
                  );
                })()
              )}
            </TableBody>
            {openPositionsCount > 0 || snapshot.realizedPnl !== 0 ? (
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={4} className="text-right font-medium">
                    Итого PnL
                  </TableCell>
                  <TableCell className={cn('text-right font-medium', pnlCellClass(dayPnl))}>
                    {formatRubPnl(dayPnl, pnlScale)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            ) : null}
          </Table>
        </TabsContent>

        <TabsContent value="orders" className="min-h-0 flex-1 overflow-auto p-0 data-[state=inactive]:hidden">
          <div className="flex justify-end px-2 pt-1">
            <Button
              variant="outline"
              size="xs"
              className="h-6 text-[10px]"
              onClick={handleCancelAll}
              disabled={!canCancelOrders || orders.length === 0}
            >
              Отменить все
            </Button>
          </div>
          <Table wrapperClassName="pt-0">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[100px]">Тикер</TableHead>
                <TableHead className="text-right">Направление</TableHead>
                <TableHead className="text-right">Тип</TableHead>
                <TableHead className="text-right">Цена</TableHead>
                <TableHead className="text-right">Объём</TableHead>
                <TableHead className="text-right">Действия</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-[11px] text-foreground">
                    Нет открытых заявок
                  </TableCell>
                </TableRow>
              ) : (
                orders.map((order) => {
                  const isBuy = order.side === 'buy';
                  return (
                    <TableRow key={order.id}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">{tickerLabel}</span>
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            {formatOrderDateTimeMs(order.atMs)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right text-[11px]">
                        <span className={cn(isBuy ? 'profitCell' : 'lossCell')}>
                          {isBuy ? 'Покупка' : 'Продажа'}
                        </span>
                      </TableCell>
                      <TableCell className="text-right text-[11px]">Лимит</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatPrice(order.price, priceDecimals)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{order.qty}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="outline"
                          size="xs"
                          className="h-6 text-[10px]"
                          onClick={() => onCancelOrder?.(order)}
                          disabled={!canCancelOrders}
                        >
                          Отменить
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </TabsContent>

        <TabsContent value="trades" className="min-h-0 flex-1 overflow-auto p-0 data-[state=inactive]:hidden">
          <Table wrapperClassName="pt-1">
            <TableHeader>
              <TableRow>
                <TableHead className="text-left whitespace-nowrap">Тикер</TableHead>
                <TableHead className="text-left whitespace-nowrap">Тип</TableHead>
                <TableHead className="text-left whitespace-nowrap">Направление</TableHead>
                <TableHead className="text-right whitespace-nowrap">Цена</TableHead>
                <TableHead className="text-right whitespace-nowrap">Объём</TableHead>
                <TableHead className="text-right whitespace-nowrap">Время</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fillRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-[11px] text-foreground">
                    Нет сделок за день
                  </TableCell>
                </TableRow>
              ) : (
                fillRows.map((fill) => {
                  const isBuy = fill.side === 'buy';
                  return (
                    <TableRow
                      key={fill.id}
                      className={onSeekMs ? 'cursor-pointer' : undefined}
                      onClick={() => onSeekMs?.(fill.timeMs)}
                      title={onSeekMs ? 'Перейти ко времени сделки' : undefined}
                    >
                      <TableCell className="text-[11px]">
                        <div className="flex items-stretch gap-1.5">
                          <span
                            className={cn(
                              'w-0.5 shrink-0 rounded-full',
                              isBuy ? 'bg-emerald-500' : 'bg-rose-500',
                            )}
                            aria-hidden
                          />
                          <span className="font-medium">{tickerLabel}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-[11px] whitespace-nowrap">
                        {fill.kind === 'market' ? 'Маркет' : 'Лимит'}
                      </TableCell>
                      <TableCell className="text-[11px] whitespace-nowrap">
                        <span className={cn(isBuy ? 'profitCell' : 'lossCell')}>
                          {isBuy ? 'Покупка' : 'Продажа'}
                        </span>
                      </TableCell>
                      <TableCell className="text-right text-[11px] tabular-nums whitespace-nowrap">
                        {formatPrice(fill.price, priceDecimals)}
                      </TableCell>
                      <TableCell className="text-right text-[11px] tabular-nums whitespace-nowrap">
                        {fill.qty}
                      </TableCell>
                      <TableCell className="text-right text-[11px] whitespace-nowrap">
                        {formatOrderDateTimeMs(fill.timeMs)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default ReplayVirtualTradePanel;
