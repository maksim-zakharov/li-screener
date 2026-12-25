// @ts-nocheck
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Settings, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DataService } from '../../api/common/data.service';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Card, CardContent, CardDescription, CardHeader } from '@max89701/react-bybit-uikit/card';
import { cn } from '../../lib/utils';
import { formatScalpingOrderbookQty } from '../Scalping/scalping-orderbook-draw';
import {
  isMoexAlgoPatternConfirmed,
  type MoexAlgoPattern,
} from './detection/moex-algo-detection';
import {
  normalizeMoexDensityPriceKey,
  resolveMoexDensityMinVolume,
  type MoexDensityLevel,
} from './detection/moex-density-detection';
import { normalizeMoexIcebergPriceKey, type MoexIcebergCandidate } from './detection/moex-iceberg-detection';
import { buildMoexAlgoVolumeKey } from './moex-algo-telegram';
import { MoexDetectionSettingsDialog } from './MoexDetectionSettingsDialog';
import {
  getMoexDetectionTickerSettings,
  loadMoexDetectionSettingsMap,
  upsertMoexDetectionTickerSettings,
  type MoexDetectionTickerSettings,
} from './moex-detection-settings';
import { MoexScalpingOrderbookWidget } from './MoexScalpingOrderbookWidget';
import { CifraScalpingOrderbookWidget } from './CifraScalpingOrderbookWidget';
import { CifraScalpingTradePanel } from './CifraScalpingTradePanel';
import { isCifraScalpingSymbol } from './cifra-securities-search';
import type { MoexScalpingBookPosition } from './moex-scalping-positions';
import { useMoexScalpingTicker } from './use-moex-scalping-ticker';
import {
  formatMoexAlgoStartClock,
  MOEX_ICEBERG_CLUSTER_PROGRESS_SEGMENTS,
  resolveMoexAlgoIntervalProgress,
  resolveMoexAlgoNextHitSec,
  resolveMoexIcebergClusterProgressFilled,
} from './moex-algo-ui';

export {
  formatMoexAlgoStartClock,
  MOEX_ICEBERG_CLUSTER_PROGRESS_SEGMENTS,
  resolveMoexAlgoIntervalProgress,
  resolveMoexAlgoNextHitSec,
  resolveMoexIcebergClusterProgressFilled,
} from './moex-algo-ui';

/**
 * Убирает плотности на ценах, где уже есть айсберг — в UI показываем только айсберг.
 */
export function filterDensitiesOverlappedByIcebergs(
  densities: readonly MoexDensityLevel[],
  icebergs: readonly MoexIcebergCandidate[],
): MoexDensityLevel[] {
  if (densities.length === 0 || icebergs.length === 0) {
    return densities.slice();
  }
  const icebergPrices = new Set(
    icebergs.map((iceberg) => normalizeMoexIcebergPriceKey(iceberg.price)).filter(Number.isFinite),
  );
  return densities.filter((density) => !icebergPrices.has(normalizeMoexDensityPriceKey(density.price)));
}

interface MoexScalpingTickerPanelProps {
  /** Тикер */
  symbol: string;
  /** DataService */
  dataService: DataService | undefined;
  /** Удаление из вотчлиста */
  onRemove: (symbol: string) => void;
  /** Позиция дневника для стакана (если галочка включена) */
  position?: MoexScalpingBookPosition | null;
  /** Компактный режим: только детекции, без стакана */
  compact?: boolean;
}

/**
 * Форматирует число.
 */
function formatNum(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('ru-RU', { maximumFractionDigits: digits });
}

/**
 * Компактный объём (1.2K / 3.4M).
 */
function formatCompactVolume(value: number): string {
  if (!(Number.isFinite(value) && value > 0)) return '0';
  return formatScalpingOrderbookQty(value) || '0';
}

/**
 * Прогрессбар кластера из 100 сегментов.
 */
