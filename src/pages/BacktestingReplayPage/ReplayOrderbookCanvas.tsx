// @ts-nocheck
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Snowflake } from 'lucide-react';
import { toast } from 'sonner';
import {
  ScalpingOrderbookCanvas,
  type ScalpingOrderbookCanvasHandle,
} from '../Scalping/ScalpingOrderbookCanvas';
import { ScalpingOrderbookSettingsControls } from '../Scalping/ScalpingOrderbookSettingsControls';
import {
  defaultScalpingOrderbookTickerSettings,
  upsertScalpingOrderbookTickerSettings,
  type ScalpingOrderbookTickerSettings,
} from '../Scalping/scalping-orderbook-settings';
import {
  formatScalpingOrderbookPrice,
  resolveReplayTwOrderbookTheme,
  SCALPING_ORDERBOOK_POSITION_BAR_H,
  type ScalpingOrderbookLadderSide,
  type ScalpingOrderbookPositionBar,
  type ScalpingOrderbookWorkingOrderMarker,
} from '../Scalping/scalping-orderbook-draw';
import type {
  ScalpingOrderbookBook,
  ScalpingOrderbookTrade,
  ScalpingOrderbookTradeCluster,
} from '../Scalping/scalping-orderbook-types';
import { moexTapeIcePriceKey } from '../ScalpingMoex/detection/moex-tape-ice-detection';
import {
  icebergSignalBareSymbol,
  playIcebergFinishedSignal,
  playIcebergSignal,
} from '../../sounds/scalp-signal-sounds';
import { replaySessionStore } from './replay-session.store';
import { useReplaySessionStore } from './use-replay-session-store';
import { ReplayQuickVolumePanel } from './ReplayQuickVolumePanel';
import type { ReplayIceV2Level } from './replay-ice-v2';

/** Пока озвучка ice в реплее только для CNYRUB_TOM (кастомные Ask/Bid). */
const REPLAY_ICEBERG_SOUND_SYMBOLS = new Set(['CNYRUB_TOM']);

