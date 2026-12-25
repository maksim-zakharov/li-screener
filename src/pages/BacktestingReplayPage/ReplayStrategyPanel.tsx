// @ts-nocheck
import React, { useState } from 'react';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Label } from '@max89701/react-bybit-uikit/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@max89701/react-bybit-uikit/select';
import { cn } from '../../lib/utils';
import {
  REPLAY_STRATEGY_LOT_PRESETS,
  REPLAY_STRATEGY_OPTIONS,
  replayPriceDiffToPoints,
  replayPriceDiffToRub,
  resolveReplayPnlScale,
  loadReplayStrategyLots,
  saveReplayStrategyLots,
  type ReplayMoexPnlScale,
  type ReplayStrategyId,
  type ReplayStrategySnapshot,
  type ReplayStrategyTrade,
} from './replay-strategy-engine';

export interface ReplayStrategyPanelProps {
  /** Снимок движка */
  snapshot: ReplayStrategySnapshot;
  /** Смена стратегии */
  onStrategyChange: (id: ReplayStrategyId) => void;
  /** Знаков после точки */
  priceDecimals?: number;
  /** minstep/pricestep инструмента (SI: 1п = 1 ₽) */
  pnlScale?: ReplayMoexPnlScale | null;
  /** Seek ко времени сделки */
  onSeekMs?: (ms: number) => void;
  /** className */
  className?: string;
}

/**
 * Форматирует часы локально.
 */
function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Цена с фиксированными знаками.
 */
function formatPrice(price: number, decimals: number): string {
  if (!Number.isFinite(price)) return '—';
  return price.toFixed(Math.max(0, Math.min(12, Math.floor(decimals))));
}

/**
 * PnL: пункты и рубли по масштабу инструмента.
 */
function formatPnl(
  priceDiff: number,
  lots: number,
  scale?: ReplayMoexPnlScale | null,
): string {
  if (!Number.isFinite(priceDiff)) return '—';
  const points = replayPriceDiffToPoints(priceDiff, scale);
  const rub = replayPriceDiffToRub(priceDiff, lots, scale);
  const pSign = points > 0 ? '+' : '';
  const rSign = rub > 0 ? '+' : '';
  return `${pSign}${points.toFixed(1)}п · ${rSign}${Math.round(rub)} ₽`;
}

/**
 * Подсказка по экономике пункта для пресетов лотности.
 */
function lotsHint(scale?: ReplayMoexPnlScale | null): string {
  const { priceStep, stepPrice } = resolveReplayPnlScale(scale);
  return `1п = ${priceStep} · на 1 лоте 1п = ${stepPrice} ₽`;
}

/**
 * Подпись ноги.
 */
function kindLabel(kind: ReplayStrategyTrade['kind']): string {
  switch (kind) {
    case 'LONG_ABS':
      return 'Long absorb';
    case 'SHORT_ABS':
      return 'Short absorb';
    case 'LONG_CONT':
      return 'Long cont';
    case 'SHORT_CONT':
      return 'Short cont';
    case 'LONG_FLOW':
      return 'Long flow';
    case 'SHORT_FLOW':
      return 'Short flow';
    case 'LONG_IMB':
      return 'Long imb';
    case 'SHORT_IMB':
      return 'Short imb';
    case 'LONG_TL':
      return 'Long наклонка';
    case 'SHORT_TL':
      return 'Short наклонка';
    case 'LONG_SI':
      return 'Long SI ice';
    case 'SHORT_SI':
      return 'Short SI ice';
    case 'LONG_TIB':
      return 'Long tape ice';
    case 'SHORT_TIB':
      return 'Short tape ice';
    default:
      return kind;
  }
}

/**
 * Панель стратегий реплея: режим, позиция, PnL, история.
 */
