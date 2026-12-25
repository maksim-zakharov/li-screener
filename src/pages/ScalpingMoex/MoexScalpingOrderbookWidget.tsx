// @ts-nocheck
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Orderbook } from 'alor-api';
import type { Subscription } from 'rxjs';
import { useTranslation } from 'react-i18next';
import { Lock, Snowflake } from 'lucide-react';
import { toast } from 'sonner';
import {
  notifyOrderCanceled,
  notifyOrderSubmitted,
  notifyOrdersCanceled,
} from '@max89701/react-bybit-uikit/order-toast';
import { ALOR_ALLTRADES_SEED_LOOKBACK_MS, type DataService } from '../../api/common/data.service';
import { resolveIsAdmin } from '../../constants/admin';
import { mergeWorkingOrdersWithDrafts } from '../../CryptoArbs/components/cryptoArbsBybitOrderbookTrade';
import { buildGridLegs } from '../../trade/fsr-trade/chart-order-grid';
import { observeFsrOrderbook, observeFsrTrades } from '../../trade/fsr-trade/fsr-orderbook.rxjs';
import { fetchFsrInstrumentPip } from '../../trade/fsr-trade/fsr-position-pl';
import { confirmFsrLimitIfRequired } from '../../trade/fsr-trade/fsr-trade-confirm';
import { cancelFsrOrder, placeFsrLimit, placeFsrStop } from '../../trade/fsr-trade/fsr-trade.client';
import { notifyFsrTradeError } from '../../trade/fsr-trade/fsr-trade-notify';
import { readFsrTradeKey } from '../../trade/fsr-trade/fsr-trade.storage';
import {
  FSR_TRADE_SETTINGS_EVENT,
} from '../../trade/fsr-trade/useFsrChartBrokerSync';
import {
  getFsrAccountState,
  observeFsrAccountSnapshot,
} from '../../trade/fsr-trade/fsr-account-state.rxjs';
import type { FsrAccountStreamEvent } from '../../trade/fsr-trade/fsr-trade.types';
import { subscribeFsrAccountHub } from '../../trade/fsr-trade/fsr-ws-hub';
import { OrderbookQuickVolumePanel } from '../../quick-volume/OrderbookQuickVolumePanel';
import { cn } from '../../lib/utils';
import {
  appendScalpingOrderbookClusterTrades,
  resolveScalpingOrderbookClusterTradeKeepMs,
} from '../Scalping/scalping-orderbook-clusters';
import {
  formatScalpingOrderbookPrice,
  mergeScalpingOrderbookTradeClusters,
  SCALPING_ORDERBOOK_POSITION_BAR_FONT_PX,
  SCALPING_ORDERBOOK_POSITION_BAR_H,
  type ScalpingOrderbookLadderSide,
  type ScalpingOrderbookWorkingOrderMarker,
} from '../Scalping/scalping-orderbook-draw';
import type {
  ScalpingOrderbookBook,
  ScalpingOrderbookTrade,
  ScalpingOrderbookTradeCluster,
} from '../Scalping/scalping-orderbook-types';
import { ScalpingOrderbookSettingsControls } from '../Scalping/ScalpingOrderbookSettingsControls';
import {
  defaultScalpingOrderbookTickerSettings,
  getScalpingOrderbookTickerSettings,
  loadScalpingOrderbookSettingsMap,
  MOEX_ORDERBOOK_DEFAULT_DEPTH,
  upsertScalpingOrderbookTickerSettings,
  type ScalpingOrderbookDataSource,
  type ScalpingOrderbookTickerSettings,
} from '../Scalping/scalping-orderbook-settings';
import {
  ScalpingOrderbookCanvas,
  type ScalpingOrderbookCanvasHandle,
  type ScalpingOrderbookCanvasPositionPnlBand,
} from '../Scalping/ScalpingOrderbookCanvas';
import {
  isScalpingOrderbookBatchTapeEnabled,
  isScalpingOrderbookBoardChartsEnabled,
  isScalpingOrderbookBoardWebGlEnabled,
  isScalpingOrderbookCoalesceBookEnabled,
  recordScalpingOrderbookBook,
  recordScalpingOrderbookTrade,
  SCALPING_ORDERBOOK_BOOK_COALESCE_MS,
  subscribeScalpingOrderbookBatchTape,
  subscribeScalpingOrderbookBoardCharts,
  subscribeScalpingOrderbookBoardWebGl,
  subscribeScalpingOrderbookCoalesceBook,
} from '../Scalping/scalping-orderbook-perf';
import { ScalpingOrderbookEmbeddedChartFrame } from '../Scalping/ScalpingOrderbookEmbeddedChartFrame';
import { useAppSelector } from '../../store';
import {
  mapAlorOrderbookToScalping,
  mapAlorTradeToScalping,
} from './moex-scalping-orderbook-map';
import {
  countMoexPriceTickDecimals,
  mapFsrOrdersToWorkingMarkers,
  resolveWorkingOrderCancelIds,
  roundMoexOrderbookPriceToTick,
} from './moex-scalping-fsr-orders';
import { findFsrBookPositionForSymbol } from './moex-scalping-fsr-position';
import {
  findCassandraBookPositionForSymbol,
  mapCassandraLiveOrdersToWorkingMarkers,
  resolveCassandraConfirmedWorkingOrders,
} from './moex-scalping-cassandra';
import {
  cancelAllCassandraOrders,
  cancelCassandraOrdersBySecurityByPrice,
  fetchCassandraSecurityByTicker,
  placeCassandraLimit,
  resolveCassandraTradeDecimals,
} from '../../trade/cassandra-trade/cassandra-trade.client';
import { cassandraOrdersStore } from '../../trade/cassandra-trade/cassandra-orders.store';
import {
  hasCassandraSession,
  useCassandraGroupOrders,
  useCassandraOrders,
  useCassandraPositions,
} from '../../trade/cassandra-trade/useCassandraPositionsSync';
import { fetchMoexSecurityOrderbookMeta } from './moex-securities-search';
import {
  buildMoexScalpingPositionPnlBand,
  computeMoexScalpingPositionPnl,
  computeMoexScalpingPositionPnlPoints,
  formatMoexScalpingPositionAvgPrice,
  formatMoexScalpingPositionPnlByUnit,
  formatMoexScalpingPositionQty,
  loadMoexScalpingPnlDisplayUnit,
  resolveMoexScalpingMarkPrice,
  saveMoexScalpingPnlDisplayUnit,
  type MoexScalpingBookPosition,
  type MoexScalpingPnlDisplayUnit,
  type MoexScalpingPnlScale,
} from './moex-scalping-positions';
import {
  MoexDensityTracker,
  MOEX_EU_SHORT_DENSITY_MIN_VOLUME,
  MOEX_SI_LONG_DENSITY_MIN_VOLUME,
  normalizeMoexDensityPriceKey,
  usesMoexEuShortDensityTracking,
  usesMoexLocalDensityTracking,
} from './detection/moex-density-detection';
import {
  MoexTapeIceTracker,
  moexTapeIceMinVolume,
  moexTapeIcePriceKey,
  usesMoexTapeIceDetection,
} from './detection/moex-tape-ice-detection';
import {
  playCscalpSignal,
  playDensityFinishedSignal,
  playDensityRemovedSignal,
  playDensitySignal,
  playIcebergFinishedSignal,
  playIcebergSignal,
} from '../../sounds/scalp-signal-sounds';
import { alertsStoreApi, useAlertsForTicker } from '../../stores/alerts';
import {
  scalpingVisualLevelsApi,
  useScalpingVisualLevels,
} from '../../stores/scalping-visual-levels/scalping-visual-levels.store';
import {
  observeSyntheticOrderbook,
  observeSyntheticTrades,
  resolveSyntheticInstrumentMeta,
} from '../../pages/TestOrderbookPage/synthetic-orderbook-feed';

export { mapAlorOrderbookToScalping, mapAlorTradeToScalping } from './moex-scalping-orderbook-map';
export {
  findFsrBookPositionForSymbol,
  mapFsrPositionToMoexScalpingBook,
} from './moex-scalping-fsr-position';

export interface MoexScalpingOrderbookWidgetProps {
  /** DataService для WS-подписок Alor MOEX */
  dataService: DataService | undefined;
  /** Тикер MOEX */
  symbol: string;
  /** Цены айсбергов для синей подсветки строк стакана */
  icebergPrices?: readonly number[];
  /**
   * Активные айсберги с стороной (toast / дедуп сигнала).
   * Если не задано — только цены из `icebergPrices` (без bid/ask в тосте).
   */
  icebergLevels?: readonly { price: number; side: 'bid' | 'ask' }[];
  /** Цены плотностей для фиолетовой подсветки строк стакана */
  densityPrices?: readonly number[];
  /** Позиция дневника для подсветки avg и футера (null — скрыто) */
  position?: MoexScalpingBookPosition | null;
  /** Клик по цене → подставить в заявку (Workspace и т.п.) */
  onPricePick?: (price: number) => void;
  /**
   * Торговля FSR из стакана: позиция + лимитки (клик / ✕ / Space).
   * Нужны admin + trade-key.
   */
  enableFsrTrade?: boolean;
  /**
   * Торговля Cassandra из стакана (лимитки + позиция).
   * Нужна сессия Cassandra в Настройках.
   */
  enableCassandraTrade?: boolean;
  /**
   * Тестовый поток стакана/ленты вместо Alor/FSR (очень частые кадры).
   * Для `/test-orderbook` — нагрузка без реальных данных.
   */
  syntheticData?: boolean;
}

