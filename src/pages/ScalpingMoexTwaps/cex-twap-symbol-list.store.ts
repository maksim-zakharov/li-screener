// @ts-nocheck
import { asterTwapsStore } from './aster-twaps.store';
import { binanceTwapsStore } from './binance-twaps.store';
import {
  buildCexTwapSymbolListRows,
  cexTwapSymbolListRowsEqual,
  refreshCexTwapSymbolListLive,
  type CexTwapSymbolListFilters,
  type CexTwapSymbolListRow,
} from './cex-twap-symbol-list';
import {
  bitgetFuturesTwapsStore,
  bitgetSpotTwapsStore,
  bybitLinearTwapsStore,
  bybitSpotTwapsStore,
  gateFuturesTwapsStore,
  gateSpotTwapsStore,
  hyperliquidTwapsStore,
} from './cex-twaps-store-factory';
import { dayStatsFromTickerRows, type FuturesDayStat, type TwapStatsExchange } from './futures-day-stats';
import type { ServerTwapsState } from './server-twaps.store';
import { fetchExchangeDayTickers } from './use-futures-day-stats';

/** Debounce полного пересчёта при потоке size-update. */
const REBUILD_DEBOUNCE_MS = 250;
/** Тик live-флагов без полного пересчёта счётчиков. */
const LIVE_TICK_MS = 1000;
/** Опрос ticker/24hr. */
const STATS_POLL_MS = 15_000;

const EMPTY_ROWS: readonly CexTwapSymbolListRow[] = [];
const EMPTY_STATS = new Map<string, FuturesDayStat>();

const DEFAULT_FILTERS: CexTwapSymbolListFilters = {
  minVolume: 0,
  minDurationSec: 0,
  minSizeUsdt: 0,
};

/** Источник сырых TWAP/sizes (Aster или Binance). */
interface TwapsSourceStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => ServerTwapsState;
  acquire: () => void;
  release: () => void;
}

/**
 * Внешний стор левого списка тикеров: полный пересчёт вне React-рендера страницы,
 * debounce на WS, live-тик только для флагов, 24ч stats внутри.
 */
class CexTwapSymbolListStore {
  private _rows: readonly CexTwapSymbolListRow[] = EMPTY_ROWS;
  private readonly _listeners = new Set<() => void>();
  private _refCount = 0;
  private _filters: CexTwapSymbolListFilters = DEFAULT_FILTERS;
  private _stats: Map<string, FuturesDayStat> = EMPTY_STATS;
  private _unsubSource: (() => void) | null = null;
  private _rebuildTimer: number | null = null;
  private _liveTimer: number | null = null;
  private _statsTimer: number | null = null;
  private _statsGeneration = 0;

  constructor(
    private readonly _source: TwapsSourceStore,
    private readonly _exchange: TwapStatsExchange,
  ) {}

  /** Текущие строки списка. */
  getSnapshot = (): readonly CexTwapSymbolListRow[] => this._rows;

