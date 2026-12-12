// @ts-nocheck
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DataService } from '../../api/common/data.service';
import {
  appendScalpingOrderbookClusterTrades,
  resolveScalpingOrderbookClusterTradeKeepMs,
} from '../Scalping/scalping-orderbook-clusters';
import { mergeScalpingOrderbookTradeClusters } from '../Scalping/scalping-orderbook-draw';
import type {
  ScalpingOrderbookBook,
  ScalpingOrderbookTrade,
  ScalpingOrderbookTradeCluster,
} from '../Scalping/scalping-orderbook-types';
import { ScalpingOrderbookSettingsControls } from '../Scalping/ScalpingOrderbookSettingsControls';
import {
  defaultScalpingOrderbookTickerSettings,
  upsertScalpingOrderbookTickerSettings,
  type ScalpingOrderbookTickerSettings,
} from '../Scalping/scalping-orderbook-settings';
import {
  ScalpingOrderbookCanvas,
  type ScalpingOrderbookCanvasHandle,
} from '../Scalping/ScalpingOrderbookCanvas';
import { ScalpingOrderbookEmbeddedChartFrame } from '../Scalping/ScalpingOrderbookEmbeddedChartFrame';
import { OrderbookQuickVolumePanel } from '../../quick-volume/OrderbookQuickVolumePanel';
import { buildCifraLastTradeDedupeKey, mapCifraQuoteToScalpingTrade } from './cifra-scalping-map';
import { stripCifraScalpingPrefix } from './cifra-securities-search';

export interface CifraScalpingOrderbookWidgetProps {
  /** DataService */
  dataService: DataService | undefined;
  /** Тикер вотчлиста (`CIFRA:SBER` или bare) */
  symbol: string;
  /** Клик по цене в стакане → подставить в заявку */
  onPricePick?: (price: number) => void;
}

/**
 * Canvas-стакан Цифры: book из orderbook WS + last trade из quote ltp/lts/ltt.
 * Отрисовка — {@link ScalpingOrderbookCanvas}.
 */