function ClusterProgressBar({
  percentFilled,
  tone = 'sky',
}: {
  percentFilled: number;
  /** Цвет заполненных сегментов */
  tone?: 'sky' | 'bid' | 'ask';
}) {
  const filled = resolveMoexIcebergClusterProgressFilled(percentFilled);
  const filledClass = tone === 'bid' ? 'bg-success' : tone === 'ask' ? 'bg-destructive' : 'bg-sky-400';
  const emptyClass = tone === 'bid' ? 'bg-success/20' : tone === 'ask' ? 'bg-destructive/20' : 'bg-sky-500/20';
  return (
    <div
      className="mt-1.5 flex gap-px"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Math.min(100, Math.max(0, percentFilled)))}
      title={`${percentFilled.toFixed(1)}%`}
    >
      {Array.from({ length: MOEX_ICEBERG_CLUSTER_PROGRESS_SEGMENTS }, (_, index) => (
        <div key={index} className={cn('h-1.5 min-w-0 flex-1 rounded-[1px]', index < filled ? filledClass : emptyClass)} />
      ))}
    </div>
  );
}

/**
 * Бегущая полоска: заполняется за один intervalMs от момента, когда увидели последний клип.
 */
export function AlgoIntervalProgressBar({
  observedAtMs,
  intervalMs,
  side,
  active,
}: {
  observedAtMs: number;
  intervalMs: number;
  side: MoexAlgoPattern['side'];
  active: boolean;
}) {
  const [progress, setProgress] = useState(() =>
    resolveMoexAlgoIntervalProgress(observedAtMs, intervalMs, Date.now()),
  );

  useEffect(() => {
    if (!active || !(intervalMs > 0)) {
      setProgress(1);
      return;
    }

    let frameId = 0;
    let lastBucket = -1;
    const tick = () => {
      const next = resolveMoexAlgoIntervalProgress(observedAtMs, intervalMs, Date.now());
      const bucket = Math.round(next * 200);
      if (bucket !== lastBucket) {
        lastBucket = bucket;
        setProgress(next);
      }
      frameId = window.requestAnimationFrame(tick);
    };
    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [active, intervalMs, observedAtMs]);

  const fillClass = !active ? 'bg-muted-foreground/40' : side === 'buy' ? 'bg-success' : 'bg-destructive';
  const trackClass = !active ? 'bg-muted' : side === 'buy' ? 'bg-success/20' : 'bg-destructive/20';

  return (
    <div
      className={cn('h-0.5 w-full overflow-hidden', trackClass)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      aria-label="Интервал TWAP"
    >
      <div className={cn('h-full transition-none', fillClass)} style={{ width: `${progress * 100}%` }} />
    </div>
  );
}

/**
 * Старт серии и countdown до следующего удара (обновляется каждый кадр).
 */
export function AlgoTimingRow({
  startTimeMs,
  observedAtMs,
  intervalMs,
  active,
}: {
  startTimeMs: number;
  observedAtMs: number;
  intervalMs: number;
  active: boolean;
}) {
  const { t } = useTranslation();
  const [nextHitSec, setNextHitSec] = useState(() =>
    resolveMoexAlgoNextHitSec(observedAtMs, intervalMs, Date.now()),
  );

  useEffect(() => {
    if (!active || !(intervalMs > 0)) {
      setNextHitSec(0);
      return;
    }
    let frameId = 0;
    let lastShown = -1;
    const tick = () => {
      const sec = resolveMoexAlgoNextHitSec(observedAtMs, intervalMs, Date.now());
      const bucket = Math.round(sec * 10);
      if (bucket !== lastShown) {
        lastShown = bucket;
        setNextHitSec(sec);
      }
      frameId = window.requestAnimationFrame(tick);
    };
    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [active, intervalMs, observedAtMs]);

  const nextLabel = active
    ? t('scalpingMoex.algoNextHit', { sec: nextHitSec.toFixed(1) })
    : t('scalpingMoex.algoNextHitIdle');

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 px-2 pb-1.5 text-[10px] tabular-nums text-muted-foreground">
      <span>{t('scalpingMoex.algoStartedAt', { time: formatMoexAlgoStartClock(startTimeMs) })}</span>
      <span className={cn(active && nextHitSec <= 1.5 && 'font-semibold text-amber-300')}>{nextLabel}</span>
    </div>
  );
}

/**
 * Стили карточки айсберга по стороне стакана (long/short).
 */
function resolveIcebergCardTone(side: MoexIcebergCandidate['side']): {
  cardClass: string;
  progressTone: 'sky' | 'bid' | 'ask';
} {
  if (side === 'bid') {
    return {
      cardClass: 'border-success/40 bg-success/10',
      progressTone: 'bid',
    };
  }
  return {
    cardClass: 'border-destructive/40 bg-destructive/10',
    progressTone: 'ask',
  };
}

/**
 * Стили карточки плотности по стороне и статусу (проели / сняли).
 */
function resolveDensityCardTone(
  side: MoexDensityLevel['side'],
  changeKind: MoexDensityLevel['changeKind'],
): { cardClass: string; progressTone: 'sky' | 'bid' | 'ask' } {
  if (changeKind === 'removed') {
    return {
      cardClass: 'border-violet-500/30 bg-violet-500/5 opacity-70',
      progressTone: 'sky',
    };
  }
  if (side === 'bid') {
    return {
      cardClass: 'border-success/40 bg-success/10',
      progressTone: 'bid',
    };
  }
  return {
    cardClass: 'border-destructive/40 bg-destructive/10',
    progressTone: 'ask',
  };
}

/**
 * Подпись статуса плотности.
 */
function resolveDensityStatusLabel(density: MoexDensityLevel, t: (key: string) => string): string {
  if (density.changeKind === 'eaten') return t('scalpingMoex.densityEaten');
  if (density.changeKind === 'removed' && density.volume <= 0) {
    return t('scalpingMoex.densityRemoved');
  }
  if (density.changeKind === 'eating') return t('scalpingMoex.densityEating');
  return '';
}

/**
 * Блок алертов айсберг / алгос / плотность.
 * Айсберги и плотности — только живые в книге; алгосы после остановки остаются disabled.
 */
function DetectionAlerts({
  icebergs,
  algos,
  densities,
}: {
  icebergs: MoexIcebergCandidate[];
  algos: MoexAlgoPattern[];
  densities: MoexDensityLevel[];
}) {
  const { t } = useTranslation();

  if (icebergs.length === 0 && algos.length === 0 && densities.length === 0) {
    return (
      <div className="flex h-full items-center justify-center px-2 py-3 text-center text-xs text-muted-foreground">
        {t('scalpingMoex.noDetections')}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5 overflow-auto px-2 py-2">
      {densities.map((density) => {
        const { cardClass, progressTone } = resolveDensityCardTone(density.side, density.changeKind);
        const statusLabel = resolveDensityStatusLabel(density, t);
        const totalReducedPercent = Math.min(100, density.eatenPercent + density.removedPercent);
        return (
          <div key={`den-${density.side}-${density.price}`} className={cn('rounded border px-2 py-1.5 text-xs', cardClass)}>
            <div className="flex items-baseline justify-between gap-2 tabular-nums">
              <span className="inline-flex items-baseline gap-1.5 font-medium text-foreground">
                <span className="rounded bg-violet-500/25 px-1 py-0.5 text-[10px] font-semibold leading-none text-violet-300">
                  {t('scalpingMoex.densityTitle')}
                </span>
                {formatNum(density.price)}
                {statusLabel ? <span className="text-[10px] font-normal text-muted-foreground">{statusLabel}</span> : null}
              </span>
              <span className="text-muted-foreground">
                {formatCompactVolume(density.volume)}/{formatCompactVolume(density.initialVolume)} ({totalReducedPercent.toFixed(1)}%)
              </span>
            </div>
            {(density.eatenPercent > 0 || density.removedPercent > 0) && (
              <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px] text-muted-foreground tabular-nums">
                {density.eatenPercent > 0 ? (
                  <span>
                    {t('scalpingMoex.densityEatenShort')} {density.eatenPercent.toFixed(1)}%
                  </span>
                ) : null}
                {density.removedPercent > 0 ? (
                  <span>
                    {t('scalpingMoex.densityRemovedShort')} {density.removedPercent.toFixed(1)}%
                  </span>
                ) : null}
              </div>
            )}
            <ClusterProgressBar percentFilled={density.eatenPercent} tone={progressTone} />
          </div>
        );
      })}
      {icebergs.map((iceberg) => {
        const { cardClass, progressTone } = resolveIcebergCardTone(iceberg.side);
        return (
          <div key={`ice-${iceberg.side}-${iceberg.price}`} className={cn('rounded border px-2 py-1.5 text-xs', cardClass)}>
            <div className="flex items-baseline justify-between gap-2 tabular-nums">
              <span className="inline-flex items-baseline gap-1.5 font-medium text-foreground">
                <span className="rounded bg-sky-500/25 px-1 py-0.5 text-[10px] font-semibold leading-none text-sky-300">
                  {t('scalpingMoex.icebergTitle')}
                </span>
                {formatNum(iceberg.price)}
              </span>
              <span className="text-muted-foreground">
                {formatCompactVolume(iceberg.clusterVolume)}/{formatCompactVolume(iceberg.estimatedFullVolume)} (
                {iceberg.percentFilled.toFixed(1)}%)
              </span>
            </div>
            <ClusterProgressBar percentFilled={iceberg.percentFilled} tone={progressTone} />
          </div>
        );
      })}
      {algos.map((algo) => {
        const isActive = algo.active;
        const confirmed = isMoexAlgoPatternConfirmed(algo);
        const cardClass =
          !confirmed || !isActive
            ? 'border-border/60 bg-muted/30 opacity-55'
            : algo.side === 'buy'
              ? 'border-success/40 bg-success/10'
              : 'border-destructive/40 bg-destructive/10';
        return (
          <div
            key={`algo-${algo.side}-${buildMoexAlgoVolumeKey(algo.volume)}-${algo.intervalMs}`}
            className={cn('overflow-hidden rounded border text-xs', cardClass)}
            aria-disabled={!isActive}
          >
            <div className="flex items-baseline justify-between gap-2 px-2 py-1.5 tabular-nums">
              <span
                className={cn(
                  'inline-flex flex-wrap items-baseline gap-1.5 font-medium',
                  confirmed && isActive ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                <span
                  className={cn(
                    'rounded px-1 py-0.5 text-[10px] font-semibold leading-none',
                    confirmed && isActive
                      ? 'bg-amber-500/25 text-amber-300'
                      : 'bg-muted text-muted-foreground',
                  )}
                >
                  {t('scalpingMoex.algoTitle')}
                </span>
                {t('scalpingMoex.algoDetails', {
                  volume: formatCompactVolume(algo.volume),
                  intervalSec: (algo.intervalMs / 1000).toFixed(1),
                })}
              </span>
              <span
                className={cn(
                  'shrink-0 font-bold',
                  !confirmed || !isActive
                    ? 'text-muted-foreground'
                    : algo.side === 'buy'
                      ? 'text-success'
                      : 'text-destructive',
                )}
              >
                {t('scalpingMoex.algoCount', { count: algo.count })}
              </span>
            </div>
            <AlgoIntervalProgressBar
              observedAtMs={algo.observedAtMs ?? algo.lastTime}
              intervalMs={algo.intervalMs}
              side={algo.side}
              active={isActive && confirmed}
            />
            <AlgoTimingRow
              startTimeMs={algo.startTime}
              observedAtMs={algo.observedAtMs ?? algo.lastTime}
              intervalMs={algo.intervalMs}
              active={isActive && confirmed}
            />
          </div>
        );
      })}
    </div>
  );
}

/**
 * Карточка тикера: детекции слева, canvas-стакан с шариками справа.
 * Для `CIFRA:…` — только стакан Цифры (без айсберг/алгос/плотность).
 */
export function MoexScalpingTickerPanel({ symbol, dataService, onRemove, position = null, compact = false }: MoexScalpingTickerPanelProps) {
  const isCifra = isCifraScalpingSymbol(symbol);

  if (isCifra) {
    return (
      <CifraScalpingTickerPanel symbol={symbol} dataService={dataService} onRemove={onRemove} compact={compact} />
    );
  }

  return (
    <MoexAlorScalpingTickerPanel symbol={symbol} dataService={dataService} onRemove={onRemove} position={position} compact={compact} />
  );
}

/**
 * Карточка Цифры: стакан + панель торговли (клик по цене → в заявку).
 */
function CifraScalpingTickerPanel({
  symbol,
  dataService,
  onRemove,
  compact = false,
}: Pick<MoexScalpingTickerPanelProps, 'symbol' | 'dataService' | 'onRemove' | 'compact'>) {
  const { t } = useTranslation();
  const [pickedPrice, setPickedPrice] = useState<{ price: number; rev: number } | null>(null);
  const onPricePick = useCallback((price: number) => {
    setPickedPrice({ price, rev: Date.now() });
  }, []);

  return (
    <Card className="flex h-full min-h-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 shadow-none">
      <CardHeader className="flex w-full shrink-0 flex-row items-center gap-2 p-0 pb-0 pl-1 pr-1">
        <CardDescription className="flex min-h-0 min-w-0 flex-1 items-center gap-1.5 truncate text-sm font-semibold leading-tight text-foreground">
          <span className="truncate pl-1">{symbol}</span>
          <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
            {t('scalpingMoex.cifraBadge')}
          </span>
        </CardDescription>
        <div className="flex shrink-0 items-center justify-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 min-w-0 p-0 text-muted-foreground hover:text-destructive"
            onClick={() => onRemove(symbol)}
            aria-label={t('scalpingMoex.remove')}
            title={t('scalpingMoex.remove')}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </CardHeader>
      <CardContent
        className={cn(
          'grid min-h-0 flex-1 overflow-hidden border-t p-0',
          compact ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_minmax(200px,240px)]',
        )}
      >
        {compact ? (
          <div className="flex h-full items-center justify-center px-2 py-3 text-center text-xs text-muted-foreground">
            {t('scalpingMoex.cifraNoDetections')}
          </div>
        ) : (
          <>
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <CifraScalpingOrderbookWidget dataService={dataService} symbol={symbol} onPricePick={onPricePick} />
            </div>
            <CifraScalpingTradePanel symbol={symbol} pickedPrice={pickedPrice} />
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Карточка Alor/MOEX: детекции + стакан.
 */
function MoexAlorScalpingTickerPanel({ symbol, dataService, onRemove, position = null, compact = false }: MoexScalpingTickerPanelProps) {
  const { t } = useTranslation();
  const [detectionSettingsOpen, setDetectionSettingsOpen] = useState(false);
  const [detectionSettings, setDetectionSettings] = useState<MoexDetectionTickerSettings>(() =>
    getMoexDetectionTickerSettings(loadMoexDetectionSettingsMap(), symbol),
  );

  useEffect(() => {
    setDetectionSettings(getMoexDetectionTickerSettings(loadMoexDetectionSettingsMap(), symbol));
  }, [symbol]);

  const onSaveDetectionSettings = useCallback(
    (next: MoexDetectionTickerSettings) => {
      setDetectionSettings(upsertMoexDetectionTickerSettings(symbol, next));
    },
    [symbol],
  );

  const { icebergs, algos, densities } = useMoexScalpingTicker(symbol, dataService, detectionSettings);
  const visibleAlgos = useMemo(
    () =>
      algos.filter((algo) => {
        if (algo.volume < detectionSettings.algoMinVolume) return false;
        const minDurationMs = Math.max(0, detectionSettings.algoMinDurationSec) * 1000;
        if (minDurationMs > 0 && algo.lastTime - algo.startTime < minDurationMs) return false;
        // Мёртвый черновик (не дошёл до 4 ударов) в списке не держим.
        if (!isMoexAlgoPatternConfirmed(algo) && !algo.active) return false;
        return true;
      }),
    [algos, detectionSettings.algoMinVolume, detectionSettings.algoMinDurationSec],
  );
  const activeAlgoCount = visibleAlgos.filter((algo) => algo.active).length;
  const densityMinVolume = resolveMoexDensityMinVolume(symbol, detectionSettings.densityMinVolume);
  const visibleDensities = useMemo(
    () =>
      densityMinVolume > 0 ? filterDensitiesOverlappedByIcebergs(densities, icebergs) : [],
    [densities, icebergs, densityMinVolume],
  );
  const icebergPrices = useMemo(() => icebergs.map((row) => row.price), [icebergs]);
  const icebergLevels = useMemo(
    () => icebergs.map((row) => ({ price: row.price, side: row.side })),
    [icebergs],
  );
  const densityPrices = useMemo(
    () => visibleDensities.map((row) => row.price),
    [visibleDensities],
  );

  return (
    <Card className="flex h-full min-h-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 shadow-none">
      <CardHeader className="flex w-full shrink-0 flex-row items-center gap-2 p-0 pb-0 pl-1 pr-1">
        <CardDescription className="flex min-h-0 min-w-0 flex-1 items-center gap-1.5 truncate text-sm font-semibold leading-tight text-foreground">
          <span className="truncate pl-1">{symbol}</span>
          {visibleDensities.length > 0 ? (
            <span className="shrink-0 rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-medium text-violet-300">
              {t('scalpingMoex.badgeDensity', { count: visibleDensities.length })}
            </span>
          ) : null}
          {icebergs.length > 0 ? (
            <span className="shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
              {t('scalpingMoex.badgeIceberg', { count: icebergs.length })}
            </span>
          ) : null}
          {activeAlgoCount > 0 ? (
            <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
              {t('scalpingMoex.badgeAlgo', { count: activeAlgoCount })}
            </span>
          ) : null}
        </CardDescription>
        <div className="flex shrink-0 items-center justify-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 min-w-0 p-0 text-muted-foreground hover:text-destructive"
            onClick={() => onRemove(symbol)}
            aria-label={t('scalpingMoex.remove')}
            title={t('scalpingMoex.remove')}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </CardHeader>

      <CardContent
        className={cn(
          'grid min-h-0 flex-1 overflow-hidden border-t p-0',
          compact ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-[minmax(10rem,1.2fr)_minmax(12rem,1.5fr)]',
        )}
      >
        <div className={cn('relative flex min-h-0 flex-col', !compact && 'border-b lg:border-b-0 lg:border-r')}>
          <div className="flex shrink-0 items-center justify-between gap-1 border-b px-2 py-1">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{t('scalpingMoex.detectionsTitle')}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
              title="Настройки детекций"
              aria-label="Настройки детекций"
              onClick={() => setDetectionSettingsOpen(true)}
            >
              <Settings className="size-3.5" />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <DetectionAlerts icebergs={icebergs} algos={visibleAlgos} densities={visibleDensities} />
          </div>
          <MoexDetectionSettingsDialog
            open={detectionSettingsOpen}
            onOpenChange={setDetectionSettingsOpen}
            tickerLabel={symbol}
            values={detectionSettings}
            onSave={onSaveDetectionSettings}
          />
        </div>
        {!compact ? (
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <MoexScalpingOrderbookWidget
              dataService={dataService}
              symbol={symbol}
              icebergPrices={icebergPrices}
              icebergLevels={icebergLevels}
              densityPrices={densityPrices}
              position={position}
            />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