export const ReplayStrategyPanel: React.FC<ReplayStrategyPanelProps> = ({
  snapshot,
  onStrategyChange,
  priceDecimals = 4,
  pnlScale = null,
  onSeekMs,
  className,
}) => {
  const [lots, setLots] = useState(() => loadReplayStrategyLots());
  const pos = snapshot.position;
  const totalPositive = snapshot.totalPnl > 0;
  const totalNegative = snapshot.totalPnl < 0;
  const lotTitle = lotsHint(pnlScale);

  const onLotsChange = (next: number) => {
    setLots(next);
    saveReplayStrategyLots(next);
  };

  return (
    <div
      className={cn(
        'flex min-h-0 flex-col overflow-hidden rounded-[2px] bg-card',
        className,
      )}
    >
      <div className="flex shrink-0 flex-wrap items-end gap-2 border-b border-border px-2 py-1.5">
        <div className="flex min-w-[9rem] flex-col gap-1">
          <Label htmlFor="replay-strategy">Стратегия</Label>
          <Select
            value={snapshot.strategyId}
            onValueChange={(value) => onStrategyChange(value as ReplayStrategyId)}
          >
            <SelectTrigger
              id="replay-strategy"
              size="sm"
              className="h-7 w-[min(100%,11rem)] min-w-[9rem] text-xs"
              title={REPLAY_STRATEGY_OPTIONS.find((opt) => opt.id === snapshot.strategyId)?.hint}
            >
              <SelectValue placeholder="Стратегия" />
            </SelectTrigger>
            <SelectContent>
              {REPLAY_STRATEGY_OPTIONS.map((opt) => (
                <SelectItem key={opt.id} value={opt.id} title={opt.hint}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="ml-auto flex flex-col gap-1">
          <Label>Лоты</Label>
          <div className="flex flex-wrap items-center gap-1">
            {REPLAY_STRATEGY_LOT_PRESETS.map((preset) => (
              <Button
                key={preset}
                type="button"
                size="sm"
                variant={lots === preset ? 'default' : 'ghost'}
                className="h-7 px-1.5 text-[10px]"
                title={lotTitle}
                onClick={() => onLotsChange(preset)}
              >
                {preset}
              </Button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid shrink-0 grid-cols-2 gap-x-3 gap-y-1 border-b border-border px-2 py-2 text-xs sm:grid-cols-4">
        <div>
          <div className="text-muted-foreground">Фаза</div>
          <div className="truncate font-medium" title={snapshot.phaseLabel}>
            {snapshot.phaseLabel}
          </div>
        </div>
        <div>
          <div className="text-muted-foreground">Всего PnL</div>
          <div
            className={cn(
              'font-mono font-medium',
              totalPositive && 'text-emerald-600 dark:text-emerald-400',
              totalNegative && 'text-red-600 dark:text-red-400',
            )}
          >
            {formatPnl(snapshot.totalPnl, lots, pnlScale)}
          </div>
        </div>
        <div>
          <div className="text-muted-foreground">Реализ. / откр.</div>
          <div className="font-mono text-[11px] leading-snug">
            <div
              className={cn(
                snapshot.realizedPnl > 0 && 'text-emerald-600 dark:text-emerald-400',
                snapshot.realizedPnl < 0 && 'text-red-600 dark:text-red-400',
              )}
            >
              {formatPnl(snapshot.realizedPnl, lots, pnlScale)}
            </div>
            <div
              className={cn(
                snapshot.unrealizedPnl > 0 && 'text-emerald-600 dark:text-emerald-400',
                snapshot.unrealizedPnl < 0 && 'text-red-600 dark:text-red-400',
              )}
            >
              {formatPnl(snapshot.unrealizedPnl, lots, pnlScale)}
            </div>
          </div>
        </div>
        <div>
          <div className="text-muted-foreground">Сделок / WR</div>
          <div className="font-mono">
            {snapshot.tradeCount}
            {snapshot.winrate != null ? ` · ${snapshot.winrate.toFixed(0)}%` : ''}
          </div>
        </div>
      </div>

      {pos ? (
        <div className="shrink-0 border-b border-border bg-muted/40 px-2 py-2 text-xs">
          <div className="mb-1 font-medium">
            Позиция:{' '}
            <span
              className={cn(
                pos.side === 'long'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400',
              )}
            >
              {pos.side === 'long' ? 'LONG' : 'SHORT'}
            </span>{' '}
            · {kindLabel(pos.kind)} · {lots} лот.
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono sm:grid-cols-4">
            <span>Вход {formatPrice(pos.entryPrice, priceDecimals)}</span>
            <span>
              TP{' '}
              {Number.isFinite(pos.takeProfitPrice)
                ? formatPrice(pos.takeProfitPrice, priceDecimals)
                : (pos.takeProfitNote ?? '—')}
            </span>
            <span>SL {formatPrice(pos.stopPrice, priceDecimals)}</span>
            <span>{formatClock(pos.entryMs)}</span>
          </div>
          {pos.entryReason ? (
            <div className="mt-1 truncate text-[11px] text-muted-foreground" title={pos.entryReason}>
              {pos.entryReason}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {snapshot.strategyId === 'off' ? (
          <div className="px-2 py-3 text-xs text-muted-foreground">
            Выберите стратегию — сделки появятся по мере playhead.
          </div>
        ) : snapshot.closedTrades.length === 0 && !pos ? (
          <div className="px-2 py-3 text-xs text-muted-foreground">
            {snapshot.strategyId === 'tapeIceBounce'
              ? 'Сделок пока нет. Play — ждём tape-айсберг ≥10k лотов по ленте.'
              : 'Сделок пока нет. Запустите Play — ждём сигнал стратегии.'}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {snapshot.closedTrades.map((trade) => {
              const pnl = trade.pnl ?? 0;
              return (
                <li key={trade.id}>
                  <button
                    type="button"
                    className="flex w-full flex-col gap-0.5 px-2 py-1.5 text-left text-xs hover:bg-muted/50"
                    onClick={() => onSeekMs?.(trade.entryMs)}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">
                        {trade.side === 'long' ? 'LONG' : 'SHORT'} · {kindLabel(trade.kind)}
                      </span>
                      <span
                        className={cn(
                          'font-mono text-[11px]',
                          pnl > 0 && 'text-emerald-600 dark:text-emerald-400',
                          pnl < 0 && 'text-red-600 dark:text-red-400',
                        )}
                      >
                        {formatPnl(pnl, lots, pnlScale)}
                      </span>
                    </div>
                    <div className="font-mono text-muted-foreground">
                      {formatClock(trade.entryMs)} → {formatClock(trade.exitMs ?? 0)} ·{' '}
                      {formatPrice(trade.entryPrice, priceDecimals)} →{' '}
                      {formatPrice(trade.exitPrice ?? Number.NaN, priceDecimals)} ·{' '}
                      {trade.exitReason ?? '—'}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

export default ReplayStrategyPanel;
