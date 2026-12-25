// @ts-nocheck
import React, { useMemo } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Hexagon,
  Layers,
  Settings2,
  Snowflake,
  Zap,
} from 'lucide-react';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Label } from '@max89701/react-bybit-uikit/label';
import { Spinner } from '@max89701/react-bybit-uikit/spinner';
import { Tabs } from '@max89701/react-bybit-uikit/tabs';
import { UnderlineTabsList, UnderlineTabsTrigger } from '@max89701/react-bybit-uikit/underline-tabs';
import { cn } from '../../lib/utils';
import { formatChartIceAge } from '../../components/TWChart/modules/chart-ice-overlays/chart-ice-overlays';
import { isMoexAlgoPatternConfirmed } from '../ScalpingMoex/detection/moex-algo-detection';
import { buildMoexAlgoVolumeKey } from '../ScalpingMoex/moex-algo-telegram';
import {
  buildReplayDetectionSelectionKey,
  replayDetectionSeekMs,
  type ReplayDetectionHit,
  type ReplayDetectionKind,
  type ReplayDetectionVisibility,
} from './replay-detections';
import type { ReplayTwapDetectionMode } from './replay-algo-realtime';
import type { TwapTransferPeer } from '../ScalpingMoexTwaps/twap-transfers';
import { replayAlgoTransferKey } from './replay-twap-transfers';

export interface ReplayDetectionsPanelProps {
  /** Карточки детекций */
  items: readonly ReplayDetectionHit[];
  /** Видимость видов (иконки в шапке) */
  visibility: ReplayDetectionVisibility;
  /** Переключить вид */
  onToggleKind?: (kind: ReplayDetectionKind) => void;
  /** Режим списка: весь день сразу или как live по playhead (TWAP + крупные) */
  twapMode?: ReplayTwapDetectionMode;
  /** Смена режима День / Плей */
  onTwapModeChange?: (mode: ReplayTwapDetectionMode) => void;
  /** Знаков после точки у цены (по тику инструмента) */
  priceDecimals?: number;
  /** Playhead */
  playheadMs?: number;
  /** Seek */
  onSeekMs?: (ms: number) => void;
  /** Открыть настройки порогов */
  onOpenSettings?: () => void;
  /** Идёт расчёт / загрузка */
  loading?: boolean;
  /** Текст плоского alert со спиннером (конкретная фаза) */
  loadingLabel?: string | null;
  /** Текущий тикер (для ключа перелива) */
  symbol?: string;
  /** Карта переливов TWAP */
  transferByKey?: ReadonlyMap<string, TwapTransferPeer>;
  /** Показать тогл «Переливы» (юань-тикеры) */
  showTransferToggle?: boolean;
  /** className */
  className?: string;
}