/**
 * Canvas-стакан MOEX: данные Alor WS или FSR; отрисовка — {@link ScalpingOrderbookCanvas}.
 * Для ROSN / VKCO / CNYRUB_TOM / CNY000000TOD / CNY-*.** / CNYRUBF сам считает tape-ice по ленте (Board/Twaps без панели детекций).
 * Для SI-*.** сам считает плотности ≥ 500 лотов (bid/ask; Board/Twaps без панели детекций).
 * Для EU-*.** сам считает шорт-плотности ≥ 500 лотов (ask).
 */
export const MoexScalpingOrderbookWidget: React.FC<MoexScalpingOrderbookWidgetProps> = ({
  dataService,
  symbol,
  icebergPrices = [],
  icebergLevels = [],
  densityPrices = [],
  position = null,
  onPricePick,
  enableFsrTrade = false,
  enableCassandraTrade = false,
  syntheticData = false,
}) => {
  const { t } = useTranslation();
  const canvasApiRef = useRef<ScalpingOrderbookCanvasHandle | null>(null);
  const bookRef = useRef<ScalpingOrderbookBook | null>(null);
  const clustersRef = useRef<ScalpingOrderbookTradeCluster[]>([]);
  /** Сырые сделки для footprint (столбики кластеров объёма). */
  const tradesRef = useRef<ScalpingOrderbookTrade[]>([]);
  const positionRef = useRef<MoexScalpingBookPosition | null>(position);
  /** Локальный tape-ice (ROSN/VKCO 100к, TOM/TOD 10к, CNY-фьюч/CNYRUBF 20к). */
  const tapeIceTrackerRef = useRef<MoexTapeIceTracker | null>(null);
  const [tapeIcebergLevels, setTapeIcebergLevels] = useState<
    readonly { price: number; side: 'bid' | 'ask' }[]
  >([]);
  /** Локальные плотности SI bid/ask или EU ask ≥ 500 (без sessionKeep у SI — keep 5с после ухода). */
  const siDensityTrackerRef = useRef<MoexDensityTracker | null>(null);
  const siDensityDayKeyRef = useRef<string>('');
  const [siDensityLevels, setSiDensityLevels] = useState<
    readonly {
      price: number;
      side: 'bid' | 'ask';
      volume: number;
      changeKind: 'active' | 'eating' | 'eaten' | 'removed';
    }[]
  >([]);
  const [settings, setSettings] = useState<ScalpingOrderbookTickerSettings>(() =>
    defaultScalpingOrderbookTickerSettings(),
  );
  /** ТФ кластеров без перезапуска WS-подписки. */
  const clusterBucketMsRef = useRef(settings.clusterBucketMs);
  clusterBucketMsRef.current = settings.clusterBucketMs;
  /** Ждём первый снимок книги после подписки. */
  const [bookLoading, setBookLoading] = useState(false);
  /** Первый непустой снимок стакана получен (для quick volume). */
  const [bookReady, setBookReady] = useState(false);
  /**
   * Гейт по Alor `tradingStatus`: checking → securities;
   * open → подписка; closed (18) → без стакана.
   */
  const [marketGate, setMarketGate] = useState<'idle' | 'checking' | 'open' | 'closed'>('idle');
  const [priceTick, setPriceTick] = useState<number | null>(null);
  const priceTickRef = useRef<number | null>(null);
  priceTickRef.current = priceTick;
  /** PnL в ₽ по bid/ask стакана */
  const [livePnl, setLivePnl] = useState<number | null>(null);
  /** PnL в пунктах (шаги priceStep) */
  const [livePnlPoints, setLivePnlPoints] = useState<number | null>(null);
  /** Деньги / пункты — клик по ячейке PnL */
  const [pnlUnit, setPnlUnit] = useState<MoexScalpingPnlDisplayUnit>(() =>
    loadMoexScalpingPnlDisplayUnit(),
  );
  const [fsrGateTick, setFsrGateTick] = useState(0);
  /** Позиция с account WS FSR (если включено в настройках). */
  const [fsrBookPosition, setFsrBookPosition] = useState<MoexScalpingBookPosition | null>(null);
  /** minstep/pricestep для PnL FSR-позиции из стакана. */
  const [fsrPnlScale, setFsrPnlScale] = useState<MoexScalpingPnlScale | null>(null);
  /** Подтверждённые лимитки FSR по тикеру. */
  const [confirmedWorkingOrders, setConfirmedWorkingOrders] = useState<
    ScalpingOrderbookWorkingOrderMarker[]
  >([]);
  /** Оптимистичные драфты до ответа place. */
  const [draftWorkingOrders, setDraftWorkingOrders] = useState<ScalpingOrderbookWorkingOrderMarker[]>(
    [],
  );
  const quickVolumeRef = useRef(1);
  /** Наведение + V — подсказка «Стоп-заявка» над полосой позиции. */
  const [stopOrderHint, setStopOrderHint] = useState(false);
  /** Наведение + Alt — подсказка «Закрытие позиции». */
  const [closePositionHint, setClosePositionHint] = useState(false);
  /** L/K режим: плашка «Уровень» / «Сигнальный уровень». */
  const [priceLevelMode, setPriceLevelMode] = useState<'level' | 'signal' | null>(null);
  /** Дедуп звука сигнального уровня по цене (лента). */
  const signalSoundFiredRef = useRef<Set<string>>(new Set());
  /** Глобально (оверлей Perf): пачка сделок → один applySnapshot за кадр. */
  const batchTapeTradesRef = useRef(isScalpingOrderbookBatchTapeEnabled());
  /** Глобально: схлопывание кадров книги. */
  const coalesceBookRef = useRef(isScalpingOrderbookCoalesceBookEnabled());
  /** Глобально: TV под всеми стаканами (оверлей Perf). */
  const [boardChartsOpen, setBoardChartsOpen] = useState(() =>
    isScalpingOrderbookBoardChartsEnabled(),
  );
  /** Глобально: WebGL для всех стаканов (оверлей Perf). */
  const [boardWebGl, setBoardWebGl] = useState(() => isScalpingOrderbookBoardWebGlEnabled());
  /** Последний снимок книги, пока ждём окно схлопывания. */
  const pendingBookRef = useRef<ScalpingOrderbookBook | null>(null);
  /** timer id окна схлопывания книги. */
  const bookCoalesceTimerRef = useRef(0);
  /** Сигнатура tape-ice для звуков (setState только при смене). */
  const tapeIcePublishSigRef = useRef('');
  /** Сигнатура SI/EU density для звуков (setState только при смене). */
  const siDensityPublishSigRef = useRef('');
  /** Актуальные проп-цены айсбергов/плотностей для merge в applySnapshot. */
  const icebergPricesPropRef = useRef(icebergPrices);
  icebergPricesPropRef.current = icebergPrices;
  const icebergLevelsPropRef = useRef(icebergLevels);
  icebergLevelsPropRef.current = icebergLevels;
  const densityPricesPropRef = useRef(densityPrices);
  densityPricesPropRef.current = densityPrices;

  useEffect(() => subscribeScalpingOrderbookBatchTape((enabled) => {
    batchTapeTradesRef.current = enabled;
  }), []);

  useEffect(() => subscribeScalpingOrderbookBoardCharts(setBoardChartsOpen), []);
  useEffect(() => subscribeScalpingOrderbookBoardWebGl(setBoardWebGl), []);

  const userId = useAppSelector((state) => state.auth.userId);
  const isAdminFromApi = useAppSelector((state) => state.auth.isAdmin);
  const isAdmin = resolveIsAdmin(isAdminFromApi, userId);

  const ticker = symbol.trim();
  void fsrGateTick;
  const visualLevels = useScalpingVisualLevels(ticker || undefined);
  const tickerAlerts = useAlertsForTicker(ticker || undefined);
  const signalLevels = useMemo(
    () =>
      tickerAlerts
        .filter(
          (alert) =>
            alert.enabled !== false &&
            !(alert.diaryTakeProfitRowKey || alert.diaryStopLossRowKey),
        )
        .map((alert) => ({
          price: alert.price,
          createdAtMs: alert.createdAtMs,
        })),
    [tickerAlerts],
  );
  const signalLevelPrices = useMemo(
    () => signalLevels.map((level) => level.price),
    [signalLevels],
  );
  const fsrTradeKeyReady = Boolean(readFsrTradeKey());
  const showFsrDataSourceToggle = isAdmin && fsrTradeKeyReady;
  const showFsrPositionToggle = isAdmin;
  const useFsrData =
    !syntheticData && showFsrDataSourceToggle && settings.dataSource === 'fsr';
  const cassandraTradeLive = Boolean(enableCassandraTrade) && hasCassandraSession();
  const fsrTradeLive =
    Boolean(enableFsrTrade) && isAdmin && fsrTradeKeyReady && !cassandraTradeLive;
  const useFsrPosition =
    !cassandraTradeLive &&
    isAdmin &&
    fsrTradeKeyReady &&
    (settings.showFsrPosition === true || fsrTradeLive);
  const pricePickMode = typeof onPricePick === 'function';
  const enableTradeClicks = (fsrTradeLive || cassandraTradeLive) && !pricePickMode;
  const cassandraPositions = useCassandraPositions(true);
  const cassandraOrders = useCassandraOrders(true);
  const cassandraGroupOrders = useCassandraGroupOrders(true);
  const cassandraBookPosition = useMemo(
    () =>
      cassandraTradeLive && ticker
        ? findCassandraBookPositionForSymbol(cassandraPositions, ticker)
        : null,
    [cassandraTradeLive, cassandraPositions, ticker],
  );
  const tapeIceMode = usesMoexTapeIceDetection(ticker);
  const siDensityMode = usesMoexLocalDensityTracking(ticker);
  const euShortDensityMode = usesMoexEuShortDensityTracking(ticker);
  const activePosition = useMemo((): MoexScalpingBookPosition | null => {
    if (cassandraTradeLive) {
      return cassandraBookPosition;
    }
    if (!useFsrPosition) return position;
    if (!fsrBookPosition) return null;
    return { ...fsrBookPosition, moexScale: fsrPnlScale ?? fsrBookPosition.moexScale };
  }, [
    cassandraTradeLive,
    cassandraBookPosition,
    useFsrPosition,
    fsrBookPosition,
    fsrPnlScale,
    position,
  ]);

  /** Проп с панели + локальный tape (Board без useMoexScalpingTicker). */
  const effectiveIcebergLevels = useMemo(() => {
    const fromProp = icebergLevels.filter(
      (level) => Number.isFinite(level.price) && (level.side === 'bid' || level.side === 'ask'),
    );
    if (!tapeIceMode) return fromProp;
    if (!tapeIcebergLevels.length) return fromProp;
    if (!fromProp.length) return tapeIcebergLevels;
    const merged = new Map<string, { price: number; side: 'bid' | 'ask' }>();
    for (const level of [...fromProp, ...tapeIcebergLevels]) {
      if (!Number.isFinite(level.price)) continue;
      const priceKey = moexTapeIcePriceKey(level.price);
      if (!priceKey) continue;
      merged.set(`${level.side}|${priceKey}`, level);
    }
    return [...merged.values()];
  }, [tapeIceMode, icebergLevels, tapeIcebergLevels]);

  const effectiveIcebergPrices = useMemo(() => {
    const merged = new Set<number>();
    for (const level of effectiveIcebergLevels) {
      if (Number.isFinite(level.price)) merged.add(level.price);
    }
    for (const price of icebergPrices) {
      if (Number.isFinite(price)) merged.add(price);
    }
    return [...merged];
  }, [effectiveIcebergLevels, icebergPrices]);

  /** Проп с панели + локальные SI-плотности (Board без useMoexScalpingTicker). */
  const effectiveDensityPrices = useMemo(() => {
    const merged = new Set<number>();
    for (const price of densityPrices) {
      if (Number.isFinite(price)) merged.add(normalizeMoexDensityPriceKey(price));
    }
    if (siDensityMode) {
      for (const level of siDensityLevels) {
        if (Number.isFinite(level.price)) merged.add(normalizeMoexDensityPriceKey(level.price));
      }
    }
    return [...merged];
  }, [densityPrices, siDensityMode, siDensityLevels]);

  /** Ключи side|price, по которым уже был сигнал айсберга (без повтора, пока уровень активен). */
  const icebergSoundKeysRef = useRef<Set<string>>(new Set());
  /** Первый снимок после смены тикера — запомнить без звука (REST seed / проп). */
  const icebergSoundPrimedRef = useRef(false);
  /**
   * Исход SI-плотности по ключу side|price:
   * active → появление; removed → «убрали»; eaten → «проели».
   */
  const densitySoundOutcomeRef = useRef<Map<string, 'active' | 'removed' | 'eaten'>>(new Map());
  const densitySoundPrimedRef = useRef(false);

  useEffect(() => {
    icebergSoundKeysRef.current = new Set();
    icebergSoundPrimedRef.current = false;
    densitySoundOutcomeRef.current = new Map();
    densitySoundPrimedRef.current = false;
    tapeIcePublishSigRef.current = '';
    siDensityPublishSigRef.current = '';
  }, [ticker]);

  useEffect(() => {
    const levelSignalKey = (level: { price: number; side: 'bid' | 'ask' }): string => {
      const priceKey = moexTapeIcePriceKey(level.price);
      return priceKey ? `${level.side}|${priceKey}` : '';
    };
    if (!icebergSoundPrimedRef.current) {
      // Seed / уже активные уровни при открытии — без сигнала и тоста.
      icebergSoundKeysRef.current = new Set(
        effectiveIcebergLevels.map(levelSignalKey).filter(Boolean),
      );
      icebergSoundPrimedRef.current = true;
      return;
    }
    const prevKeys = icebergSoundKeysRef.current;
    const nextKeys = new Set(effectiveIcebergLevels.map(levelSignalKey).filter(Boolean));
    const appeared = effectiveIcebergLevels.filter((level) => {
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
    const symbol = ticker.trim();
    if (soundsOn) {
      playIcebergSignal(symbol, appeared);
    }
    if (!symbol) return;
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
  }, [effectiveIcebergLevels, t, ticker, settings.signalSoundsEnabled]);

  /**
   * SI: появление / «убрали» (нет в стакане) / «проели» (пробой цены).
   * Уход из стакана ≠ проели.
   */
  useEffect(() => {
    if (!siDensityMode) {
      densitySoundOutcomeRef.current = new Map();
      densitySoundPrimedRef.current = false;
      return;
    }
    const levelSignalKey = (level: { price: number; side: 'bid' | 'ask' }): string => {
      const priceKey = normalizeMoexDensityPriceKey(level.price);
      if (!Number.isFinite(priceKey)) return '';
      return `${level.side}|${priceKey}`;
    };
    const outcomeOf = (
      kind: 'active' | 'eating' | 'eaten' | 'removed',
    ): 'active' | 'removed' | 'eaten' => {
      if (kind === 'eaten') return 'eaten';
      if (kind === 'removed') return 'removed';
      return 'active';
    };
    if (!densitySoundPrimedRef.current) {
      const primed = new Map<string, 'active' | 'removed' | 'eaten'>();
      for (const level of siDensityLevels) {
        const key = levelSignalKey(level);
        if (!key) continue;
        primed.set(key, outcomeOf(level.changeKind));
      }
      densitySoundOutcomeRef.current = primed;
      densitySoundPrimedRef.current = true;
      return;
    }
    const prev = densitySoundOutcomeRef.current;
    const next = new Map<string, 'active' | 'removed' | 'eaten'>();
    const appeared: { price: number; side: 'bid' | 'ask' }[] = [];
    let removedCount = 0;
    let eatenCount = 0;
    for (const level of siDensityLevels) {
      const key = levelSignalKey(level);
      if (!key) continue;
      const outcome = outcomeOf(level.changeKind);
      next.set(key, outcome);
      const was = prev.get(key);
      if (was == null && outcome === 'active') {
        appeared.push({ price: level.price, side: level.side });
      } else if (was !== 'removed' && outcome === 'removed') {
        removedCount += 1;
      } else if (was !== 'eaten' && outcome === 'eaten') {
        eatenCount += 1;
      }
    }
    densitySoundOutcomeRef.current = next;
    if (settings.signalSoundsEnabled === false) return;
    if (removedCount > 0) {
      playDensityRemovedSignal();
    }
    if (eatenCount > 0) {
      playDensityFinishedSignal();
    }
    if (!appeared.length) return;
    playDensitySignal(ticker.trim(), appeared);
  }, [siDensityMode, siDensityLevels, ticker, settings.signalSoundsEnabled]);

  const workingOrderPriceEps = useMemo(() => {
    const tick = priceTick;
    return tick != null && Number.isFinite(tick) && tick > 0 ? tick / 2 : 1e-9;
  }, [priceTick]);

  const workingOrders = useMemo((): ScalpingOrderbookWorkingOrderMarker[] | undefined => {
    if (!enableTradeClicks) return undefined;
    return mergeWorkingOrdersWithDrafts(
      confirmedWorkingOrders,
      draftWorkingOrders,
      workingOrderPriceEps,
    );
  }, [enableTradeClicks, confirmedWorkingOrders, draftWorkingOrders, workingOrderPriceEps]);

  const tradingClosed = marketGate === 'closed';
  const emptyMessage = !ticker
    ? 'Выберите тикер'
    : tradingClosed
      ? t('scalpingMoex.tradingClosed')
      : useFsrData
        ? undefined
        : !dataService
          ? 'Нет подключения к рынку'
          : undefined;
  const emptyIcon = tradingClosed ? (
    <Lock className="size-5 text-muted-foreground" aria-hidden />
  ) : undefined;

  const loadingMessage =
    bookLoading && !emptyMessage
      ? useFsrData
        ? t('scalpingMoex.loadingOrderbookFsr')
        : t('scalpingMoex.loadingOrderbook')
      : null;

  const onSettingsChange = useCallback((next: ScalpingOrderbookTickerSettings) => {
    setSettings(next);
  }, []);

  const onBookCompressionChange = useCallback(
    (next: number) => {
      if (!ticker) return;
      setSettings(upsertScalpingOrderbookTickerSettings(ticker, { bookCompression: next }));
    },
    [ticker],
  );

  const onEmbeddedChartOpenChange = useCallback(
    (open: boolean) => {
      if (!ticker) return;
      setSettings(upsertScalpingOrderbookTickerSettings(ticker, { embeddedChartOpen: open }));
    },
    [ticker],
  );

  const onBookCumulativeVolumesChange = useCallback(
    (enabled: boolean) => {
      if (!ticker) return;
      setSettings(upsertScalpingOrderbookTickerSettings(ticker, { bookCumulativeVolumes: enabled }));
    },
    [ticker],
  );

  const onClusterBucketMsChange = useCallback(
    (bucketMs: number) => {
      if (!ticker) return;
      setSettings(upsertScalpingOrderbookTickerSettings(ticker, { clusterBucketMs: bucketMs }));
    },
    [ticker],
  );

  const onDataSourceChange = useCallback(
    (source: ScalpingOrderbookDataSource) => {
      if (!ticker) return;
      setSettings(upsertScalpingOrderbookTickerSettings(ticker, { dataSource: source }));
    },
    [ticker],
  );

  const livePnlRafRef = useRef(0);

  /**
   * Пересчитывает PnL из стакана: long по best bid, short по best ask.
   * setState только через rAF — иначе каждый кадр стакана ререндерит виджет и душит ленту.
   */
  const refreshLivePnl = useCallback(() => {
    if (livePnlRafRef.current) return;
    livePnlRafRef.current = window.requestAnimationFrame(() => {
      livePnlRafRef.current = 0;
      const pos = positionRef.current;
      const book = bookRef.current;
      if (!pos) {
        setLivePnl((prev) => (prev == null ? prev : null));
        setLivePnlPoints((prev) => (prev == null ? prev : null));
        return;
      }
      const bestBid = book?.bids[0]?.price;
      const bestAsk = book?.asks[0]?.price;
      const mark = resolveMoexScalpingMarkPrice(pos.side, bestBid, bestAsk);
      const nextPnl = computeMoexScalpingPositionPnl(
        pos.side,
        pos.qty,
        pos.avgPrice,
        mark,
        pos.moexScale,
      );
      const step = pos.moexScale?.priceStep ?? priceTickRef.current;
      const nextPoints = computeMoexScalpingPositionPnlPoints(
        pos.side,
        pos.avgPrice,
        mark,
        step,
      );
      setLivePnl((prev) => (prev === nextPnl ? prev : nextPnl));
      setLivePnlPoints((prev) => (prev === nextPoints ? prev : nextPoints));
    });
  }, []);

  /** Клик по PnL: деньги ↔ пункты. */
  const onTogglePnlUnit = useCallback(() => {
    setPnlUnit((prev) => {
      const next: MoexScalpingPnlDisplayUnit = prev === 'points' ? 'money' : 'points';
      saveMoexScalpingPnlDisplayUnit(next);
      return next;
    });
  }, []);

  const resolvePositionPnlBand = useCallback(
    (book: ScalpingOrderbookBook | null): ScalpingOrderbookCanvasPositionPnlBand | null => {
      const pos = positionRef.current;
      if (!pos) return null;
      const bestBid = book?.bids[0]?.price;
      const bestAsk = book?.asks[0]?.price;
      const mark = resolveMoexScalpingMarkPrice(pos.side, bestBid, bestAsk);
      return buildMoexScalpingPositionPnlBand(pos.side, pos.avgPrice, mark);
    },
    [],
  );

  const flushPendingBookToCanvas = useCallback(() => {
    bookCoalesceTimerRef.current = 0;
    const mapped = pendingBookRef.current;
    if (!mapped) return;
    pendingBookRef.current = null;
    if (ticker) {
      recordScalpingOrderbookBook(ticker);
    }
    bookRef.current = mapped;
    setBookLoading((prev) => (prev ? false : prev));
    setBookReady(true);
    refreshLivePnl();
    // Только book — clusters не трогаем (иначе лишний scheduleDraw поверх ленты).
    canvasApiRef.current?.applySnapshot({
      book: bookRef.current,
    });
  }, [refreshLivePnl, ticker]);

  /**
   * Кладёт уже mapped книгу в coalesce/canvas.
   * @returns mapped или null, если пусто.
   */
  const applyMappedBookSnapshot = useCallback(
    (mapped: ScalpingOrderbookBook): ScalpingOrderbookBook | null => {
      if (mapped.bids.length === 0 && mapped.asks.length === 0) {
        return null;
      }
      pendingBookRef.current = mapped;
      if (!coalesceBookRef.current) {
        if (bookCoalesceTimerRef.current) {
          window.clearTimeout(bookCoalesceTimerRef.current);
          bookCoalesceTimerRef.current = 0;
        }
        flushPendingBookToCanvas();
        return mapped;
      }
      if (!bookCoalesceTimerRef.current) {
        bookCoalesceTimerRef.current = window.setTimeout(
          flushPendingBookToCanvas,
          SCALPING_ORDERBOOK_BOOK_COALESCE_MS,
        );
      }
      return mapped;
    },
    [flushPendingBookToCanvas],
  );

  const applyBookSnapshot = useCallback(
    (book: Orderbook): ScalpingOrderbookBook | null => {
      return applyMappedBookSnapshot(mapAlorOrderbookToScalping(book));
    },
    [applyMappedBookSnapshot],
  );

  useEffect(() => {
    return subscribeScalpingOrderbookCoalesceBook((enabled) => {
      coalesceBookRef.current = enabled;
      if (!enabled && bookCoalesceTimerRef.current) {
        window.clearTimeout(bookCoalesceTimerRef.current);
        bookCoalesceTimerRef.current = 0;
        flushPendingBookToCanvas();
      }
    });
  }, [flushPendingBookToCanvas]);

  useEffect(() => {
    if (bookCoalesceTimerRef.current) {
      window.clearTimeout(bookCoalesceTimerRef.current);
      bookCoalesceTimerRef.current = 0;
    }
    pendingBookRef.current = null;
  }, [ticker]);

  useEffect(() => {
    return () => {
      if (bookCoalesceTimerRef.current) {
        window.clearTimeout(bookCoalesceTimerRef.current);
        bookCoalesceTimerRef.current = 0;
      }
      pendingBookRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onChange = () => setFsrGateTick((v) => v + 1);
    window.addEventListener(FSR_TRADE_SETTINGS_EVENT, onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener(FSR_TRADE_SETTINGS_EVENT, onChange);
      window.removeEventListener('storage', onChange);
    };
  }, []);

  useEffect(() => {
    if (!ticker) {
      setSettings(defaultScalpingOrderbookTickerSettings());
      return;
    }
    setSettings(
      getScalpingOrderbookTickerSettings(loadScalpingOrderbookSettingsMap(), ticker),
    );
  }, [ticker]);

  useEffect(() => {
    let cancelled = false;
    setPriceTick(null);
    setBookReady(false);
    if (!ticker) {
      setMarketGate('idle');
      return;
    }
    if (syntheticData) {
      setPriceTick(resolveSyntheticInstrumentMeta(ticker).tick);
      setMarketGate('open');
      return;
    }
    /**
     * Сразу open: WS стакана не ждёт REST Securities.
     * На reload meta легко встаёт в очередь за seed/историей (Tauri hub concurrent=1) —
     * иначе «Загрузка стакана» висит, пока смена тикера уже работает.
     */
    setMarketGate('open');
    void fetchMoexSecurityOrderbookMeta(ticker)
      .then((meta) => {
        if (cancelled) return;
        if (meta?.tradingClosed) {
          setPriceTick(null);
          setMarketGate('closed');
          return;
        }
        setPriceTick(meta?.minstep ?? null);
        setMarketGate('open');
      })
      .catch(() => {
        if (cancelled) return;
        setPriceTick(null);
        setMarketGate('open');
      });
    /** Cassandra Security: decimals/priceStep для торговли (важнее Alor minstep). */
    if (cassandraTradeLive) {
      void fetchCassandraSecurityByTicker(ticker)
        .then((sec) => {
          if (cancelled || !sec) return;
          if (sec.priceStep > 0) {
            setPriceTick(sec.priceStep);
          }
        })
        .catch(() => {
          /* оставляем Alor tick */
        });
    }
    return () => {
      cancelled = true;
    };
  }, [ticker, syntheticData, cassandraTradeLive]);

  useEffect(() => {
    refreshLivePnl();
  }, [priceTick, refreshLivePnl]);

  useEffect(() => {
    bookRef.current = null;
    clustersRef.current = [];
    tradesRef.current = [];
    canvasApiRef.current?.applySnapshot({ book: null, clusters: [], trades: [] });
    setLivePnl(null);
    setTapeIcebergLevels([]);
    setBookReady(false);
    tapeIceTrackerRef.current = null;
    // SI density tracker живёт в отдельном эффекте (сессия до нового дня) — здесь не сбрасываем.

    if (!ticker || marketGate === 'idle' || marketGate === 'closed') {
      setBookLoading(false);
      return;
    }

    const tapeMode = usesMoexTapeIceDetection(ticker);
    const densityMode = usesMoexLocalDensityTracking(ticker);
    tapeIceTrackerRef.current = tapeMode
      ? new MoexTapeIceTracker(moexTapeIceMinVolume(ticker))
      : null;

    const canSubscribe = syntheticData || useFsrData || Boolean(dataService);
    setBookLoading(canSubscribe);

    let bookSub: Subscription | undefined;
    let tradesSub: Subscription | undefined;
    /** Дедуп REST ↔ live по id (строка — Alor bigint > 2^53). */
    const seenTradeIds = new Set<string>();
    /** Tape: буфер live до REST seed (хронология). */
    let tapeSeedReady = !tapeMode;
    /** Id, уже скормленные в tape из REST (не путать с seenTradeIds кластеров). */
    const tapeFedIds = new Set<string>();
    const tapeLiveBuffer: Array<{
      price: number;
      qty: number;
      side: 'buy' | 'sell';
      timeMs: number;
      id?: string;
    }> = [];
    /** RAF id для отложенной отрисовки ленты (режим batchTapeTrades). */
    let tapePaintRaf = 0;
    /** Сделки, ждущие merge+paint в режиме пачки. */
    const pendingTapeTrades: Array<{
      timeMs: number;
      price: number;
      qty: number;
      quoteQty: number;
      side: 'buy' | 'sell';
    }> = [];

    const flushTapePaint = () => {
      tapePaintRaf = 0;
      if (pendingTapeTrades.length > 0) {
        const batch = pendingTapeTrades.splice(0, pendingTapeTrades.length);
        clustersRef.current = mergeScalpingOrderbookTradeClusters(
          clustersRef.current,
          batch,
          settings.ticksAggregateMs,
        );
        tradesRef.current = appendScalpingOrderbookClusterTrades(tradesRef.current, batch, {
          keepMs: resolveScalpingOrderbookClusterTradeKeepMs(clusterBucketMsRef.current),
        });
      }
      canvasApiRef.current?.applySnapshot({
        clusters: clustersRef.current,
        trades: tradesRef.current,
      });
    };

    const scheduleTapePaint = () => {
      if (batchTapeTradesRef.current) {
        if (tapePaintRaf) return;
        tapePaintRaf = window.requestAnimationFrame(flushTapePaint);
        return;
      }
      if (tapePaintRaf) {
        window.cancelAnimationFrame(tapePaintRaf);
        tapePaintRaf = 0;
      }
      flushTapePaint();
    };

    const publishTapeIcePrices = () => {
      const levels = tapeIceTrackerRef.current?.getActiveLevels() ?? [];
      const mappedLevels = levels.map((level) => ({ price: level.price, side: level.side }));
      const prices = new Set<number>();
      for (const level of mappedLevels) {
        if (Number.isFinite(level.price)) prices.add(level.price);
      }
      for (const level of icebergLevelsPropRef.current) {
        if (Number.isFinite(level.price)) prices.add(level.price);
      }
      for (const price of icebergPricesPropRef.current) {
        if (Number.isFinite(price)) prices.add(price);
      }
      canvasApiRef.current?.applySnapshot({ icebergPrices: [...prices] });
      const sig = mappedLevels
        .map((level) => {
          const priceKey = moexTapeIcePriceKey(level.price);
          return priceKey ? `${level.side}|${priceKey}` : '';
        })
        .filter(Boolean)
        .sort()
        .join(',');
      if (sig === tapeIcePublishSigRef.current) return;
      tapeIcePublishSigRef.current = sig;
      setTapeIcebergLevels(mappedLevels);
    };

    const publishSiDensityPrices = () => {
      const levels = siDensityTrackerRef.current?.getCandidates(Date.now()) ?? [];
      const mappedLevels = levels.map((level) => ({
        price: level.price,
        side: level.side,
        volume: level.volume,
        changeKind: level.changeKind,
      }));
      const prices = new Set<number>();
      for (const price of densityPricesPropRef.current) {
        if (Number.isFinite(price)) prices.add(normalizeMoexDensityPriceKey(price));
      }
      for (const level of mappedLevels) {
        if (Number.isFinite(level.price)) {
          prices.add(normalizeMoexDensityPriceKey(level.price));
        }
      }
      canvasApiRef.current?.applySnapshot({ densityPrices: [...prices] });
      const sig = mappedLevels
        .map((level) => {
          const priceKey = normalizeMoexDensityPriceKey(level.price);
          if (!Number.isFinite(priceKey)) return '';
          return `${level.side}|${priceKey}|${level.changeKind}`;
        })
        .filter(Boolean)
        .sort()
        .join(',');
      if (sig === siDensityPublishSigRef.current) return;
      siDensityPublishSigRef.current = sig;
      setSiDensityLevels(mappedLevels);
    };

    const feedSiDensityBook = (mapped: ScalpingOrderbookBook) => {
      const tracker = siDensityTrackerRef.current;
      if (!tracker) return;
      const levels = [
        ...mapped.bids.map((row) => ({
          price: row.price,
          volume: row.qty,
          side: 'bid' as const,
        })),
        ...mapped.asks.map((row) => ({
          price: row.price,
          volume: row.qty,
          side: 'ask' as const,
        })),
      ];
      tracker.onOrderbook(levels, Date.now());
      publishSiDensityPrices();
    };

    const feedSiDensityTrade = (trade: {
      price: number;
      qty: number;
      side: 'buy' | 'sell';
      timeMs: number;
    }) => {
      const tracker = siDensityTrackerRef.current;
      if (!tracker) return;
      tracker.onTrades([
        {
          time: trade.timeMs,
          price: trade.price,
          volume: trade.qty,
          side: trade.side,
        },
      ]);
      publishSiDensityPrices();
    };

    const feedTapeIce = (
      trade: { price: number; qty: number; side: 'buy' | 'sell'; timeMs: number; id?: string },
      publish: boolean,
    ): boolean => {
      const tracker = tapeIceTrackerRef.current;
      if (!tracker) return false;
      if (trade.id) {
        if (tapeFedIds.has(trade.id)) return false;
        tapeFedIds.add(trade.id);
      }
      const changed = tracker.onTrade({
        time: trade.timeMs,
        price: trade.price,
        volume: trade.qty,
        side: trade.side,
      });
      if (changed && publish) {
        publishTapeIcePrices();
      }
      return changed;
    };

    const pushTrade = (
      trade: {
        timeMs: number;
        price: number;
        qty: number;
        quoteQty: number;
        side: 'buy' | 'sell';
      },
      tradeId?: string,
      /** Биржевое время для tape (не wall-clock шариков). */
      tapeTimeMs?: number,
    ) => {
      if (tradeId) {
        if (seenTradeIds.has(tradeId)) {
          return;
        }
        seenTradeIds.add(tradeId);
      }
      if (ticker) {
        recordScalpingOrderbookTrade(ticker);
      }
      if (batchTapeTradesRef.current) {
        pendingTapeTrades.push(trade);
        scheduleTapePaint();
      } else {
        clustersRef.current = mergeScalpingOrderbookTradeClusters(
          clustersRef.current,
          [trade],
          settings.ticksAggregateMs,
        );
        tradesRef.current = appendScalpingOrderbookClusterTrades(tradesRef.current, [trade], {
          keepMs: resolveScalpingOrderbookClusterTradeKeepMs(clusterBucketMsRef.current),
        });
        scheduleTapePaint();
      }
      maybePlaySignalLevelSoundRef.current(trade.price);

      if (densityMode) {
        const densityTime =
          tapeTimeMs != null && Number.isFinite(tapeTimeMs) && tapeTimeMs > 0
            ? tapeTimeMs
            : trade.timeMs;
        feedSiDensityTrade({
          price: trade.price,
          qty: trade.qty,
          side: trade.side,
          timeMs: densityTime,
        });
      }

      if (!tapeMode) return;
      const iceTime =
        tapeTimeMs != null && Number.isFinite(tapeTimeMs) && tapeTimeMs > 0
          ? tapeTimeMs
          : trade.timeMs;
      if (!tapeSeedReady) {
        tapeLiveBuffer.push({
          price: trade.price,
          qty: trade.qty,
          side: trade.side,
          timeMs: iceTime,
          id: tradeId,
        });
        return;
      }
      feedTapeIce(
        { price: trade.price, qty: trade.qty, side: trade.side, timeMs: iceTime, id: tradeId },
        true,
      );
    };

    const flushTapeSeed = (
      seed: Array<{
        price: number;
        qty: number;
        side: 'buy' | 'sell';
        timeMs: number;
        id?: string;
      }>,
    ) => {
      let anyChanged = false;
      for (const trade of seed) {
        if (feedTapeIce(trade, false)) anyChanged = true;
      }
      tapeSeedReady = true;
      const pending = tapeLiveBuffer.splice(0, tapeLiveBuffer.length);
      for (const trade of pending) {
        // Дубль REST → skip по tapeFedIds внутри feedTapeIce.
        if (feedTapeIce(trade, false)) anyChanged = true;
      }
      if (anyChanged) {
        publishTapeIcePrices();
      }
    };

    const abort = new AbortController();
    /** Снимаем eaten-плотности с UI после keep-окна. */
    const densityRefreshTimer =
      densityMode
        ? window.setInterval(() => {
            publishSiDensityPrices();
          }, 1_000)
        : 0;

    if (syntheticData) {
      tapeSeedReady = true;
      const depth = settings.moexOrderbookDepth ?? MOEX_ORDERBOOK_DEFAULT_DEPTH;
      bookSub = observeSyntheticOrderbook(ticker, depth).subscribe({
        next: (book) => {
          const mapped = applyBookSnapshot(book);
          if (mapped) feedSiDensityBook(mapped);
        },
      });
      tradesSub = observeSyntheticTrades(ticker).subscribe({
        next: (trade) => {
          const { id, ...rest } = trade;
          pushTrade(rest, id, trade.timeMs);
        },
      });
    } else if (useFsrData) {
      bookSub = observeFsrOrderbook(ticker).subscribe({
        next: (book) => {
          const mapped = applyBookSnapshot(book);
          if (mapped) feedSiDensityBook(mapped);
        },
      });
      tradesSub = observeFsrTrades(ticker, () => bookRef.current).subscribe({
        next: (trade) => {
          // FSR: seed нет — корим tape сразу.
          tapeSeedReady = true;
          pushTrade(trade);
        },
      });
      if (tapeMode) {
        tapeSeedReady = true;
      }
    } else if (dataService) {
      const depth = settings.moexOrderbookDepth ?? MOEX_ORDERBOOK_DEFAULT_DEPTH;
      bookSub = dataService.alorSubscribeOrderbook(ticker, depth).subscribe({
        next: (book) => {
          const mapped = applyBookSnapshot(book);
          if (mapped) feedSiDensityBook(mapped);
        },
        error: (err) => {
          console.warn('[MoexScalpingOrderbook] orderbook WS:', err);
          setBookLoading(false);
        },
      });
      // Live WS сразу — не ждём REST (лента/шарики); tape буферится до seed.
      tradesSub = dataService.alorSubscribeAlltrades(ticker).subscribe({
        next: (trade) => {
          const id =
            trade.id != null && String(trade.id) !== '' ? String(trade.id) : undefined;
          // Wall-clock для live: биржевой timestamp отстаёт → шарик «плывёт» слева от края.
          const mapped = mapAlorTradeToScalping(trade);
          const exchangeTimeMs = trade.timestamp;
          if (trade.existing !== true) {
            mapped.timeMs = Date.now();
          }
          pushTrade(mapped, id, exchangeTimeMs);
        },
        error: (err) => {
          console.warn('[MoexScalpingOrderbook] alltrades WS:', err);
        },
      });
      // REST seed: все сделки за 15 мин (пагинация) → лента + footprint + tape-ice.
      void dataService
        .fetchAlorAlltrades(ticker, {
          lookbackMs: ALOR_ALLTRADES_SEED_LOOKBACK_MS,
          descending: true,
          signal: abort.signal,
        })
        .then((rest) => {
          if (abort.signal.aborted) return;
          const mapped: ReturnType<typeof mapAlorTradeToScalping>[] = [];
          const tapeSeed: Array<{
            price: number;
            qty: number;
            side: 'buy' | 'sell';
            timeMs: number;
            id?: string;
          }> = [];
          for (const trade of rest) {
            const id =
              trade.id != null && String(trade.id) !== '' ? String(trade.id) : undefined;
            const row = mapAlorTradeToScalping(trade);
            // Tape seed — все REST в хроно; дедуп с live только в feedTapeIce/tapeFedIds.
            if (tapeMode) {
              tapeSeed.push({
                price: row.price,
                qty: row.qty,
                side: row.side,
                timeMs: trade.timestamp > 0 ? trade.timestamp : row.timeMs,
                id,
              });
            }
            if (id) {
              if (seenTradeIds.has(id)) continue;
              seenTradeIds.add(id);
            }
            mapped.push(row);
          }
          if (mapped.length > 0) {
            mapped.reverse();
            clustersRef.current = mergeScalpingOrderbookTradeClusters(
              clustersRef.current,
              mapped,
              settings.ticksAggregateMs,
            );
            tradesRef.current = appendScalpingOrderbookClusterTrades(tradesRef.current, mapped, {
              keepMs: resolveScalpingOrderbookClusterTradeKeepMs(clusterBucketMsRef.current),
            });
            canvasApiRef.current?.applySnapshot({
              clusters: clustersRef.current,
              trades: tradesRef.current,
            });
          }
          if (tapeMode) {
            tapeSeed.reverse();
            flushTapeSeed(tapeSeed);
          }
        })
        .catch(() => {
          if (abort.signal.aborted) return;
          // REST необязателен: live WS уже подписан.
          if (tapeMode) {
            flushTapeSeed([]);
          }
        });
    }

    return () => {
      abort.abort();
      if (densityRefreshTimer) window.clearInterval(densityRefreshTimer);
      if (tapePaintRaf) {
        window.cancelAnimationFrame(tapePaintRaf);
        tapePaintRaf = 0;
        canvasApiRef.current?.applySnapshot({
          clusters: clustersRef.current,
          trades: tradesRef.current,
        });
      }
      bookSub?.unsubscribe();
      tradesSub?.unsubscribe();
      tapeIceTrackerRef.current?.reset();
      tapeIceTrackerRef.current = null;
    };
  }, [
    dataService,
    ticker,
    marketGate,
    applyBookSnapshot,
    useFsrData,
    syntheticData,
    settings.moexOrderbookDepth,
    settings.ticksAggregateMs,
  ]);

  /**
   * SI/EU density: не пересоздаём при resubscribe стакана.
   * SI — без sessionKeep (фиолет держится {@link MOEX_DENSITY_FINISHED_KEEP_MS}).
   * EU short — sessionKeep до смены тикера / нового дня МСК.
   */
  useEffect(() => {
    if (!siDensityMode || !ticker) {
      siDensityTrackerRef.current?.reset();
      siDensityTrackerRef.current = null;
      siDensityDayKeyRef.current = '';
      siDensityPublishSigRef.current = '';
      setSiDensityLevels([]);
      canvasApiRef.current?.applySnapshot({
        densityPrices: [...densityPricesPropRef.current].filter((price) => Number.isFinite(price)),
      });
      return;
    }
    const moscowDayKey = (): string => {
      // Europe/Moscow без зависимости от dayjs-tz: UTC+3 без DST.
      const shifted = new Date(Date.now() + 3 * 60 * 60 * 1000);
      return shifted.toISOString().slice(0, 10);
    };
    const densityOptions = () =>
      euShortDensityMode
        ? {
            minVolume: MOEX_EU_SHORT_DENSITY_MIN_VOLUME,
            sessionKeep: true,
            sides: ['ask'] as const,
          }
        : {
            minVolume: MOEX_SI_LONG_DENSITY_MIN_VOLUME,
            sessionKeep: false,
          };
    if (!siDensityTrackerRef.current) {
      siDensityTrackerRef.current = new MoexDensityTracker(densityOptions());
      siDensityDayKeyRef.current = moscowDayKey();
    }
    const dayTimer = window.setInterval(() => {
      const day = moscowDayKey();
      if (!siDensityDayKeyRef.current) {
        siDensityDayKeyRef.current = day;
        return;
      }
      if (day === siDensityDayKeyRef.current) return;
      siDensityDayKeyRef.current = day;
      siDensityTrackerRef.current?.reset();
      siDensityTrackerRef.current = new MoexDensityTracker(densityOptions());
      setSiDensityLevels([]);
      densitySoundOutcomeRef.current = new Map();
      densitySoundPrimedRef.current = false;
    }, 30_000);
    return () => {
      window.clearInterval(dayTimer);
      siDensityTrackerRef.current?.reset();
      siDensityTrackerRef.current = null;
      siDensityDayKeyRef.current = '';
      setSiDensityLevels([]);
    };
  }, [siDensityMode, euShortDensityMode, ticker]);

  useEffect(() => {
    if (cassandraTradeLive) {
      setFsrBookPosition(null);
      setFsrPnlScale(null);
      if (!ticker) {
        setConfirmedWorkingOrders((prev) => (prev.length ? [] : prev));
        return;
      }
      const mapped = mapCassandraLiveOrdersToWorkingMarkers(
        cassandraOrders,
        cassandraGroupOrders,
        ticker,
        { hasOrdersSnapshot: cassandraOrdersStore.hasOrdersSnapshot() },
      );
      setConfirmedWorkingOrders((prev) =>
        resolveCassandraConfirmedWorkingOrders({ prev, mapped }),
      );
      return;
    }
    if ((!useFsrPosition && !enableTradeClicks) || !ticker) {
      setFsrBookPosition(null);
      setFsrPnlScale(null);
      setConfirmedWorkingOrders([]);
      return;
    }
    const applyAccountEvent = (event: FsrAccountStreamEvent) => {
      const positions = Array.isArray(event.positions) ? event.positions : [];
      const orders = Array.isArray(event.orders) ? event.orders : [];
      if (useFsrPosition) {
        setFsrBookPosition(findFsrBookPositionForSymbol(positions, ticker));
      }
      if (enableTradeClicks) {
        setConfirmedWorkingOrders(mapFsrOrdersToWorkingMarkers(orders, ticker));
      }
    };

    /** Refcount WS / SharedWorker (снимки пишутся в RxJS-стор из SW). */
    const unsubscribeHub = subscribeFsrAccountHub(() => undefined);
    const cached = getFsrAccountState();
    if (cached) applyAccountEvent(cached);
    const subscription = observeFsrAccountSnapshot().subscribe(applyAccountEvent);
    return () => {
      subscription.unsubscribe();
      unsubscribeHub();
    };
  }, [
    cassandraTradeLive,
    cassandraOrders,
    cassandraGroupOrders,
    useFsrPosition,
    enableTradeClicks,
    ticker,
  ]);

  useEffect(() => {
    setDraftWorkingOrders([]);
  }, [ticker]);

  useEffect(() => {
    if (!draftWorkingOrders.length) return;
    setDraftWorkingOrders((prev) => {
      if (!prev.length) return prev;
      const next = prev.filter(
        (d) =>
          !confirmedWorkingOrders.some(
            (c) => c.side === d.side && Math.abs(c.price - d.price) <= workingOrderPriceEps,
          ),
      );
      return next.length === prev.length ? prev : next;
    });
  }, [confirmedWorkingOrders, draftWorkingOrders.length, workingOrderPriceEps]);

  const onQuickVolumeChange = useCallback((volume: number) => {
    quickVolumeRef.current = volume > 0 ? volume : 1;
  }, []);

  const onPlacePriceLevel = useCallback(
    (hit: { price: number; kind: 'level' | 'signal' }) => {
      if (!ticker || !(hit.price > 0)) return;
      const eps =
        priceTick != null && Number.isFinite(priceTick) && priceTick > 0 ? priceTick / 2 : 1e-9;
      if (hit.kind === 'level') {
        scalpingVisualLevelsApi.toggleLevel(ticker, hit.price, eps);
        return;
      }
      // Сигнальный: toggle существующего manual-алерта или открыть диалог.
      const existing = alertsStoreApi
        .getAlertsByTicker(ticker, true)
        .find(
          (alert) =>
            !(alert.diaryTakeProfitRowKey || alert.diaryStopLossRowKey) &&
            Math.abs(alert.price - hit.price) <= eps,
        );
      if (existing) {
        alertsStoreApi.deleteAlert(existing);
        return;
      }
      alertsStoreApi.openAlertDialog({
        ticker,
        price: Number(hit.price.toFixed(8)),
      });
    },
    [ticker, priceTick],
  );

  const maybePlaySignalLevelSound = useCallback(
    (tradePrice: number) => {
      if (settings.signalSoundsEnabled === false) return;
      if (!ticker || !(tradePrice > 0) || !signalLevelPrices.length) return;
      const eps =
        priceTick != null && Number.isFinite(priceTick) && priceTick > 0 ? priceTick / 2 : 1e-9;
      for (const level of signalLevelPrices) {
        if (!Number.isFinite(level) || Math.abs(tradePrice - level) > eps) continue;
        const key = moexTapeIcePriceKey(level) || String(level);
        if (signalSoundFiredRef.current.has(key)) continue;
        signalSoundFiredRef.current.add(key);
        playCscalpSignal('priceLevel');
        // once-алерты удалит candle-handler / диалог; для ленты дедуп на сессию тикера.
        break;
      }
    },
    [ticker, signalLevelPrices, priceTick, settings.signalSoundsEnabled],
  );

  useEffect(() => {
    signalSoundFiredRef.current = new Set();
  }, [ticker]);

  const maybePlaySignalLevelSoundRef = useRef(maybePlaySignalLevelSound);
  maybePlaySignalLevelSoundRef.current = maybePlaySignalLevelSound;

  const onBookTradeClick = useCallback(
    async (hit: {
      price: number;
      side: ScalpingOrderbookLadderSide;
      button: 'left' | 'right';
      altKey: boolean;
      vKey: boolean;
    }) => {
      if (!enableTradeClicks || !ticker) return;
      if (!(hit.price > 0)) return;

      const reduceOnly = hit.altKey;
      const placeStop = hit.vKey;
      let qty: number;
      if (reduceOnly) {
        const posQty = activePosition != null ? Math.abs(activePosition.qty) : 0;
        if (!(posQty > 0)) {
          toast.error('Нет позиции для reduce-only');
          return;
        }
        qty = Math.floor(posQty);
      } else {
        qty = Math.floor(quickVolumeRef.current);
      }
      if (!(qty > 0)) {
        toast.error('Укажите объём > 0');
        return;
      }

      const side: 'buy' | 'sell' = hit.button === 'right' ? 'sell' : 'buy';
      /** nearest tick: floor ломал float (277.46 → 277.45) */
      const price = roundMoexOrderbookPriceToTick(hit.price, priceTickRef.current);
      if (!(price > 0)) return;

      const draftId = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setDraftWorkingOrders((prev) => [
        ...prev,
        { id: draftId, price, qty, side, draft: true },
      ]);
      const removeDraft = () => {
        setDraftWorkingOrders((prev) => prev.filter((o) => o.id !== draftId));
      };

      try {
        if (cassandraTradeLive) {
          if (placeStop) {
            throw new Error('Cassandra: стоп из стакана не поддерживается (только limit)');
          }
          const tick = priceTickRef.current;
          const tickDecimals =
            tick != null && Number.isFinite(tick) && tick > 0
              ? countMoexPriceTickDecimals(tick)
              : 2;
          const decimals = resolveCassandraTradeDecimals(ticker, tickDecimals);
          await placeCassandraLimit({ ticker, side, qty, price, decimals });
          /**
           * Не пишем optimistic в confirmed: хаб уже даёт Order/GroupOrders
           * (часто с другим id `grp:…`) → дубль на рельсе. Черновик снимется
           * effect'ом, когда confirmed совпадёт по цене/стороне (как у FSR).
           */
          notifyOrderSubmitted(t, { side, qty, symbol: ticker, price });
          return;
        }

        if (placeStop) {
          const result = await placeFsrStop({
            ticker,
            side,
            qty,
            price,
          });
          if (!result.ok && !result.orderId) {
            throw new Error('FSR не принял стоп-заявку');
          }
          notifyOrderSubmitted(t, {
            side,
            qty,
            symbol: ticker,
            price,
          });
          return;
        }

        const grid = await confirmFsrLimitIfRequired({ ticker, side, qty, price });
        const legs = grid
          ? buildGridLegs({ side, price, qty, grid })
          : [{ price, qty }];
        let placedCount = 0;
        try {
          for (const leg of legs) {
            const result = await placeFsrLimit({
              ticker,
              side,
              qty: leg.qty,
              price: leg.price,
            });
            if (!result.ok && !result.orderId) {
              throw new Error('FSR не принял заявку');
            }
            placedCount += 1;
          }
        } catch (error) {
          if (legs.length > 1 && placedCount < legs.length) {
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(
              `Сетка FSR: выставлено ${placedCount} из ${legs.length}. ${message}`,
            );
          }
          throw error;
        }
        const totalQty = legs.reduce((sum, leg) => sum + leg.qty, 0);
        const toastPrice = legs[0]?.price ?? price;
        notifyOrderSubmitted(t, {
          side,
          qty: totalQty,
          symbol: ticker,
          price: toastPrice,
        });
      } catch (error) {
        removeDraft();
        if (cassandraTradeLive) {
          const message = error instanceof Error ? error.message : String(error);
          toast.error(message || 'Cassandra: размещение');
          return;
        }
        notifyFsrTradeError(error, placeStop ? 'FSR: стоп' : 'FSR: размещение');
      }
    },
    [enableTradeClicks, cassandraTradeLive, ticker, activePosition, t],
  );

  const onWorkingOrderCancel = useCallback(
    async (order: ScalpingOrderbookWorkingOrderMarker) => {
      if (!enableTradeClicks || order.draft) return;
      try {
        if (cassandraTradeLive) {
          if (!ticker || !(order.price > 0)) return;
          const tick = priceTickRef.current;
          const tickDecimals =
            tick != null && Number.isFinite(tick) && tick > 0
              ? countMoexPriceTickDecimals(tick)
              : 2;
          const decimals = resolveCassandraTradeDecimals(ticker, tickDecimals);
          const eps =
            tick != null && Number.isFinite(tick) && tick > 0 ? tick / 2 : 1e-9;
          await cancelCassandraOrdersBySecurityByPrice({
            ticker,
            price: order.price,
            decimals,
          });
          setConfirmedWorkingOrders((prev) =>
            prev.filter((row) => Math.abs(row.price - order.price) > eps),
          );
          setDraftWorkingOrders((prev) =>
            prev.filter((row) => Math.abs(row.price - order.price) > eps),
          );
          notifyOrderCanceled(t);
          return;
        }
        const ids = resolveWorkingOrderCancelIds(order);
        if (ids.length === 0) return;
        for (const orderId of ids) {
          await cancelFsrOrder({ orderId, ticker: ticker || undefined });
        }
        if (ids.length > 1) {
          notifyOrdersCanceled(t);
        } else {
          notifyOrderCanceled(t);
        }
      } catch (error) {
        if (cassandraTradeLive) {
          const message = error instanceof Error ? error.message : String(error);
          toast.error(message || 'Cassandra: отмена');
          return;
        }
        notifyFsrTradeError(error, 'FSR: отмена');
      }
    },
    [enableTradeClicks, cassandraTradeLive, ticker, t],
  );

  const onCancelAllWorkingOrders = useCallback(async () => {
    if (!enableTradeClicks || !ticker) return;
    if (cassandraTradeLive) {
      try {
        await cancelAllCassandraOrders();
        setConfirmedWorkingOrders([]);
        setDraftWorkingOrders([]);
        notifyOrdersCanceled(t);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        toast.error(message || 'Cassandra: отмена');
      }
      return;
    }
    const ids = confirmedWorkingOrders.flatMap((order) => resolveWorkingOrderCancelIds(order));
    if (ids.length === 0) {
      setDraftWorkingOrders([]);
      toast.success(t('toast.noOrdersToCancel'));
      return;
    }
    try {
      for (const orderId of ids) {
        await cancelFsrOrder({ orderId, ticker });
      }
      setDraftWorkingOrders([]);
      notifyOrdersCanceled(t);
    } catch (error) {
      notifyFsrTradeError(error, 'FSR: отмена');
    }
  }, [enableTradeClicks, cassandraTradeLive, ticker, confirmedWorkingOrders, t]);

  useEffect(() => {
    if (!useFsrPosition || !ticker) {
      setFsrPnlScale(null);
      return;
    }
    let cancelled = false;
    void fetchFsrInstrumentPip(ticker).then((pip) => {
      if (cancelled) return;
      if (pip == null || !(pip.pipSize > 0) || !(pip.pipValue > 0)) {
        setFsrPnlScale(null);
        return;
      }
      setFsrPnlScale({ priceStep: pip.pipSize, stepPrice: pip.pipValue });
    });
    return () => {
      cancelled = true;
    };
  }, [useFsrPosition, ticker]);

  useEffect(() => {
    positionRef.current = activePosition;
    refreshLivePnl();
    canvasApiRef.current?.applySnapshot({});
  }, [activePosition, refreshLivePnl]);

  /** Ноль рисуем как профит (зелёный), не серым. */
  const pnlPositive = livePnl != null && livePnl >= 0;
  const pnlNegative = livePnl != null && livePnl < 0;
  const hasPositionBar = Boolean(activePosition);
  const embeddedChartOpen = boardChartsOpen || settings.embeddedChartOpen === true;
  const useWebGl = boardWebGl || settings.useWebGl === true;

  return (
    <ScalpingOrderbookEmbeddedChartFrame
      className="absolute inset-0 bg-card"
      ticker={ticker}
      chartOpen={embeddedChartOpen}
    >
      <div className="flex h-full min-h-0 min-w-0 flex-col">
        <ScalpingOrderbookCanvas
          ref={canvasApiRef}
          resetKey={`${ticker || 'empty'}:${syntheticData ? 'synth' : useFsrData ? 'fsr' : 'alor'}`}
          emptyMessage={emptyMessage}
          emptyIcon={emptyIcon}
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
          useWebGl={useWebGl}
          showClusterColumns={settings.showClusterColumns}
          clusterBucketMs={settings.clusterBucketMs}
          onClusterBucketMsChange={onClusterBucketMsChange}
          onBookCompressionChange={onBookCompressionChange}
          embeddedChartOpen={embeddedChartOpen}
          onEmbeddedChartOpenChange={onEmbeddedChartOpenChange}
          bookCumulativeVolumes={settings.bookCumulativeVolumes === true}
          onBookCumulativeVolumesChange={onBookCumulativeVolumesChange}
          priceTick={priceTick}
          icebergPrices={effectiveIcebergPrices}
          densityPrices={effectiveDensityPrices}
          visualLevels={visualLevels}
          signalLevels={signalLevels}
          resolvePositionPnlBand={resolvePositionPnlBand}
          onPricePick={pricePickMode ? onPricePick : undefined}
          onBookTradeClick={enableTradeClicks ? onBookTradeClick : undefined}
          workingOrders={enableTradeClicks ? workingOrders : undefined}
          onWorkingOrderCancel={enableTradeClicks ? onWorkingOrderCancel : undefined}
          onCancelAllWorkingOrders={enableTradeClicks ? onCancelAllWorkingOrders : undefined}
          onStopOrderHintChange={enableTradeClicks ? setStopOrderHint : undefined}
          onClosePositionHintChange={enableTradeClicks ? setClosePositionHint : undefined}
          onPriceLevelModeChange={setPriceLevelMode}
          onPlacePriceLevel={ticker ? onPlacePriceLevel : undefined}
          stopWheelPropagation
          className="relative min-h-0 min-w-0 flex-1 bg-card"
          perfId={ticker || undefined}
        >
          {activePosition && (stopOrderHint || closePositionHint) ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[15] flex items-center justify-center border-t border-border/60 bg-card px-2 py-0.5 text-[11px] font-medium leading-none text-foreground">
              {stopOrderHint ? 'Стоп-заявка' : 'Закрытие позиции'}
            </div>
          ) : null}
          {!stopOrderHint && !closePositionHint && priceLevelMode ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[15] flex items-center justify-center border-t border-border/60 bg-card px-2 py-0.5 text-[11px] font-medium leading-none text-foreground">
              {priceLevelMode === 'signal' ? 'Сигнальный уровень' : 'Уровень'}
            </div>
          ) : null}
          <ScalpingOrderbookSettingsControls
            settingsKey={ticker}
            tickerLabel={ticker}
            onSettingsChange={onSettingsChange}
            showFsrDataSourceToggle={showFsrDataSourceToggle}
            showFsrPositionToggle={showFsrPositionToggle}
            showMoexOrderbookDepthToggle
            onDataSourceChange={onDataSourceChange}
          />
          {ticker && bookReady && !emptyMessage ? (
            <OrderbookQuickVolumePanel
              instrument={ticker}
              showClusterColumns={settings.showClusterColumns}
              showPositionBar={hasPositionBar}
              showOrderRail={enableTradeClicks}
              bottomOffsetPx={4}
              onVolumeChange={onQuickVolumeChange}
            />
          ) : null}
        </ScalpingOrderbookCanvas>
        {activePosition ? (
          <div
            className="flex shrink-0 items-stretch border-t border-border/40 bg-card font-bold tabular-nums leading-none text-foreground"
            style={{
              height: SCALPING_ORDERBOOK_POSITION_BAR_H,
              fontSize: SCALPING_ORDERBOOK_POSITION_BAR_FONT_PX,
            }}
          >
            <div className="flex min-w-0 flex-1 items-center justify-center px-0.5">
              {formatMoexScalpingPositionAvgPrice(
                activePosition.avgPrice,
                activePosition.moexScale?.priceStep ?? priceTick,
              )}
            </div>
            <div className="relative flex min-w-0 flex-1 items-center justify-center px-0.5">
              <span
                className={cn(
                  'absolute inset-0',
                  activePosition.side === 'buy' ? 'bg-success/45' : 'bg-destructive/45',
                )}
                aria-hidden
              />
              <span className="relative">
                {formatMoexScalpingPositionQty(activePosition.side, activePosition.qty)}
              </span>
            </div>
            <button
              type="button"
              className={cn(
                'group relative flex min-w-0 flex-1 cursor-pointer items-center justify-center px-0.5',
                'transition-[filter] hover:brightness-125',
              )}
              title={pnlUnit === 'points' ? 'Показать в деньгах' : 'Показать в пунктах'}
              aria-label={
                pnlUnit === 'points' ? 'Показать PnL в деньгах' : 'Показать PnL в пунктах'
              }
              onClick={onTogglePnlUnit}
            >
              {(pnlPositive || pnlNegative) && (
                <span
                  className={cn(
                    'absolute inset-0 transition-colors',
                    pnlPositive
                      ? 'bg-success/30 group-hover:bg-success/45'
                      : 'bg-destructive/30 group-hover:bg-destructive/45',
                  )}
                  aria-hidden
                />
              )}
              <span className="relative whitespace-nowrap">
                {formatMoexScalpingPositionPnlByUnit(pnlUnit, livePnl, livePnlPoints)}
              </span>
            </button>
          </div>
        ) : null}
      </div>
    </ScalpingOrderbookEmbeddedChartFrame>
  );
};
