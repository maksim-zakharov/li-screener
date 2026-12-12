// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Subscription } from 'rxjs';
import type { Orderbook } from 'alor-api';
import { ALOR_ALLTRADES_SEED_LOOKBACK_MS, type DataService } from '../../api/common/data.service';
import type { AlorMoexAlltrade } from '../../api/private-ws/alor-moex.ws-client';
import {
  buildMoexAlgoDetectionOptions,
  createMoexAlgoClipBuffer,
  detectMoexAlgosFromClips,
  mergeMoexAlgoSession,
  MOEX_ALGO_DEFAULT_CLIP_GAP_MS,
  MOEX_ALGO_DETECTION_WINDOW_MS,
  pushMoexAlgoPrint,
  resolveMoexAlgoDebounceMultiplier,
  shouldKeepMoexAlgoPatternInList,
  snapshotMoexAlgoClips,
  type MoexAlgoClipBufferState,
  type MoexAlgoPattern,
} from './detection/moex-algo-detection';
import {
  MoexDensityTracker,
  resolveMoexDensityMinVolume,
  type MoexDensityLevel,
} from './detection/moex-density-detection';
import { MoexIcebergDetector, type MoexIcebergCandidate, type MoexIcebergOrderbookLevel } from './detection/moex-iceberg-detection';
import {
  MoexTapeIceTracker,
  moexTapeIceMinVolume,
  usesMoexTapeIceDetection,
} from './detection/moex-tape-ice-detection';
import { defaultMoexDetectionTickerSettings, type MoexDetectionTickerSettings } from './moex-detection-settings';
import { buildMoexAlgoVolumeKey, notifyMoexAlgoTelegram } from './moex-algo-telegram';
import { notifyMoexDensityTelegram } from './moex-density-telegram';
import { notifyMoexIcebergTelegram } from './moex-iceberg-telegram';

/** Макс. сделок в UI-ленте (не для детекции алгоса). */
export const MOEX_SCALPING_TRADE_BUFFER = 500;
/** Глубина стакана для детекции айсберга. */
export const MOEX_SCALPING_ORDERBOOK_DEPTH = 50;

/** Сделка в ленте UI. */
export interface MoexScalpingTradeRow {
  /** Локальный ключ */
  key: string;
  /** Цена */
  price: number;
  /** Объём */
  qty: number;
  /** Сторона */
  side: 'buy' | 'sell';
  /** Время, ms */
  timestamp: number;
}

/** Состояние тикера скальпинга MOEX. */
export interface MoexScalpingTickerState {
  /** Лента сделок (новые сверху) */
  trades: MoexScalpingTradeRow[];
  /** Стакан */
  orderbook: Orderbook | null;
  /** Активные айсберги */
  icebergs: MoexIcebergCandidate[];
  /** Активные алгосы */
  algos: MoexAlgoPattern[];
  /** Активные плотности (с трекингом initial / проели / сняли) */
  densities: MoexDensityLevel[];
}

/**
 * Собирает уровни стакана Alor с указанием стороны.
 */
export function mapAlorBookToIcebergLevels(book: Orderbook): MoexIcebergOrderbookLevel[] {
  const levels: MoexIcebergOrderbookLevel[] = [];
  for (const row of book.bids ?? []) {
    const price = row?.price;
    const volume = row?.volume;
    if (typeof price === 'number' && Number.isFinite(price) && typeof volume === 'number' && Number.isFinite(volume)) {
      levels.push({ price, volume, side: 'bid' });
    }
  }
  for (const row of book.asks ?? []) {
    const price = row?.price;
    const volume = row?.volume;
    if (typeof price === 'number' && Number.isFinite(price) && typeof volume === 'number' && Number.isFinite(volume)) {
      levels.push({ price, volume, side: 'ask' });
    }
  }
  return levels;
}

