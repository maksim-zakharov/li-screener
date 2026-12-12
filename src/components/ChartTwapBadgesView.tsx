// @ts-nocheck
import { useMemo, useSyncExternalStore, type CSSProperties } from 'react';
import { isMoexAlgoPatternConfirmed } from '../pages/ScalpingMoex/detection/moex-algo-detection';
import { isServerTwapLive } from '../pages/ScalpingMoexTwaps/server-twap-live';
import { cn } from '../lib/utils';
import { chartLiveClockStore } from '@/charts/stores/chart-live-clock.store';
import {
  formatChartActiveTwapMainLine,
  type ChartActiveTwapBadge,
} from './TWChart/hooks/useChartActiveTwaps';

interface ChartTwapBadgesViewProps {
  /** Кандидаты TWAP по символу (live-фильтр внутри) */
  badges: readonly ChartActiveTwapBadge[];
  /** Идёт первая загрузка */
  loading?: boolean;
  /** Позиция в сетке / отступы от краёв ячейки */
  style?: CSSProperties;
  /** Доп. классы контейнера */
  className?: string;
  /**
   * «Сейчас» для live-фильтра.
   * Без значения — часы графика (wall clock). Реплей передаёт playhead.
   */
  nowMs?: number;
}

/** Подписка-заглушка, когда время задано снаружи. */
function subscribeClockNone(): () => void {
  return () => {};
}

/** Снимок часов, когда подписка не нужна. */
function getZeroClock(): number {
  return 0;
}

/**
 * Плашки активных TWAP — визуал 1:1 со строкой списка TWAP.
 * Live-clock подписывается здесь (листовой компонент), не в TWChart.
 */
export function ChartTwapBadgesView({
  badges,
  loading = false,
  style,
  className,
  nowMs: nowMsOverride,
}: ChartTwapBadgesViewProps) {
  const clockDisabled = nowMsOverride != null;
  const clockMs = useSyncExternalStore(
    clockDisabled ? subscribeClockNone : chartLiveClockStore.subscribe,
    clockDisabled ? getZeroClock : chartLiveClockStore.getSnapshot,
    clockDisabled ? getZeroClock : chartLiveClockStore.getSnapshot,
  );
  const nowMs = nowMsOverride ?? clockMs;

  const liveBadges = useMemo(
    () => badges.filter((badge) => isServerTwapLive(badge, nowMs)),
    [badges, nowMs],
  );

  /** На спреде (SI+CNY) — префикс символа, иначе плашки не отличить. */
  const showSymbolPrefix = useMemo(() => {
    const symbols = new Set(
      liveBadges.map((badge) => badge.symbol.trim().toUpperCase()).filter(Boolean),
    );
    return symbols.size > 1;
  }, [liveBadges]);

  if (!loading && liveBadges.length === 0) {
    return null;
  }

  return (
    <div
      className={cn('pointer-events-none absolute z-[25] w-[360px] max-w-full', className)}
      style={{
        backgroundColor: 'color-mix(in srgb, var(--card) 90%, transparent)',
        ...style,
      }}
      aria-label="Активные TWAP"
    >
      {loading && liveBadges.length === 0 ? (
        <div className="px-2 py-1 text-[11px] text-muted-foreground">TWAP…</div>
      ) : null}
      <div className="flex flex-col">
        {liveBadges.map((badge) => {
          const isBuy = badge.side === 'buy';
          const confirmed = isMoexAlgoPatternConfirmed(badge);
          const sideColor = confirmed
            ? isBuy
              ? 'var(--success)'
              : 'var(--destructive)'
            : 'var(--muted-foreground)';
          const bg = confirmed
            ? isBuy
              ? 'var(--success-bg)'
              : 'var(--destructive-bg)'
            : 'color-mix(in srgb, var(--muted) 55%, transparent)';
          const main = formatChartActiveTwapMainLine(badge);
          const label =
            showSymbolPrefix && badge.symbol ? `${badge.symbol} · ${main}` : main;
          return (
            <div
              key={badge.key}
              className={cn(
                'flex min-h-8 min-w-0 items-center gap-1 border-l-[3px] px-2 py-1 text-xs tabular-nums',
                confirmed
                  ? isBuy
                    ? 'border-l-[color:var(--success)]'
                    : 'border-l-[color:var(--destructive)]'
                  : 'border-l-[color:var(--muted-foreground)]',
              )}
              style={{ backgroundColor: bg }}
              title={`${badge.symbol} · ${isBuy ? 'BUY' : 'SELL'} · ${main} · ×${badge.count}${
                confirmed ? '' : ' · черновик'
              }`}
            >
              <span
                className={cn(
                  'min-w-0 flex-1 truncate',
                  confirmed ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {label}
              </span>
              <span className="shrink-0 font-semibold" style={{ color: sideColor }}>
                ×{badge.count}
              </span>
              <span
                className={cn(
                  'size-1.5 shrink-0 rounded-full',
                  confirmed ? 'bg-amber-400' : 'bg-muted-foreground/70',
                )}
                title={confirmed ? 'Live' : 'Черновик'}
                aria-label={confirmed ? 'Live' : 'Черновик'}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
