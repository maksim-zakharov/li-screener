// @ts-nocheck
import React, { useEffect, useMemo } from 'react';
import { Button } from '@max89701/react-bybit-uikit/button';
import { ChartAtrBadgeView } from '../../components/ChartAtrBadgeView';
import { ChartTwapBadgesView } from '../../components/ChartTwapBadgesView';
import {
  getChartAtrTickerSetting,
  useChartAtrSettingsStore,
} from '../../components/TWChart/modules/chart-atr-settings/chart-atr-settings';
import {
  getChartTechAnalysisSetting,
  useChartTechAnalysisSettingsStore,
} from '../../components/TWChart/modules/chart-tech-analysis-settings/chart-tech-analysis-settings';
import { useDataService } from '../../api/market-clients';
import type { DataService } from '../../api/common/data.service';
import type { UserDrawingTrendline } from '../../lwc-plugins/user-drawings';
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import type { ScalpingOrderbookWorkingOrderMarker } from '../Scalping/scalping-orderbook-draw';
import type { ScalpingOrderbookCanvasPositionPnlBand } from '../Scalping/ScalpingOrderbookCanvas';
import { REPLAY_SPEEDS, type ReplaySpeed } from './replay-map';
import { ReplayDetectionsPanel } from './ReplayAlgosPanel';
import { ReplayStrategyPanel } from './ReplayStrategyPanel';
import { ReplayVirtualTradePanel } from './ReplayVirtualTradePanel';
import { mapReplayIceV2LevelsToHits } from './replay-ice-v2';
import {
  replayDetectionListSortMs,
  type ReplayDetectionHit,
  type ReplayDetectionKind,
  type ReplayDetectionVisibility,
  type ReplayDetectionsResult,
} from './replay-detections';
import type { ReplayTwapDetectionMode } from './replay-algo-realtime';
import {
  type ReplayMoexPnlScale,
  type ReplayStrategyId,
} from './replay-strategy-engine';
import {
  REPLAY_VIRTUAL_DRAWDOWN_RUB,
  replayVirtualPnlToPointsAndRub,
  replayVirtualUnrealizedPnl,
  resolveReplayVirtualPositionPnlBand,
  type ReplayVirtualTradeSnapshot,
} from './replay-virtual-trade';
import { useReplaySessionStore } from './use-replay-session-store';
import { useReplayChartAtrBadge } from './useReplayChartAtrBadge';
import {
  isReplayAutoTrendlinesEnabled,
  useReplayAutoTrendlines,
} from './useReplayAutoTrendlines';
import type { ReplayChartTimeframeSec } from './replay-trades-candles';
import type { ReplayTradesChartHandle } from './ReplayTradesChart';
import { buildReplayActiveTwapBadges } from './replay-active-twaps';
import type { TwapTransferPeer } from '../ScalpingMoexTwaps/twap-transfers';
import { isReplayCnyTransferSymbol, replayAlgoTransferKey } from './replay-twap-transfers';

function formatLocalClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Статус-строка шапки (события / лента / свечи) — подписка на стор.
 */
export const ReplaySessionStatusLine: React.FC<{
  /** День выбран и готов */
  ready: boolean;
  /** Идёт первая загрузка */
  loadingRun: boolean;
  /** Догрузка хвоста */
  loadingTail: boolean;
  /** Есть counts по дню */
  dayCountsLabel: string | null;
}> = ({ ready, loadingRun, loadingTail, dayCountsLabel }) => {
  const eventCount = useReplaySessionStore((s) => s.eventCount);
  const clusterCount = useReplaySessionStore((s) => s.clusterCount);
  const candleCount = useReplaySessionStore((s) => s.candleCount);

  if (!ready && !loadingRun) return null;
  return (
    <div className="text-xs text-muted-foreground">
      {dayCountsLabel}
      {ready
        ? `${dayCountsLabel ? ' · ' : ''}день ${eventCount} соб.${loadingTail ? '…' : ''} · лента ${clusterCount} · свечей ${candleCount}`
        : loadingRun
          ? ' · загрузка…'
          : ''}
    </div>
  );
};

/**
 * Play / seek / speed / часы — без ререндера всей страницы.
 */