/**
 * Подписка на alltrades (+ orderbook) и локальная детекция айсберг/алгос/плотность.
 * CNYRUB_TOM / CNY000000TOD / CNY-*.** / CNYRUBF: tape-ice по ленте (10к / 10к / 20к / 20к в одну
 * сторону по цене, finish при trade-through); seed = REST alltrades (хронология) + WS existing/live;
 * refill/плотности нет.
 * Остальные: refill-айсберг + плотности по стакану.
 * Алгос: отдельный буфер клипов на ~30 мин (не UI-лента 500), иначе на SI серия мигает ×4.
 */
export function useMoexScalpingTicker(
  symbol: string,
  dataService: DataService | undefined,
  detectionSettings: MoexDetectionTickerSettings = defaultMoexDetectionTickerSettings(),
): MoexScalpingTickerState {
  const [trades, setTrades] = useState<MoexScalpingTradeRow[]>([]);
  const [orderbook, setOrderbook] = useState<Orderbook | null>(null);
  const [icebergs, setIcebergs] = useState<MoexIcebergCandidate[]>([]);
  const [algos, setAlgos] = useState<MoexAlgoPattern[]>([]);
  const [densities, setDensities] = useState<MoexDensityLevel[]>([]);
  const tradeSeqRef = useRef(0);
  const tradesBufRef = useRef<MoexScalpingTradeRow[]>([]);
  const algoClipBufferRef = useRef<MoexAlgoClipBufferState>(createMoexAlgoClipBuffer());
  const icebergDetectorRef = useRef<MoexIcebergDetector | null>(null);
  const tapeIceTrackerRef = useRef<MoexTapeIceTracker | null>(null);
  const densityTrackerRef = useRef<MoexDensityTracker | null>(null);
  const orderbookLevelsRef = useRef<MoexIcebergOrderbookLevel[]>([]);
  const detectionSettingsRef = useRef(detectionSettings);
  detectionSettingsRef.current = detectionSettings;
  /** lastTime алгоса → wall-clock первого наблюдения (компенсация лага биржевого timestamp). */
  const algoObservedAtRef = useRef(new Map<string, { lastTime: number; observedAtMs: number }>());
  /** Активные алгосы, которые держим до wall-clock debounce, если детектор на миг «моргнул». */
  const algoStickyRef = useRef(new Map<string, MoexAlgoPattern>());
  /** Сессионные TWAP за день: merge со свежим окном, чтобы длинные серии не терялись. */
  const algoSessionRef = useRef<MoexAlgoPattern[]>([]);

  const ensureDetector = (): MoexIcebergDetector => {
    if (!icebergDetectorRef.current) {
      icebergDetectorRef.current = new MoexIcebergDetector({
        minVisibleVolume: detectionSettingsRef.current.icebergMinVisible,
      });
    }
    return icebergDetectorRef.current;
  };

  const ensureTapeIceTracker = (): MoexTapeIceTracker => {
    if (!tapeIceTrackerRef.current) {
      tapeIceTrackerRef.current = new MoexTapeIceTracker(moexTapeIceMinVolume(symbol));
    }
    return tapeIceTrackerRef.current;
  };

  const ensureDensityTracker = (): MoexDensityTracker => {
    if (!densityTrackerRef.current) {
      densityTrackerRef.current = new MoexDensityTracker({
        minVolume: resolveMoexDensityMinVolume(symbol, detectionSettingsRef.current.densityMinVolume),
        sessionKeep: false,
      });
    }
    return densityTrackerRef.current;
  };

  /** Слить React-апдейты детекций: иначе каждый trade/OB → 3–5 setState и canvas отстаёт. */
  const detectionUiDirtyRef = useRef({ icebergs: false, densities: false, algos: false });
  const detectionUiRafRef = useRef(0);

  const flushDetectionUi = () => {
    detectionUiRafRef.current = 0;
    const dirty = detectionUiDirtyRef.current;
    detectionUiDirtyRef.current = { icebergs: false, densities: false, algos: false };
    if (dirty.icebergs) {
      const candidates = usesMoexTapeIceDetection(symbol)
        ? ensureTapeIceTracker().getCandidates()
        : ensureDetector().getCandidates(Date.now());
      setIcebergs(candidates);
      if (detectionSettingsRef.current.icebergNotifyTelegram) {
        notifyMoexIcebergTelegram(symbol, candidates, {
          intervalMs: detectionSettingsRef.current.icebergTelegramIntervalMs,
        });
      }
    }
    if (dirty.densities && !usesMoexTapeIceDetection(symbol)) {
      const levels = ensureDensityTracker().getCandidates(Date.now());
      setDensities(levels);
      if (detectionSettingsRef.current.densityNotifyTelegram) {
        notifyMoexDensityTelegram(symbol, levels, {
          intervalMs: detectionSettingsRef.current.densityTelegramIntervalMs,
        });
      }
    }
    if (dirty.algos) {
      runAlgoDetectionCompute();
    }
  };

  const scheduleDetectionUi = (kind: 'icebergs' | 'densities' | 'algos') => {
    detectionUiDirtyRef.current[kind] = true;
    if (detectionUiRafRef.current) return;
    detectionUiRafRef.current = window.requestAnimationFrame(flushDetectionUi);
  };

  const publishIcebergs = () => {
    scheduleDetectionUi('icebergs');
  };

  const publishDensities = () => {
    scheduleDetectionUi('densities');
  };

  const runAlgoDetection = () => {
    scheduleDetectionUi('algos');
  };

  const runAlgoDetectionCompute = () => {
    const nowMs = Date.now();
    const detectionOptions = buildMoexAlgoDetectionOptions(detectionSettingsRef.current, nowMs);
    const clips = snapshotMoexAlgoClips(algoClipBufferRef.current);
    const fresh = detectMoexAlgosFromClips(clips, detectionOptions);
    algoSessionRef.current = mergeMoexAlgoSession(algoSessionRef.current, fresh).filter((algo) =>
      shouldKeepMoexAlgoPatternInList(algo, nowMs),
    );
    const detected = algoSessionRef.current;
    const minVolume = detectionOptions.minVolume ?? 0;

    const nextKeys = new Set<string>();
    const patterns: MoexAlgoPattern[] = detected.map((algo) => {
      const key = `${algo.side}:${buildMoexAlgoVolumeKey(algo.volume)}:${algo.intervalMs}`;
      nextKeys.add(key);
      const prev = algoObservedAtRef.current.get(key);
      const observedAtMs = prev && prev.lastTime === algo.lastTime ? prev.observedAtMs : nowMs;
      if (!prev || prev.lastTime !== algo.lastTime) {
        algoObservedAtRef.current.set(key, { lastTime: algo.lastTime, observedAtMs });
      }
      /**
       * Active по wall-clock от момента, когда увидели клип: биржевой lastTime часто
       * отстаёт на 1–2 с, из‑за этого UI «тух» на 9–10 с при периоде 11 с.
       * Черновик ждёт только 1 следующий слот; подтверждённый — полный debounce.
       */
      const debounceMult = resolveMoexAlgoDebounceMultiplier(algo);
      const wallAliveUntil = observedAtMs + algo.intervalMs * debounceMult;
      const pattern: MoexAlgoPattern = {
        ...algo,
        observedAtMs,
        active: nowMs <= wallAliveUntil,
      };
      if (pattern.active) {
        algoStickyRef.current.set(key, pattern);
      } else {
        algoStickyRef.current.delete(key);
      }
      return pattern;
    });

    for (const [key, sticky] of [...algoStickyRef.current.entries()]) {
      if (nextKeys.has(key)) {
        continue;
      }
      const observedAtMs = sticky.observedAtMs ?? sticky.lastTime;
      const debounceMult = resolveMoexAlgoDebounceMultiplier(sticky);
      const wallAliveUntil = observedAtMs + sticky.intervalMs * debounceMult;
      if (nowMs <= wallAliveUntil) {
        nextKeys.add(key);
        patterns.push({
          ...sticky,
          observedAtMs,
          active: true,
        });
      } else {
        algoStickyRef.current.delete(key);
      }
    }

    for (const key of [...algoObservedAtRef.current.keys()]) {
      if (!nextKeys.has(key)) {
        algoObservedAtRef.current.delete(key);
      }
    }

    const forUi = patterns.filter(
      (algo) => algo.volume >= minVolume && shouldKeepMoexAlgoPatternInList(algo, nowMs),
    );
    forUi.sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      if (a.intervalMs !== b.intervalMs) return a.intervalMs - b.intervalMs;
      return b.count - a.count;
    });

    setAlgos(forUi);
    if (detectionSettingsRef.current.algoNotifyTelegram) {
      notifyMoexAlgoTelegram(symbol, forUi, {
        intervalMs: detectionSettingsRef.current.algoTelegramIntervalMs,
      });
    }
  };

  useEffect(() => {
    const tapeMode = usesMoexTapeIceDetection(symbol);
    tradesBufRef.current = [];
    tradeSeqRef.current = 0;
    algoClipBufferRef.current = createMoexAlgoClipBuffer();
    orderbookLevelsRef.current = [];
    algoObservedAtRef.current.clear();
    algoStickyRef.current.clear();
    algoSessionRef.current = [];
    icebergDetectorRef.current = tapeMode
      ? null
      : new MoexIcebergDetector({
          minVisibleVolume: detectionSettingsRef.current.icebergMinVisible,
        });
    tapeIceTrackerRef.current = tapeMode
      ? new MoexTapeIceTracker(moexTapeIceMinVolume(symbol))
      : null;
    densityTrackerRef.current = tapeMode
      ? null
      : new MoexDensityTracker({
          minVolume: resolveMoexDensityMinVolume(
            symbol,
            detectionSettingsRef.current.densityMinVolume,
          ),
          sessionKeep: false,
        });
    setTrades([]);
    setOrderbook(null);
    setIcebergs([]);
    setAlgos([]);
    setDensities([]);

    if (!dataService || !symbol.trim()) {
      return;
    }

    const subscriptions: Subscription[] = [];
    /** Дедуп REST ↔ live / existing по id (строка — Alor bigint > 2^53). */
    const seenTradeIds = new Set<string>();
    /**
     * Tape: пока грузим REST seed, буферим WS (в т.ч. existing), чтобы копить
     * в хронологическом порядке: сначала seed, потом live.
     */
    let tapeSeedReady = !tapeMode;
    const tapeLiveBuffer: AlorMoexAlltrade[] = [];
    const abort = new AbortController();

    const rememberTradeId = (trade: AlorMoexAlltrade): boolean => {
      const tradeId =
        trade.id != null && String(trade.id) !== '' ? String(trade.id) : undefined;
      if (!tradeId) return true;
      if (seenTradeIds.has(tradeId)) return false;
      seenTradeIds.add(tradeId);
      return true;
    };

    const feedTapeIceTrade = (trade: AlorMoexAlltrade, publish: boolean): boolean => {
      const tradeSide = trade.side === 'sell' ? 'sell' : 'buy';
      const changed = ensureTapeIceTracker().onTrade({
        time: trade.timestamp,
        price: trade.price,
        volume: trade.qty,
        side: tradeSide,
      });
      if (changed && publish) {
        publishIcebergs();
      }
      return changed;
    };

    const ingestDetection = (trade: AlorMoexAlltrade) => {
      if (tapeMode) {
        feedTapeIceTrade(trade, true);
        // Алгос только по live — historical dump не кормим.
        if (trade.existing === true) {
          return;
        }
        const tradeSide = trade.side === 'sell' ? 'sell' : 'buy';
        pushMoexAlgoPrint(
          algoClipBufferRef.current,
          { time: trade.timestamp, volume: trade.qty, side: tradeSide },
          {
            gapMs: MOEX_ALGO_DEFAULT_CLIP_GAP_MS,
            windowMs: MOEX_ALGO_DETECTION_WINDOW_MS,
          },
        );
        return;
      }
      // Refill/плотности: historical/existing без детекции.
      if (trade.existing === true) {
        return;
      }
      const tradeSide = trade.side === 'sell' ? 'sell' : 'buy';
      pushMoexAlgoPrint(
        algoClipBufferRef.current,
        { time: trade.timestamp, volume: trade.qty, side: tradeSide },
        {
          gapMs: MOEX_ALGO_DEFAULT_CLIP_GAP_MS,
          windowMs: MOEX_ALGO_DETECTION_WINDOW_MS,
        },
      );
      ensureDetector().onTrades(
        [
          {
            time: trade.timestamp,
            price: trade.price,
            volume: trade.qty,
            side: tradeSide,
          },
        ],
        Date.now(),
      );
      ensureDensityTracker().onTrades([
        {
          time: trade.timestamp,
          price: trade.price,
          volume: trade.qty,
          side: tradeSide,
        },
      ]);
      // Refill/плотности — UI с orderbook / interval: на каждом принте setState душит canvas.
    };

    const ingestTrade = (trade: AlorMoexAlltrade) => {
      // До REST seed только буфер — id в seen не кладём, иначе seed/flush их отбросит.
      if (tapeMode && !tapeSeedReady) {
        tapeLiveBuffer.push(trade);
        return;
      }
      if (!rememberTradeId(trade)) {
        return;
      }
      // Лента trades в панели не рендерится — только ref (без setState на каждый принт).
      tradeSeqRef.current += 1;
      const row: MoexScalpingTradeRow = {
        key: `${symbol}-${trade.id ?? trade.timestamp}-${tradeSeqRef.current}`,
        price: trade.price,
        qty: trade.qty,
        side: trade.side,
        timestamp: trade.timestamp,
      };
      tradesBufRef.current = [row, ...tradesBufRef.current].slice(0, MOEX_SCALPING_TRADE_BUFFER);
      ingestDetection(trade);
    };

    const flushTapeSeed = (seedTrades: AlorMoexAlltrade[]) => {
      let anyChanged = false;
      for (const trade of seedTrades) {
        if (!rememberTradeId(trade)) continue;
        if (feedTapeIceTrade(trade, false)) {
          anyChanged = true;
        }
      }
      tapeSeedReady = true;
      const pending = tapeLiveBuffer.splice(0, tapeLiveBuffer.length);
      for (const trade of pending) {
        if (!rememberTradeId(trade)) continue;
        tradeSeqRef.current += 1;
        tradesBufRef.current = [
          {
            key: `${symbol}-${trade.id ?? trade.timestamp}-${tradeSeqRef.current}`,
            price: trade.price,
            qty: trade.qty,
            side: trade.side,
            timestamp: trade.timestamp,
          },
          ...tradesBufRef.current,
        ].slice(0, MOEX_SCALPING_TRADE_BUFFER);
        if (feedTapeIceTrade(trade, false)) {
          anyChanged = true;
        }
        if (trade.existing !== true) {
          const tradeSide = trade.side === 'sell' ? 'sell' : 'buy';
          pushMoexAlgoPrint(
            algoClipBufferRef.current,
            { time: trade.timestamp, volume: trade.qty, side: tradeSide },
            {
              gapMs: MOEX_ALGO_DEFAULT_CLIP_GAP_MS,
              windowMs: MOEX_ALGO_DETECTION_WINDOW_MS,
            },
          );
        }
      }
      if (anyChanged) {
        publishIcebergs();
      }
    };

    // Live WS сразу; для tape буфер до REST seed.
    subscriptions.push(
      dataService.alorSubscribeAlltrades(symbol).subscribe({
        next: ingestTrade,
      }),
    );

    if (tapeMode) {
      void dataService
        .fetchAlorAlltrades(symbol, {
          lookbackMs: ALOR_ALLTRADES_SEED_LOOKBACK_MS,
          descending: true,
          signal: abort.signal,
        })
        .then((rest) => {
          if (abort.signal.aborted) return;
          // REST: новые сверху → хронология для накопления/trade-through.
          const chrono = rest.slice().reverse();
          flushTapeSeed(chrono);
        })
        .catch(() => {
          if (abort.signal.aborted) return;
          // Без REST — отдаём буфер как live/existing.
          flushTapeSeed([]);
        });
    }

    if (!tapeMode) {
      subscriptions.push(
        dataService.alorSubscribeOrderbook(symbol, MOEX_SCALPING_ORDERBOOK_DEPTH).subscribe({
          next: (book: Orderbook) => {
            const levels = mapAlorBookToIcebergLevels(book);
            orderbookLevelsRef.current = levels;
            // orderbook state не нужен панели — только ref + детекции.
            const nowMs = Date.now();
            ensureDetector().onOrderbook(levels, nowMs);
            ensureDensityTracker().onOrderbook(
              levels.flatMap((level) => {
                if (level.side !== 'bid' && level.side !== 'ask') return [];
                return [{ price: level.price, volume: level.volume, side: level.side }];
              }),
              nowMs,
            );
            publishIcebergs();
            publishDensities();
          },
        }),
      );
    }

    const refreshTimer = window.setInterval(() => {
      publishIcebergs();
      runAlgoDetection();
      if (!tapeMode) {
        publishDensities();
      }
    }, 1_000);

    return () => {
      abort.abort();
      window.clearInterval(refreshTimer);
      if (detectionUiRafRef.current) {
        window.cancelAnimationFrame(detectionUiRafRef.current);
        detectionUiRafRef.current = 0;
      }
      for (const sub of subscriptions) {
        sub.unsubscribe();
      }
      icebergDetectorRef.current?.reset();
      icebergDetectorRef.current = null;
      tapeIceTrackerRef.current?.reset();
      tapeIceTrackerRef.current = null;
      densityTrackerRef.current?.reset();
      densityTrackerRef.current = null;
    };
  }, [dataService, symbol]);

  useEffect(() => {
    if (usesMoexTapeIceDetection(symbol)) {
      return;
    }
    ensureDetector().setOptions({
      minVisibleVolume: detectionSettings.icebergMinVisible,
    });
    publishIcebergs();
  }, [detectionSettings.icebergMinVisible, symbol]);

  useEffect(() => {
    const minVolume = detectionSettings.algoMinVolume;
    const minDurationMs = Math.max(0, detectionSettings.algoMinDurationSec) * 1000;
    algoSessionRef.current = algoSessionRef.current.filter(
      (algo) =>
        algo.volume >= minVolume &&
        (minDurationMs <= 0 || algo.lastTime - algo.startTime >= minDurationMs),
    );
    setAlgos((prev) =>
      prev.filter(
        (algo) =>
          algo.volume >= minVolume &&
          (minDurationMs <= 0 || algo.lastTime - algo.startTime >= minDurationMs),
      ),
    );
    runAlgoDetection();
  }, [detectionSettings.algoMinVolume, detectionSettings.algoMinDurationSec]);

  useEffect(() => {
    if (usesMoexTapeIceDetection(symbol)) {
      setDensities([]);
      return;
    }
    ensureDensityTracker().setOptions({
      minVolume: resolveMoexDensityMinVolume(symbol, detectionSettings.densityMinVolume),
      sessionKeep: false,
    });
    publishDensities();
  }, [detectionSettings.densityMinVolume, symbol]);

  return useMemo(() => ({ trades, orderbook, icebergs, algos, densities }), [trades, orderbook, icebergs, algos, densities]);
}