function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatCompactVolume(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 1000) return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}k`;
  return String(Math.round(value * 100) / 100);
}

function formatPrice(price: number, decimals: number): string {
  if (!Number.isFinite(price)) return '—';
  const dec = Math.max(0, Math.min(12, Math.floor(decimals)));
  return price.toFixed(dec);
}

function densityStatusLabel(kind: ReplayDetectionHit): string {
  if (kind.kind !== 'density') return '';
  if (kind.changeKind === 'eaten') return 'проели';
  if (kind.changeKind === 'eating') return 'едят';
  if (kind.changeKind === 'removed') return 'сняли';
  return '';
}

const KIND_TOGGLE_ORDER: readonly {
  kind: ReplayDetectionKind;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
  /** Только для юань-переливов */
  cnyTransferOnly?: boolean;
}[] = [
  {
    kind: 'density',
    label: 'Плотности',
    Icon: Layers,
    activeClass: 'text-violet-600 dark:text-violet-300',
  },
  {
    kind: 'algo',
    label: 'TWAP',
    Icon: Zap,
    activeClass: 'text-amber-600 dark:text-amber-300',
  },
  {
    kind: 'transfer',
    label: 'Переливы',
    Icon: ArrowUpDown,
    activeClass: 'text-violet-600 dark:text-violet-300',
    cnyTransferOnly: true,
  },
  {
    kind: 'largeTrade',
    label: 'Заявки',
    Icon: ArrowLeftRight,
    activeClass: 'text-emerald-700 dark:text-emerald-300',
  },
  {
    kind: 'iceberg',
    label: 'Айсберги',
    Icon: Snowflake,
    activeClass: 'text-sky-600 dark:text-sky-300',
  },
  {
    kind: 'iceV2',
    label: 'Айс V2',
    Icon: Hexagon,
    activeClass: 'text-sky-500 dark:text-sky-400',
  },
];

/**
 * Оболочка строки как у TWAP (мягкий фон стороны, без карточной рамки),
 * содержимое — по типу детекции.
 */
const rowBaseClass =
  'flex min-h-8 w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 overflow-hidden px-2 py-1 text-left text-xs tabular-nums cursor-pointer transition-colors hover:brightness-110';

function sideRowClass(buyOrBid: boolean, active: boolean, confirmed = true): string {
  if (!confirmed) {
    return cn('bg-muted/40 text-muted-foreground', active && 'ring-1 ring-border/50');
  }
  return cn(
    buyOrBid ? 'bg-[color:var(--success-bg)]' : 'bg-[color:var(--destructive-bg)]',
    active && (buyOrBid ? 'ring-1 ring-success/40' : 'ring-1 ring-destructive/40'),
  );
}

/**
 * Список детекций слева от графика реплея.
 * Стиль списка — как TWAP; лейблы и поля — по типу (TWAP / айсберг / плотность / крупная).
 */
export const ReplayDetectionsPanel: React.FC<ReplayDetectionsPanelProps> = ({
  items,
  visibility,
  onToggleKind,
  twapMode = 'history',
  onTwapModeChange,
  priceDecimals = 2,
  playheadMs = 0,
  onSeekMs,
  onOpenSettings,
  loading,
  loadingLabel = null,
  symbol = '',
  transferByKey,
  showTransferToggle = false,
  className,
}) => {
  const statusLabel =
    loadingLabel?.trim() ||
    (loading ? 'Считаем детекции…' : null);
  const counts = useMemo(() => {
    let density = 0;
    let iceberg = 0;
    let iceV2 = 0;
    let algo = 0;
    let transfer = 0;
    let large = 0;
    for (const item of items) {
      if (item.kind === 'density') density += 1;
      else if (item.kind === 'iceberg') iceberg += 1;
      else if (item.kind === 'iceV2') iceV2 += 1;
      else if (item.kind === 'algo') algo += 1;
      else if (item.kind === 'transfer') transfer += 1;
      else if (item.kind === 'largeTrade') large += 1;
    }
    return { density, iceberg, iceV2, algo, transfer, largeTrade: large };
  }, [items]);

  const visibleItems = useMemo(
    () => items.filter((item) => visibility[item.kind]),
    [items, visibility],
  );

  const kindToggles = useMemo(
    () =>
      KIND_TOGGLE_ORDER.filter((item) => !item.cnyTransferOnly || showTransferToggle),
    [showTransferToggle],
  );

  return (
    <div
      className={cn(
        'flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[2px] bg-card',
        className,
      )}
    >
      <div className="flex shrink-0 flex-col gap-1 px-2 py-1.5">
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1.5">
            <Label>Детекции</Label>
            {onOpenSettings ? (
              <Button
                type="button"
                variant="icon"
                size="icon-sm"
                className="shrink-0"
                onClick={onOpenSettings}
                title="Пороги детекций"
                aria-label="Пороги детекций"
              >
                <Settings2 className="size-4" />
              </Button>
            ) : null}
          </div>
          <div className="flex min-w-0 items-center gap-0.5">
            {kindToggles.map(({ kind, label, Icon, activeClass }) => {
              const on = visibility[kind];
              const count = counts[kind];
              return (
                <button
                  key={kind}
                  type="button"
                  className={cn(
                    'inline-flex h-7 items-center gap-0.5 rounded px-1.5 text-[10px] font-medium tabular-nums transition-colors',
                    on
                      ? cn('bg-muted/60', activeClass)
                      : 'text-muted-foreground/45 line-through decoration-muted-foreground/40',
                  )}
                  onClick={() => onToggleKind?.(kind)}
                  title={on ? `Скрыть: ${label}` : `Показать: ${label}`}
                  aria-pressed={on}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-[0.75rem] text-right">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
        {onTwapModeChange ? (
          <Tabs
            value={twapMode}
            onValueChange={(value) => onTwapModeChange(value as ReplayTwapDetectionMode)}
            className="gap-0"
          >
            <UnderlineTabsList className="w-full justify-stretch gap-0">
              <UnderlineTabsTrigger
                value="history"
                className="flex-1 justify-center"
                title="Все TWAP и крупные сделки за день сразу"
              >
                День
              </UnderlineTabsTrigger>
              <UnderlineTabsTrigger
                value="realtime"
                className="flex-1 justify-center"
                title="TWAP и крупные сделки по playhead, как в live"
              >
                Плей
              </UnderlineTabsTrigger>
            </UnderlineTabsList>
          </Tabs>
        ) : null}
        {statusLabel ? (
          <div
            className="flex items-center gap-2 rounded-[2px] bg-muted/50 px-2 py-1.5 text-[11px] text-muted-foreground"
            role="status"
            aria-live="polite"
          >
            <span className="min-w-0 flex-1 truncate">{statusLabel}</span>
            <Spinner className="size-3.5 shrink-0" aria-hidden />
          </div>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {visibleItems.length === 0 ? (
          <div className="flex h-full min-h-[80px] items-center justify-center px-2 text-center text-xs text-muted-foreground">
            {statusLabel
              ? 'Подождите — идёт расчёт'
              : items.length === 0
                ? 'Детекций не найдено'
                : 'Все виды скрыты — включите иконки сверху'}
          </div>
        ) : (
          <div className="space-y-0.5">
            {visibleItems.map((item) => {
              const key = buildReplayDetectionSelectionKey(item);
              if (item.kind === 'algo') {
                const algo = item.pattern;
                const buy = algo.side === 'buy';
                const confirmed = isMoexAlgoPatternConfirmed(algo);
                const inRange =
                  playheadMs > 0 &&
                  playheadMs >= algo.startTime &&
                  playheadMs <= algo.lastTime;
                const transfer =
                  symbol && transferByKey
                    ? transferByKey.get(replayAlgoTransferKey(algo, symbol))
                    : undefined;
                return (
                  <button
                    key={`algo-${algo.side}-${buildMoexAlgoVolumeKey(algo.volume)}-${algo.startTime}`}
                    type="button"
                    className={cn(rowBaseClass, sideRowClass(buy, inRange, confirmed))}
                    onClick={() => onSeekMs?.(algo.lastTime)}
                    title={`${formatClock(algo.startTime)} → ${formatClock(algo.lastTime)}${
                      transfer ? ` · перелив ${transfer.symbol}` : ''
                    }${!confirmed ? ' · черновик' : ''}`}
                  >
                    <span
                      className={cn(
                        'shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold leading-none',
                        confirmed
                          ? 'bg-amber-500/25 text-amber-600 dark:text-amber-300'
                          : 'bg-muted text-muted-foreground',
                      )}
                    >
                      TWAP
                    </span>
                    <span
                      className={cn(
                        'min-w-0 flex-1 truncate',
                        confirmed ? 'text-white' : 'text-muted-foreground',
                      )}
                    >
                      {formatClock(algo.startTime)}→{formatClock(algo.lastTime)} · по{' '}
                      {formatCompactVolume(algo.volume)} / {(algo.intervalMs / 1000).toFixed(1)}с
                    </span>
                    {transfer ? (
                      <span className="shrink-0 text-[10px] font-medium text-violet-500 dark:text-violet-300">
                        перелив · {transfer.symbol}
                      </span>
                    ) : null}
                    <span
                      className={cn(
                        'shrink-0 font-semibold',
                        !confirmed
                          ? 'text-muted-foreground'
                          : buy
                            ? 'text-success'
                            : 'text-destructive',
                      )}
                    >
                      ×{algo.count}
                    </span>
                  </button>
                );
              }

              if (item.kind === 'transfer') {
                const algo = item.pattern;
                const buy = algo.side === 'buy';
                const inRange =
                  playheadMs > 0 &&
                  playheadMs >= algo.startTime &&
                  playheadMs <= algo.lastTime;
                const peerSide = String(item.peer.side).toLowerCase() === 'sell' ? 'sell' : 'buy';
                return (
                  <button
                    key={key}
                    type="button"
                    className={cn(rowBaseClass, sideRowClass(buy, inRange))}
                    onClick={() => onSeekMs?.(algo.lastTime)}
                    title={`Перелив ↔ ${item.peer.symbol} (${peerSide})`}
                  >
                    <span className="shrink-0 rounded bg-violet-500/25 px-1 py-0.5 text-[10px] font-semibold leading-none text-violet-600 dark:text-violet-300">
                      Перелив
                    </span>
                    <span className="min-w-0 flex-1 truncate text-white">
                      {formatClock(algo.startTime)}→{formatClock(algo.lastTime)} · по{' '}
                      {formatCompactVolume(algo.volume)} / {(algo.intervalMs / 1000).toFixed(1)}с
                    </span>
                    <span className="shrink-0 text-[10px] font-medium text-violet-500 dark:text-violet-300">
                      ↔ {item.peer.symbol} {peerSide === 'buy' ? 'L' : 'S'}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 font-semibold',
                        buy ? 'text-success' : 'text-destructive',
                      )}
                    >
                      ×{algo.count}
                    </span>
                  </button>
                );
              }

              if (item.kind === 'iceberg') {
                const bid = item.side === 'bid';
                const inRange =
                  playheadMs > 0 &&
                  playheadMs >= item.detectedAtMs &&
                  playheadMs <= Math.max(item.lastTradeTime, item.detectedAtMs);
                return (
                  <button
                    key={key}
                    type="button"
                    className={cn(rowBaseClass, sideRowClass(bid, inRange))}
                    onClick={() => onSeekMs?.(replayDetectionSeekMs(item))}
                    title="Перейти к айсбергу"
                  >
                    <span className="shrink-0 rounded bg-sky-500/25 px-1 py-0.5 text-[10px] font-semibold leading-none text-sky-600 dark:text-sky-300">
                      Айсберг
                    </span>
                    <span className="min-w-0 flex-1 truncate text-white">
                      {formatClock(item.detectedAtMs)} · {formatPrice(item.price, priceDecimals)}{' '}
                      {bid ? 'bid' : 'ask'}
                      {item.refillCount > 0 ? ` · refill ×${item.refillCount}` : ''}
                    </span>
                    <span className="shrink-0 text-[10px] text-white/80">
                      {formatCompactVolume(item.clusterVolume)}/
                      {formatCompactVolume(item.estimatedFullVolume)} (
                      {item.percentFilled.toFixed(0)}%)
                    </span>
                  </button>
                );
              }

              if (item.kind === 'iceV2') {
                const bid = item.side === 'bid';
                const endMs = item.active
                  ? playheadMs > 0
                    ? playheadMs
                    : item.updatedAtMs
                  : (item.finishedAtMs ?? item.updatedAtMs);
                const inRange =
                  playheadMs > 0 &&
                  playheadMs >= item.appearedAtMs &&
                  (item.active || playheadMs <= endMs);
                const age = formatChartIceAge(
                  item.appearedAtMs,
                  item.active && playheadMs > 0 ? playheadMs : endMs,
                );
                return (
                  <button
                    key={key}
                    type="button"
                    className={cn(rowBaseClass, sideRowClass(bid, inRange))}
                    onClick={() => onSeekMs?.(replayDetectionSeekMs(item))}
                    title="Перейти к Айс V2"
                  >
                    <span className="shrink-0 rounded bg-sky-400/25 px-1 py-0.5 text-[10px] font-semibold leading-none text-sky-500 dark:text-sky-400">
                      Айс V2
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sky-400">
                      {formatClock(item.appearedAtMs)}
                      {!item.active && endMs !== item.appearedAtMs
                        ? `→${formatClock(endMs)}`
                        : ''}{' '}
                      · {formatPrice(item.price, priceDecimals)} {bid ? 'BID' : 'ASK'}
                      {age ? ` · ${age}` : ''}
                      {item.active ? ' · live' : ''}
                    </span>
                    <span className="shrink-0 text-[10px] text-sky-400/90">
                      {formatCompactVolume(item.volume)}
                    </span>
                  </button>
                );
              }

              if (item.kind === 'density') {
                const status = densityStatusLabel(item);
                const bid = item.side === 'bid';
                const inRange =
                  playheadMs > 0 && playheadMs >= item.startTime && playheadMs <= item.lastTime;
                return (
                  <button
                    key={key}
                    type="button"
                    className={cn(rowBaseClass, sideRowClass(bid, inRange))}
                    onClick={() => onSeekMs?.(replayDetectionSeekMs(item))}
                    title="Перейти к плотности"
                  >
                    <span className="shrink-0 rounded bg-violet-500/25 px-1 py-0.5 text-[10px] font-semibold leading-none text-violet-600 dark:text-violet-300">
                      Плотность
                    </span>
                    <span className="min-w-0 flex-1 truncate text-white">
                      {formatClock(item.startTime)}
                      {item.lastTime !== item.startTime
                        ? `→${formatClock(item.lastTime)}`
                        : ''}{' '}
                      · {formatPrice(item.price, priceDecimals)} {bid ? 'bid' : 'ask'}
                      {status ? ` · ${status}` : ''}
                    </span>
                    <span className="shrink-0 text-[10px] text-white/80">
                      {formatCompactVolume(item.volume)}/
                      {formatCompactVolume(item.initialVolume)}
                    </span>
                  </button>
                );
              }

              const buy = item.side === 'buy';
              const inRange = playheadMs > 0 && Math.abs(playheadMs - item.timeMs) < 1_000;
              return (
                <button
                  key={key}
                  type="button"
                  className={cn(rowBaseClass, sideRowClass(buy, inRange))}
                  onClick={() => onSeekMs?.(item.timeMs)}
                  title="Перейти к крупной сделке"
                >
                  <span
                    className={cn(
                      'shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold leading-none text-white',
                      buy
                        ? 'bg-[color:var(--success-soft)]'
                        : 'bg-[color:var(--destructive-soft)]',
                    )}
                  >
                    Крупная
                  </span>
                  <span className="min-w-0 flex-1 truncate text-white">
                    {formatClock(item.timeMs)} ·{' '}
                    {item.maxPrice !== item.minPrice
                      ? `${formatPrice(item.minPrice, priceDecimals)}–${formatPrice(item.maxPrice, priceDecimals)}`
                      : formatPrice(item.minPrice, priceDecimals)}
                  </span>
                  <span
                    className={cn(
                      'shrink-0 font-semibold',
                      buy ? 'text-success' : 'text-destructive',
                    )}
                  >
                    {formatCompactVolume(item.qty)}
                    {item.count > 1 ? ` ×${item.count}` : ''}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

/** @deprecated используйте ReplayDetectionsPanel */
export const ReplayAlgosPanel = ReplayDetectionsPanel;