export const ReplaySessionTransport: React.FC<{
  /** Готовность */
  ready: boolean;
  /** Скорость */
  speed: ReplaySpeed;
  /** День YYYY-MM-DD */
  day: string;
  onTogglePlay: () => void;
  onSkip: (deltaMs: number) => void;
  onSpeedChange: (speed: ReplaySpeed) => void;
}> = ({ ready, speed, day, onTogglePlay, onSkip, onSpeedChange }) => {
  const playing = useReplaySessionStore((s) => s.playing);
  const playheadMs = useReplaySessionStore((s) => s.playheadMs);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" onClick={onTogglePlay} disabled={!ready}>
        {playing ? 'Пауза' : 'Play'}
      </Button>
      <Button variant="outline" size="sm" onClick={() => onSkip(-10_000)} disabled={!ready}>
        −10с
      </Button>
      <Button variant="outline" size="sm" onClick={() => onSkip(10_000)} disabled={!ready}>
        +10с
      </Button>
      <div className="flex items-center gap-1">
        {REPLAY_SPEEDS.map((item) => (
          <Button
            key={item}
            variant={speed === item ? 'default' : 'outline'}
            size="sm"
            onClick={() => onSpeedChange(item)}
            disabled={!ready}
          >
            {item}×
          </Button>
        ))}
      </div>
      <div className="ml-auto font-mono text-xs text-muted-foreground">
        {day || '—'} · {formatLocalClock(playheadMs)}
      </div>
    </div>
  );
};

/**
 * Панель детекций с playhead / realtime из стора.
 */
export const ReplaySessionDetectionsSlot: React.FC<{
  className?: string;
  detections: ReplayDetectionsResult;
  visibility: ReplayDetectionVisibility;
  twapMode: ReplayTwapDetectionMode;
  priceDecimals: number;
  loading: boolean;
  /** Текст плоского alert со спиннером (фаза расчёта) */
  loadingLabel?: string | null;
  /** Текущий тикер */
  symbol?: string;
  /** Карта переливов TWAP */
  transferByKey?: ReadonlyMap<string, TwapTransferPeer>;
  onToggleKind: (kind: ReplayDetectionKind) => void;
  onTwapModeChange: (mode: ReplayTwapDetectionMode) => void;
  onSeekMs: (ms: number) => void;
  onOpenSettings: () => void;
}> = ({
  className,
  detections,
  visibility,
  twapMode,
  priceDecimals,
  loading,
  loadingLabel = null,
  symbol,
  transferByKey,
  onToggleKind,
  onTwapModeChange,
  onSeekMs,
  onOpenSettings,
}) => {
  const playheadMs = useReplaySessionStore((s) => s.playheadMs);
  const realtimeAlgos = useReplaySessionStore((s) => s.realtimeAlgos);
  const realtimeIceV2 = useReplaySessionStore((s) => s.realtimeIceV2);

  const showTransferToggle = Boolean(symbol && isReplayCnyTransferSymbol(symbol));

  const items = useMemo((): readonly ReplayDetectionHit[] => {
    const displayAlgos: readonly MoexAlgoPattern[] =
      twapMode === 'realtime' ? realtimeAlgos : detections.algos;
    const nonTradeNonAlgo = detections.items.filter(
      (item) =>
        item.kind !== 'algo' &&
        item.kind !== 'largeTrade' &&
        item.kind !== 'iceV2' &&
        item.kind !== 'transfer',
    );
    const iceV2Hits = mapReplayIceV2LevelsToHits(realtimeIceV2);
    const allLarge = detections.items.filter(
      (item): item is Extract<typeof item, { kind: 'largeTrade' }> => item.kind === 'largeTrade',
    );
    const largeTrades =
      twapMode === 'realtime'
        ? playheadMs > 0
          ? allLarge.filter((item) => item.timeMs <= playheadMs)
          : []
        : allLarge;
    const algoHits = displayAlgos.map((pattern) => ({ kind: 'algo' as const, pattern }));
    const transferHits: ReplayDetectionHit[] = [];
    if (symbol && transferByKey && transferByKey.size > 0) {
      for (const pattern of displayAlgos) {
        const peer = transferByKey.get(replayAlgoTransferKey(pattern, symbol));
        if (!peer) continue;
        transferHits.push({ kind: 'transfer', pattern, peer });
      }
    }
    return [
      ...nonTradeNonAlgo,
      ...iceV2Hits,
      ...largeTrades,
      ...algoHits,
      ...transferHits,
    ].sort((a, b) => replayDetectionListSortMs(a) - replayDetectionListSortMs(b));
  }, [detections, twapMode, realtimeAlgos, realtimeIceV2, playheadMs, symbol, transferByKey]);

  return (
    <ReplayDetectionsPanel
      className={className}
      items={items}
      visibility={visibility}
      onToggleKind={onToggleKind}
      twapMode={twapMode}
      onTwapModeChange={onTwapModeChange}
      priceDecimals={priceDecimals}
      playheadMs={playheadMs}
      onSeekMs={onSeekMs}
      onOpenSettings={onOpenSettings}
      loading={loading}
      loadingLabel={loadingLabel}
      symbol={symbol}
      transferByKey={transferByKey}
      showTransferToggle={showTransferToggle}
    />
  );
};