/** Активные уровни ice (side+price) для трекинга звука. */
function activeIcebergLevelsFromReplay(
  levels: readonly ReplayIceV2Level[],
): Array<{ price: number; side: 'bid' | 'ask' }> {
  const out: Array<{ price: number; side: 'bid' | 'ask' }> = [];
  const seen = new Set<string>();
  for (const level of levels) {
    if (!level.active || !(level.price > 0)) continue;
    if (level.side !== 'bid' && level.side !== 'ask') continue;
    const priceKey = moexTapeIcePriceKey(level.price);
    if (!priceKey) continue;
    const key = `${level.side}|${priceKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ price: level.price, side: level.side });
  }
  return out;
}

export { resolveReplayTwOrderbookTheme };

export interface ReplayOrderbookCanvasProps {
  /** Стакан */
  book: ScalpingOrderbookBook | null;
  /** Кластеры сделок (лента шариков) */
  clusters: readonly ScalpingOrderbookTradeCluster[];
  /** Сделки для столбиков кластеров 5 мин */
  trades?: readonly ScalpingOrderbookTrade[];
  /** Playhead (initial; тики — applyPlayback) */
  playheadMs?: number;
  /** Скорость реплея — окна «объём/с» × speed по event_time */
  replaySpeed?: number;
  /** Сброс центра при новой загрузке */
  resetKey?: string | number;
  /** Принудительно центрировать на mid BBO (клик по детекции) */
  recenterKey?: string | number;
  /** Ключ настроек стакана (тикер) */
  settingsKey?: string;
  /** Подпись тикера в модалке настроек */
  tickerLabel?: string;
  /**
   * Шаг цены (minstep) с биржи / MD API.
   * Если не задан — выводится из цен стакана (может быть мельче реального minstep).
   */
  priceTick?: number | null;
  /** Сообщение при пустых данных */
  emptyMessage?: string;
  /** className */
  className?: string;
  /** Виртуальная торговля: клик ЛКМ/ПКМ по цене */
  onBookTradeClick?: (hit: {
    /** Alt (в live — reduce-only; в реплее игнорируется) */
    altKey?: boolean;
    /** V (в live — стоп; в реплее игнорируется) */
    vKey?: boolean;
    price: number;
    side: ScalpingOrderbookLadderSide;
    button: 'left' | 'right';
  }) => void;
  /** Рельс лимиток (данные — через applyPlayback) */
  showOrderRail?: boolean;
  /** Отмена лимитки по ✕ */
  onWorkingOrderCancel?: (order: ScalpingOrderbookWorkingOrderMarker) => void;
  /** Показать панель быстрого объёма */
  showQuickVolume?: boolean;
  /** Выбранный объём изменился */
  onQuickVolumeChange?: (volume: number) => void;
  /** Окно агрегации тиков из настроек (для пересборки ленты в плеере) */
  onTicksAggregateMsChange?: (ms: number) => void;
}

/** Imperative API стакана — без React на каждом тике. */
export interface ReplayOrderbookCanvasHandle {
  /** Стакан / лента / playhead / оверлеи торговли */
  applyPlayback(next: {
    book: ScalpingOrderbookBook | null;
    clusters: readonly ScalpingOrderbookTradeCluster[];
    trades: readonly ScalpingOrderbookTrade[];
    playheadMs: number;
    workingOrders?: readonly ScalpingOrderbookWorkingOrderMarker[];
    positionPnlBand?: import('../Scalping/ScalpingOrderbookCanvas').ScalpingOrderbookCanvasPositionPnlBand | null;
    positionBar?: ScalpingOrderbookPositionBar | null;
    /** Активные цены ice — подсветка без ожидания React */
    icebergPrices?: readonly number[];
  }): void;
}

/**
 * Canvas стакан+лента для реплея (данные с плеера, без live WS).
 * Обёртка над {@link ScalpingOrderbookCanvas}; горячий путь — {@link ReplayOrderbookCanvasHandle.applyPlayback}.
 */
export const ReplayOrderbookCanvas = forwardRef<ReplayOrderbookCanvasHandle, ReplayOrderbookCanvasProps>(
  function ReplayOrderbookCanvas(
    {
      book,
      clusters,
      trades = [],
      playheadMs = 0,
      replaySpeed = 1,
      resetKey,
      recenterKey,
      settingsKey = '',
      tickerLabel = '',
      priceTick = null,
      emptyMessage,
      className,
      onBookTradeClick,
      showOrderRail = false,
      onWorkingOrderCancel,
      showQuickVolume = false,
      onQuickVolumeChange,
      onTicksAggregateMsChange,
    },
    ref,
  ) {
    const { t } = useTranslation();
    const canvasApiRef = useRef<ScalpingOrderbookCanvasHandle | null>(null);
    const onTicksAggregateMsChangeRef = useRef(onTicksAggregateMsChange);
    onTicksAggregateMsChangeRef.current = onTicksAggregateMsChange;
    const [settings, setSettings] = useState<ScalpingOrderbookTickerSettings>(() =>
      defaultScalpingOrderbookTickerSettings(),
    );
    /** Полоса позиции — флаг в session store (данные бара только через applyPlayback). */
    const hasPositionBar = useReplaySessionStore((s) => s.orderbookHasPositionBar);
    const playing = useReplaySessionStore((s) => s.playing);
    const realtimeIceV2 = useReplaySessionStore((s) => s.realtimeIceV2);
    /** Только для озвучки/тоста; подсветка строк — через applyPlayback.icebergPrices. */
    const activeIcebergLevels = useMemo(
      () => activeIcebergLevelsFromReplay(realtimeIceV2),
      [realtimeIceV2],
    );

    /** Ключи side|price, по которым уже был сигнал (как в live-стакане). */
    const icebergSoundKeysRef = useRef<Set<string>>(new Set());
    /** Первый снимок / seek на паузе — запомнить без звука. */
    const icebergSoundPrimedRef = useRef(false);

    const onSettingsChange = useCallback((next: ScalpingOrderbookTickerSettings) => {
      setSettings(next);
      onTicksAggregateMsChangeRef.current?.(next.ticksAggregateMs);
    }, []);

    useEffect(() => {
      icebergSoundKeysRef.current = new Set();
      icebergSoundPrimedRef.current = false;
    }, [settingsKey]);

    /**
     * Трекинг ice + озвучка (CNYRUB_TOM): появление / снятие уровня.
     * На паузе и при seek — только prime, без звука (как seed в live).
     */
    useEffect(() => {
      const bare = icebergSignalBareSymbol(settingsKey || tickerLabel);
      const soundsEnabledForSymbol = REPLAY_ICEBERG_SOUND_SYMBOLS.has(bare);
      const levelSignalKey = (level: { price: number; side: 'bid' | 'ask' }): string => {
        const priceKey = moexTapeIcePriceKey(level.price);
        return priceKey ? `${level.side}|${priceKey}` : '';
      };

      if (!soundsEnabledForSymbol) {
        icebergSoundKeysRef.current = new Set();
        icebergSoundPrimedRef.current = false;
        return;
      }

      // Пауза / seek: синхронизируем ключи без сигналов.
      if (!playing) {
        icebergSoundKeysRef.current = new Set(
          activeIcebergLevels.map(levelSignalKey).filter(Boolean),
        );
        icebergSoundPrimedRef.current = true;
        return;
      }

      if (!icebergSoundPrimedRef.current) {
        icebergSoundKeysRef.current = new Set(
          activeIcebergLevels.map(levelSignalKey).filter(Boolean),
        );
        icebergSoundPrimedRef.current = true;
        return;
      }

      const prevKeys = icebergSoundKeysRef.current;
      const nextKeys = new Set(activeIcebergLevels.map(levelSignalKey).filter(Boolean));
      const appeared = activeIcebergLevels.filter((level) => {
        const key = levelSignalKey(level);
        return Boolean(key) && !prevKeys.has(key);
      });
      let finishedCount = 0;
      for (const key of prevKeys) {
        if (!nextKeys.has(key)) finishedCount += 1;
      }
      icebergSoundKeysRef.current = nextKeys;

      const soundsOn = settings.signalSoundsEnabled !== false;
      if (finishedCount > 0 && soundsOn) {
        playIcebergFinishedSignal();
      }
      if (!appeared.length) return;
      const symbol = bare;
      if (soundsOn) {
        playIcebergSignal(symbol, appeared);
      }
      const details = appeared
        .map((level) => {
          const sideLabel = t(
            level.side === 'bid' ? 'scalpingMoex.icebergSideBid' : 'scalpingMoex.icebergSideAsk',
          );
          return t('scalpingMoex.icebergToastDescription', {
            side: sideLabel,
            price: formatScalpingOrderbookPrice(level.price),
          });
        })
        .join(', ');
      toast.message(t('scalpingMoex.icebergToastTitle', { ticker: symbol }), {
        description: details,
        icon: <Snowflake className="size-4 text-sky-400" aria-hidden />,
      });
    }, [
      activeIcebergLevels,
      playing,
      settings.signalSoundsEnabled,
      settingsKey,
      t,
      tickerLabel,
    ]);

    const onBookCompressionChange = useCallback(
      (next: number) => {
        if (!settingsKey) return;
        setSettings(upsertScalpingOrderbookTickerSettings(settingsKey, { bookCompression: next }));
      },
      [settingsKey],
    );

    useImperativeHandle(ref, () => ({
      applyPlayback(next) {
        const bar = next.positionBar;
        const nextHasBar = bar != null && Number.isFinite(bar.qty) && bar.qty !== 0;
        if (nextHasBar !== replaySessionStore.getSnapshot().orderbookHasPositionBar) {
          replaySessionStore.patch({ orderbookHasPositionBar: nextHasBar });
        }
        canvasApiRef.current?.applySnapshot({
          book: next.book,
          clusters: next.clusters,
          trades: next.trades,
          playheadMs: next.playheadMs,
          workingOrders: next.workingOrders,
          positionPnlBand: next.positionPnlBand,
          positionBar: next.positionBar,
          icebergPrices: next.icebergPrices,
        });
      },
    }));

    const quickVolumeBottomPx = hasPositionBar ? SCALPING_ORDERBOOK_POSITION_BAR_H + 4 : 4;

    return (
      <ScalpingOrderbookCanvas
        ref={canvasApiRef}
        book={book}
        clusters={clusters}
        trades={trades}
        playheadMs={playheadMs}
        resetKey={resetKey}
        recenterKey={recenterKey}
        emptyMessage={emptyMessage}
        noBookMessage="Нет снимка стакана в выбранном периоде"
        theme="tradingview"
        bookVolumeUnit="lots"
        tapeVolumeUnit={settings.ticksVolumeUnit}
        bookQtyFormat={settings.bookQtyFormat}
        tapeQtyFormat={settings.tapeQtyFormat}
        volumeGoldMax={settings.volumeRowFill}
        largeVolume1={settings.largeVolume1}
        largeVolume2={settings.largeVolume2}
        ticksMinLots={settings.ticksMinLots}
        ticksHideFiltered={settings.ticksHideFiltered}
        avgVolumeWindowSec={settings.avgVolumeWindowSec}
        bookCompression={settings.bookCompression}
        useWebGl={settings.useWebGl}
        onBookCompressionChange={onBookCompressionChange}
        replaySpeed={replaySpeed}
        showClusterColumns={settings.showClusterColumns}
        priceTick={priceTick}
        onBookTradeClick={onBookTradeClick}
        showOrderRail={showOrderRail}
        onWorkingOrderCancel={onWorkingOrderCancel}
        className={className ?? 'absolute inset-0 min-h-0 min-w-0 rounded-[2px] bg-card'}
      >
        <ScalpingOrderbookSettingsControls
          settingsKey={settingsKey}
          tickerLabel={tickerLabel || settingsKey}
          onSettingsChange={onSettingsChange}
          showClusterColumns={settings.showClusterColumns}
          showOrderRail={showOrderRail}
          showPositionBar={hasPositionBar}
        />
        {showQuickVolume ? (
          <ReplayQuickVolumePanel
            showClusterColumns={settings.showClusterColumns}
            showOrderRail={showOrderRail}
            showPositionBar={hasPositionBar}
            bottomOffsetPx={quickVolumeBottomPx}
            onVolumeChange={onQuickVolumeChange}
          />
        ) : null}
      </ScalpingOrderbookCanvas>
    );
  },
);