export const CifraScalpingOrderbookWidget: React.FC<CifraScalpingOrderbookWidgetProps> = ({
  dataService,
  symbol,
  onPricePick,
}) => {
  const { t } = useTranslation();
  const canvasApiRef = useRef<ScalpingOrderbookCanvasHandle | null>(null);
  const bookRef = useRef<ScalpingOrderbookBook | null>(null);
  const clustersRef = useRef<ScalpingOrderbookTradeCluster[]>([]);
  /** Сырые сделки для footprint (столбики кластеров объёма). */
  const tradesRef = useRef<ScalpingOrderbookTrade[]>([]);
  const lastTradeKeyRef = useRef('');
  const hasOrderbookRef = useRef(false);
  const [settings, setSettings] = useState<ScalpingOrderbookTickerSettings>(() =>
    defaultScalpingOrderbookTickerSettings(),
  );
  /** ТФ кластеров без перезапуска WS-подписки. */
  const clusterBucketMsRef = useRef(settings.clusterBucketMs);
  clusterBucketMsRef.current = settings.clusterBucketMs;
  const [lastTradeLabel, setLastTradeLabel] = useState<string | null>(null);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [bookLoading, setBookLoading] = useState(false);
  /** Первый непустой снимок стакана (для quick volume). */
  const [bookReady, setBookReady] = useState(false);

  const bareSymbol = stripCifraScalpingPrefix(symbol);
  const emptyMessage = !bareSymbol ? 'Выберите тикер' : !dataService ? 'Нет подключения к рынку' : undefined;
  const loadingMessage =
    bookLoading && !emptyMessage ? t('scalpingMoex.loadingOrderbookCifra') : null;

  const settingsKey = bareSymbol ? `CIFRA:${bareSymbol}` : '';

  const onSettingsChange = useCallback((next: ScalpingOrderbookTickerSettings) => {
    setSettings(next);
  }, []);

  const onBookCompressionChange = useCallback(
    (next: number) => {
      if (!settingsKey) return;
      setSettings(upsertScalpingOrderbookTickerSettings(settingsKey, { bookCompression: next }));
    },
    [settingsKey],
  );

  const onEmbeddedChartOpenChange = useCallback(
    (open: boolean) => {
      if (!settingsKey) return;
      setSettings(upsertScalpingOrderbookTickerSettings(settingsKey, { embeddedChartOpen: open }));
    },
    [settingsKey],
  );

  const onBookCumulativeVolumesChange = useCallback(
    (enabled: boolean) => {
      if (!settingsKey) return;
      setSettings(upsertScalpingOrderbookTickerSettings(settingsKey, { bookCumulativeVolumes: enabled }));
    },
    [settingsKey],
  );

  const onClusterBucketMsChange = useCallback(
    (bucketMs: number) => {
      if (!settingsKey) return;
      setSettings(upsertScalpingOrderbookTickerSettings(settingsKey, { clusterBucketMs: bucketMs }));
    },
    [settingsKey],
  );

  useEffect(() => {
    bookRef.current = null;
    clustersRef.current = [];
    tradesRef.current = [];
    lastTradeKeyRef.current = '';
    hasOrderbookRef.current = false;
    setLastTradeLabel(null);
    setStatusLabel(bareSymbol && dataService ? `Подписка CIFRA:${bareSymbol}…` : null);
    setBookReady(false);
    setBookLoading(Boolean(dataService && bareSymbol));
    canvasApiRef.current?.applySnapshot({ book: null, clusters: [], trades: [] });

    if (!dataService || !bareSymbol) {
      setBookLoading(false);
      return;
    }

    const bookSub = dataService.cifraSubscribeOrderbook(bareSymbol).subscribe({
      next: (book) => {
        if ((book.bids?.length ?? 0) === 0 && (book.asks?.length ?? 0) === 0) {
          return;
        }
        hasOrderbookRef.current = true;
        bookRef.current = book;
        setBookLoading(false);
        setBookReady(true);
        setStatusLabel(`Стакан CIFRA:${bareSymbol}`);
        canvasApiRef.current?.applySnapshot({
          book: bookRef.current,
          clusters: clustersRef.current,
          trades: tradesRef.current,
        });
      },
    });
    const quoteSub = dataService.cifraSubscribeQuotes(bareSymbol).subscribe({
      next: (quote) => {
        if (!hasOrderbookRef.current && quote.bid && quote.ask) {
          bookRef.current = {
            bids: [{ price: quote.bid, qty: quote.bidSize && quote.bidSize > 0 ? quote.bidSize : 1 }],
            asks: [{ price: quote.ask, qty: quote.askSize && quote.askSize > 0 ? quote.askSize : 1 }],
          };
          setBookLoading(false);
          setBookReady(true);
          setStatusLabel(`BBO CIFRA:${bareSymbol}`);
        }
        const key = buildCifraLastTradeDedupeKey(quote);
        if (key === lastTradeKeyRef.current) {
          canvasApiRef.current?.applySnapshot({
            book: bookRef.current,
            clusters: clustersRef.current,
            trades: tradesRef.current,
          });
          return;
        }
        const trade = mapCifraQuoteToScalpingTrade(quote);
        if (trade) {
          lastTradeKeyRef.current = key;
          clustersRef.current = mergeScalpingOrderbookTradeClusters(
            clustersRef.current,
            [trade],
            settings.ticksAggregateMs,
          );
          tradesRef.current = appendScalpingOrderbookClusterTrades(tradesRef.current, [trade], {
            keepMs: resolveScalpingOrderbookClusterTradeKeepMs(clusterBucketMsRef.current),
          });
          const timeLabel = quote.ltt?.trim() || new Date(trade.timeMs).toLocaleTimeString('ru-RU');
          setLastTradeLabel(`${trade.price} · ${trade.qty} · ${timeLabel}`);
        } else if (quote.price > 0) {
          const timeLabel = quote.ltt?.trim() || '';
          setLastTradeLabel(timeLabel ? `${quote.price} · ${timeLabel}` : String(quote.price));
        }
        canvasApiRef.current?.applySnapshot({
          book: bookRef.current,
          clusters: clustersRef.current,
          trades: tradesRef.current,
        });
      },
    });

    return () => {
      bookSub.unsubscribe();
      quoteSub.unsubscribe();
    };
  }, [dataService, bareSymbol, settings.ticksAggregateMs]);

  const hasFooter = Boolean(lastTradeLabel || statusLabel);
  const quickVolumeBottomPx = hasFooter ? 28 : 4;

  return (
    <ScalpingOrderbookEmbeddedChartFrame
      className="absolute inset-0 bg-card"
      ticker={bareSymbol ? `CIFRA:${bareSymbol}` : ''}
      chartOpen={settings.embeddedChartOpen === true}
    >
    <ScalpingOrderbookCanvas
      ref={canvasApiRef}
      resetKey={bareSymbol || 'empty'}
      emptyMessage={emptyMessage}
      noBookMessage={t('scalpingMoex.noOrderbookData')}
      loadingMessage={loadingMessage}
      theme="css"
      bookVolumeUnit="lots"
      tapeVolumeUnit={settings.ticksVolumeUnit}
      volumeGoldMax={settings.volumeRowFill}
      largeVolume1={settings.largeVolume1}
      largeVolume2={settings.largeVolume2}
      ticksMinLots={settings.ticksMinLots}
      ticksHideFiltered={settings.ticksHideFiltered}
      bookQtyFormat={settings.bookQtyFormat}
      tapeQtyFormat={settings.tapeQtyFormat}
      avgVolumeWindowSec={settings.avgVolumeWindowSec}
      bookCompression={settings.bookCompression}
      useWebGl={settings.useWebGl}
      showClusterColumns={settings.showClusterColumns}
      clusterBucketMs={settings.clusterBucketMs}
      onClusterBucketMsChange={onClusterBucketMsChange}
      onBookCompressionChange={onBookCompressionChange}
      embeddedChartOpen={settings.embeddedChartOpen === true}
      onEmbeddedChartOpenChange={onEmbeddedChartOpenChange}
      bookCumulativeVolumes={settings.bookCumulativeVolumes === true}
      onBookCumulativeVolumesChange={onBookCumulativeVolumesChange}
      onPricePick={onPricePick}
      stopWheelPropagation
      className="absolute inset-0 min-h-0 min-w-0 bg-card"
    >
      {(lastTradeLabel || statusLabel) && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center justify-center gap-0.5 bg-card/95 px-2 py-1 text-[10px] font-medium tabular-nums text-foreground">
          {statusLabel ? <span className="text-muted-foreground">{statusLabel}</span> : null}
          {lastTradeLabel ? <span>{lastTradeLabel}</span> : null}
        </div>
      )}
      <ScalpingOrderbookSettingsControls
        settingsKey={settingsKey}
        tickerLabel={`CIFRA:${bareSymbol}`}
        onSettingsChange={onSettingsChange}
      />
      {bareSymbol && bookReady && !emptyMessage ? (
        <OrderbookQuickVolumePanel
          instrument={`CIFRA:${bareSymbol}`}
          showClusterColumns={settings.showClusterColumns}
          bottomOffsetPx={quickVolumeBottomPx}
        />
      ) : null}
    </ScalpingOrderbookCanvas>
    </ScalpingOrderbookEmbeddedChartFrame>
  );
};