/**
 * Панель стратегии из стора.
 */
export const ReplaySessionStrategySlot: React.FC<{
  className?: string;
  priceDecimals: number;
  pnlScale: ReplayMoexPnlScale | null;
  onStrategyChange: (id: ReplayStrategyId) => void;
  onSeekMs: (ms: number) => void;
}> = ({ className, priceDecimals, pnlScale, onStrategyChange, onSeekMs }) => {
  const snapshot = useReplaySessionStore((s) => s.strategy);
  return (
    <ReplayStrategyPanel
      className={className}
      snapshot={snapshot}
      onStrategyChange={onStrategyChange}
      priceDecimals={priceDecimals}
      pnlScale={pnlScale}
      onSeekMs={onSeekMs}
    />
  );
};

/**
 * Панель виртуальной торговли из стора.
 */
export const ReplaySessionVirtualTradeSlot: React.FC<{
  className?: string;
  /** Тикер для колонок позиций/заявок */
  symbol?: string;
  priceDecimals: number;
  pnlScale: ReplayMoexPnlScale | null;
  ready: boolean;
  onResetSession: () => void;
  onCancelOrder?: (order: { price: number; side: 'buy' | 'sell' }) => void;
  onSeekMs: (ms: number) => void;
}> = ({
  className,
  symbol,
  priceDecimals,
  pnlScale,
  ready,
  onResetSession,
  onCancelOrder,
  onSeekMs,
}) => {
  const snapshot = useReplaySessionStore((s) => s.virtualTrade);
  const markPrice = useReplaySessionStore((s) => s.markPrice);
  const tradeLocked = useReplaySessionStore((s) => s.tradeLocked);

  return (
    <ReplayVirtualTradePanel
      className={className}
      snapshot={snapshot}
      markPrice={markPrice}
      symbol={symbol}
      priceDecimals={priceDecimals}
      pnlScale={pnlScale}
      tradeLocked={tradeLocked}
      drawdownLimitRub={REPLAY_VIRTUAL_DRAWDOWN_RUB}
      onResetSession={onResetSession}
      onCancelOrder={ready && !tradeLocked ? onCancelOrder : undefined}
      onSeekMs={onSeekMs}
    />
  );
};

/**
 * ATR-бейдж: playhead/mark из стора, без ререндера страницы.
 */
export const ReplaySessionAtrBadge: React.FC<{
  dataService: DataService | null;
  symbol: string;
  day: string;
  dayToMs: number;
  ready: boolean;
}> = ({ dataService, symbol, day, dayToMs, ready }) => {
  const atrByTicker = useChartAtrSettingsStore((state) => state.byTicker);
  const atrSetting = useMemo(
    () => getChartAtrTickerSetting(atrByTicker, symbol),
    [atrByTicker, symbol],
  );
  const playheadMs = useReplaySessionStore((s) => s.playheadMs);
  const markPrice = useReplaySessionStore((s) => s.markPrice);
  const { snapshot, isLoading } = useReplayChartAtrBadge(
    dataService,
    symbol,
    atrSetting.enabled && Boolean(symbol) && ready,
    atrSetting.resolution,
    atrSetting.period,
    playheadMs > 0 ? playheadMs : dayToMs,
    markPrice,
    `${symbol}|${day}`,
  );
  if (!atrSetting.enabled) return null;
  return (
    <ChartAtrBadgeView
      className="right-2 top-2"
      snapshot={snapshot}
      isLoading={isLoading}
      resolution={atrSetting.resolution}
      ticker={symbol}
    />
  );
};

/**
 * Плашки активных TWAP внизу слева — тот же вид, что на обычном графике.
 * «Сейчас» = playhead, не wall clock.
 */