  /** Подписка на смену строк. */
  subscribe = (listener: () => void): (() => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  /** Включает source + polling при первом потребителе. */
  acquire(): void {
    this._refCount += 1;
    if (this._refCount !== 1) return;
    this._source.acquire();
    this._unsubSource = this._source.subscribe(() => this._scheduleRebuild());
    this._liveTimer = window.setInterval(() => this._refreshLive(), LIVE_TICK_MS);
    this._loadStats();
    this._statsTimer = window.setInterval(() => this._loadStats(), STATS_POLL_MS);
    this._rebuildNow();
  }

  /** Гасит таймеры при последнем потребителе. */
  release(): void {
    this._refCount = Math.max(0, this._refCount - 1);
    if (this._refCount > 0) return;
    this._statsGeneration += 1;
    if (this._unsubSource) {
      this._unsubSource();
      this._unsubSource = null;
    }
    if (this._rebuildTimer != null) {
      window.clearTimeout(this._rebuildTimer);
      this._rebuildTimer = null;
    }
    if (this._liveTimer != null) {
      window.clearInterval(this._liveTimer);
      this._liveTimer = null;
    }
    if (this._statsTimer != null) {
      window.clearInterval(this._statsTimer);
      this._statsTimer = null;
    }
    this._source.release();
    this._rows = EMPTY_ROWS;
    this._stats = EMPTY_STATS;
    this._filters = DEFAULT_FILTERS;
  }

  /** Фильтры с страницы (сразу полный пересчёт). */
  setFilters(filters: CexTwapSymbolListFilters): void {
    if (
      this._filters.minVolume === filters.minVolume &&
      this._filters.minDurationSec === filters.minDurationSec &&
      this._filters.minSizeUsdt === filters.minSizeUsdt
    ) {
      return;
    }
    this._filters = { ...filters };
    if (this._refCount === 0) return;
    this._rebuildNow();
  }

  private _scheduleRebuild(): void {
    if (this._refCount === 0) return;
    if (this._rebuildTimer != null) return;
    this._rebuildTimer = window.setTimeout(() => {
      this._rebuildTimer = null;
      this._rebuildNow();
    }, REBUILD_DEBOUNCE_MS);
  }

  private _rebuildNow(): void {
    if (this._refCount === 0) return;
    if (this._rebuildTimer != null) {
      window.clearTimeout(this._rebuildTimer);
      this._rebuildTimer = null;
    }
    const source = this._source.getSnapshot();
    const next = buildCexTwapSymbolListRows({
      items: source.items,
      sizes: source.sizes,
      filters: this._filters,
      stats: this._stats,
      nowMs: Date.now(),
    });
    this._replaceRows(next);
  }

  private _refreshLive(): void {
    if (this._refCount === 0 || this._rows.length === 0) return;
    const source = this._source.getSnapshot();
    const next = refreshCexTwapSymbolListLive(this._rows, source.items, this._filters, Date.now());
    this._replaceRows(next);
  }

  private _loadStats(): void {
    if (this._refCount === 0) return;
    const generation = ++this._statsGeneration;
    const request = fetchExchangeDayTickers(this._exchange);
    if (!request) {
      this._stats = EMPTY_STATS;
      return;
    }
    void request
      .then((tickers) => {
        if (generation !== this._statsGeneration || this._refCount === 0) return;
        this._stats = dayStatsFromTickerRows(tickers, this._exchange);
        this._rebuildNow();
      })
      .catch(() => {
        // Список остаётся без 24ч колонок.
      });
  }

  private _replaceRows(next: readonly CexTwapSymbolListRow[]): void {
    if (cexTwapSymbolListRowsEqual(this._rows, next)) return;
    this._rows = next;
    for (const listener of this._listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Ошибка слушателя cexTwapSymbolListStore', error);
      }
    }
  }
}

/** Список тикеров Aster TWAP. */
export const asterTwapSymbolListStore = new CexTwapSymbolListStore(asterTwapsStore, 'ASTER');

/** Список тикеров Binance TWAP. */
export const binanceTwapSymbolListStore = new CexTwapSymbolListStore(binanceTwapsStore, 'BINANCE');

export const bybitLinearTwapSymbolListStore = new CexTwapSymbolListStore(bybitLinearTwapsStore, 'BYBIT');
export const bybitSpotTwapSymbolListStore = new CexTwapSymbolListStore(bybitSpotTwapsStore, 'BYBIT_SPOT');
export const gateFuturesTwapSymbolListStore = new CexTwapSymbolListStore(gateFuturesTwapsStore, 'GATE');
export const gateSpotTwapSymbolListStore = new CexTwapSymbolListStore(gateSpotTwapsStore, 'GATE_SPOT');
export const bitgetFuturesTwapSymbolListStore = new CexTwapSymbolListStore(bitgetFuturesTwapsStore, 'BITGET');
export const bitgetSpotTwapSymbolListStore = new CexTwapSymbolListStore(bitgetSpotTwapsStore, 'BITGET_SPOT');
export const hyperliquidTwapSymbolListStore = new CexTwapSymbolListStore(hyperliquidTwapsStore, 'HYPERLIQUID');

/** Реестр list-сторов. */
export function cexTwapSymbolListStoreFor(exchange: TwapStatsExchange): CexTwapSymbolListStore {
  switch (exchange) {
    case 'BINANCE':
      return binanceTwapSymbolListStore;
    case 'BYBIT':
      return bybitLinearTwapSymbolListStore;
    case 'BYBIT_SPOT':
      return bybitSpotTwapSymbolListStore;
    case 'GATE':
      return gateFuturesTwapSymbolListStore;
    case 'GATE_SPOT':
      return gateSpotTwapSymbolListStore;
    case 'BITGET':
      return bitgetFuturesTwapSymbolListStore;
    case 'BITGET_SPOT':
      return bitgetSpotTwapSymbolListStore;
    case 'HYPERLIQUID':
      return hyperliquidTwapSymbolListStore;
    case 'ASTER':
    default:
      return asterTwapSymbolListStore;
  }
}
