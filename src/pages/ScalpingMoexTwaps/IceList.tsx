// @ts-nocheck
import React, { useMemo } from 'react';
import type { AlorServerIceLevel } from '../../api/private-ws/alor-moex.ws-client';
import { formatChartIceAge } from '../../components/TWChart/modules/chart-ice-overlays/chart-ice-overlays';
import { cn } from '../../lib/utils';
import { formatTwapListPrice, formatTwapListVolume } from './twap-list-canvas-draw';

export interface IceListProps {
  /** Активные ice */
  items: readonly AlorServerIceLevel[];
  /** Wall-clock для возраста */
  nowMs: number;
  /** Пустое состояние */
  emptyMessage?: string;
  /** className обёртки */
  className?: string;
}

/**
 * Стабильный ключ ice-уровня.
 */
export function serverIceLevelKey(item: Pick<AlorServerIceLevel, 'symbol' | 'side' | 'price'>): string {
  return `${item.symbol}:${item.side}:${item.price}`;
}

/**
 * DOM-список активных ice (BID/ASK · объём · возраст · цена).
 */
export const IceList: React.FC<IceListProps> = ({ items, nowMs, emptyMessage, className }) => {
  const sorted = useMemo(
    () =>
      [...items].sort((a, b) => {
        if (a.side !== b.side) return a.side === 'ask' ? -1 : 1;
        return b.price - a.price || b.volume - a.volume;
      }),
    [items],
  );

  if (sorted.length === 0) {
    return (
      <div className={cn('flex h-full items-center justify-center px-2 text-center text-xs text-muted-foreground', className)}>
        {emptyMessage ?? ''}
      </div>
    );
  }

  return (
    <div
      className={cn(
        /** pr: overlay-scrollbar из index.css не должен лежать поверх строк. */
        'h-full overflow-y-auto pr-[var(--scrollbar-size)]',
        className,
      )}
    >
      <ul className="space-y-0.5">
        {sorted.map((item) => {
          const ask = String(item.side).toLowerCase() === 'ask';
          const age = formatChartIceAge(item.appearedAtMs, nowMs);
          const qty = formatTwapListVolume(item.volume);
          const main = age ? `${qty} · ${age}` : qty;
          return (
            <li
              key={serverIceLevelKey(item)}
              className={cn(
                'flex min-h-8 items-center gap-2 px-2 py-1 text-xs tabular-nums',
                ask ? 'bg-[var(--destructive-bg)]' : 'bg-[var(--success-bg)]',
              )}
            >
              <span
                className={cn(
                  'w-10 shrink-0 font-medium',
                  ask ? 'text-[var(--destructive)]' : 'text-[var(--success)]',
                )}
              >
                {ask ? 'ASK' : 'BID'}
              </span>
              <span className="min-w-0 flex-1 truncate text-white">{main}</span>
              <span className="shrink-0 text-[10px] text-foreground/80">{formatTwapListPrice(item.price)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