export const ReplaySessionTwapBadges: React.FC<{
  /** Тикер реплея */
  symbol: string;
  /** День целиком или инкремент по playhead */
  twapMode: ReplayTwapDetectionMode;
  /** Алгосы режима «День» */
  algos: readonly MoexAlgoPattern[];
  /** Вид TWAP включён в детекциях */
  visible: boolean;
}> = ({ symbol, twapMode, algos, visible }) => {
  const playheadMs = useReplaySessionStore((s) => s.playheadMs);
  const realtimeAlgos = useReplaySessionStore((s) => s.realtimeAlgos);
  const source = twapMode === 'realtime' ? realtimeAlgos : algos;
  const badges = useMemo(
    () => (visible ? buildReplayActiveTwapBadges(source, playheadMs, symbol) : []),
    [visible, source, playheadMs, symbol],
  );
  if (!visible || badges.length === 0) return null;
  return (
    <ChartTwapBadgesView
      badges={badges}
      nowMs={playheadMs}
      style={{ bottom: 36, left: 8, width: 360 }}
    />
  );
};

/**
 * Авто-наклонки → imperative API графика.
 */
export const ReplaySessionAutoTrendlinesBridge: React.FC<{
  chartApiRef: React.RefObject<ReplayTradesChartHandle | null>;
  symbol: string;
  day: string;
  dayFromMs: number;
  dayToMs: number;
  candleStepSec: ReplayChartTimeframeSec;
}> = ({ chartApiRef, symbol, day, dayFromMs, dayToMs, candleStepSec }) => {
  const dataService = useDataService();
  const techAnalysisByTicker = useChartTechAnalysisSettingsStore((state) => state.byTicker);
  const techAnalysisLegacySeed = useChartTechAnalysisSettingsStore((state) => state.legacySeed);
  const techAnalysisSetting = useMemo(
    () => getChartTechAnalysisSetting(techAnalysisByTicker, symbol, techAnalysisLegacySeed),
    [techAnalysisByTicker, symbol, techAnalysisLegacySeed],
  );
  const playheadMs = useReplaySessionStore((s) => s.playheadMs);
  const enabled = isReplayAutoTrendlinesEnabled(techAnalysisSetting);
  const { lines } = useReplayAutoTrendlines(
    dataService,
    symbol,
    techAnalysisSetting,
    playheadMs > 0 ? playheadMs : dayFromMs,
    dayToMs,
    `${symbol}|${day}|${dayToMs}`,
    candleStepSec,
  );

  useEffect(() => {
    if (!enabled) {
      chartApiRef.current?.setAutoTrendlines([]);
      return;
    }
    chartApiRef.current?.setAutoTrendlines(lines as readonly UserDrawingTrendline[]);
  }, [chartApiRef, enabled, lines]);

  return null;
};

/**
 * Сборка workingOrders / position overlays из снимка (для applyPlayback).
 */
export function buildReplayOrderbookTradeOverlays(
  snap: ReplayVirtualTradeSnapshot,
  markPrice: number | null,
  pnlScale: ReplayMoexPnlScale | null,
  tradeLocked: boolean,
): {
  workingOrders: ScalpingOrderbookWorkingOrderMarker[];
  positionPnlBand: ScalpingOrderbookCanvasPositionPnlBand | null;
  positionBar: {
    avgPrice: number;
    qty: number;
    pnl: number;
    pnlLabel: string;
  } | null;
} {
  const workingOrders: ScalpingOrderbookWorkingOrderMarker[] = tradeLocked
    ? []
    : snap.workingOrders.map((o) => ({
        price: o.price,
        qty: o.qty,
        side: o.side,
      }));
  const positionPnlBand = resolveReplayVirtualPositionPnlBand(snap.position, markPrice);
  const pos = snap.position;
  if (!pos || pos.qty === 0 || !(pos.avgPrice > 0)) {
    return { workingOrders, positionPnlBand, positionBar: null };
  }
  const unreal = replayVirtualUnrealizedPnl(pos, markPrice);
  const { rub } = replayVirtualPnlToPointsAndRub(unreal, pnlScale);
  return {
    workingOrders,
    positionPnlBand,
    positionBar: {
      avgPrice: pos.avgPrice,
      qty: pos.qty,
      pnl: rub,
      pnlLabel: `${rub >= 0 ? '' : '−'}${Math.abs(Math.round(rub))
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}`,
    },
  };
}
