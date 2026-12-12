// @ts-nocheck
import type { AlorServerIceLevel } from '../../api/private-ws/alor-moex.ws-client';
import {
  type CryptoDensityVenue,
} from '../../components/TWChart/modules/chart-crypto-density-settings/chart-crypto-density-settings';
import { fetchCexIces } from './cex-ices.store';
import {
  EMPTY_SERVER_ICES_STATE,
  type ServerIcesListener,
  type ServerIcesState,
} from './server-ices.store';

/** Интервал поллинга истории плотностей. */
export const CRYPTO_CHART_DENSITY_POLL_MS = 15_000;

/** Запрос плотностей для одной ячейки графика. */
export interface CryptoChartDensityPollRequest {
  /** Тикер ячейки. */
  cellTicker: string;
  /** Bare-символ (BTCUSDT). */
  bareSymbol: string;
  /** Выбранные источники. */
  venues: readonly CryptoDensityVenue[];
  /** Мин. номинал USDT. */
  minNotionalUsdt: number;
}

const EMPTY_ITEMS: readonly AlorServerIceLevel[] = [];

interface VenueRestTarget {
  /** REST path `/aster`. */
  path: string;
  /** Market query. */
  market?: string;
}

/**
 * REST-цель для venue.
 */
export function cryptoDensityVenueRest(venue: CryptoDensityVenue): VenueRestTarget {
  switch (venue) {
    case 'BINANCE':
      return { path: '/binance' };
    case 'BYBIT':
      return { path: '/bybit', market: 'linear' };
    case 'BYBIT_SPOT':
      return { path: '/bybit', market: 'spot' };
    case 'GATE':
      return { path: '/gate', market: 'futures' };
    case 'GATE_SPOT':
      return { path: '/gate', market: 'spot' };
    case 'BITGET':
      return { path: '/bitget', market: 'futures' };
    case 'BITGET_SPOT':
      return { path: '/bitget', market: 'spot' };
    case 'HYPERLIQUID':
      return { path: '/hyperliquid' };
    case 'ASTER':
    default:
      return { path: '/aster' };
  }
}

/**
 * Ключ запроса для сравнения.
 */
export function cryptoDensityPollRequestsKey(requests: readonly CryptoChartDensityPollRequest[]): string {
  return requests
    .map((row) => `${row.bareSymbol}|${row.minNotionalUsdt}|${[...row.venues].sort().join(',')}`)
    .sort()
    .join(';');
}

/**
 * Поллинг REST `/ices` выбранных CEX для истории плотностей на крипто-графике.
 */
export class CryptoChartDensityPollStore {
  private _state: ServerIcesState = EMPTY_SERVER_ICES_STATE;
  private readonly _listeners = new Set<ServerIcesListener>();
  private _refCount = 0;
  private _requests: CryptoChartDensityPollRequest[] = [];
  private _requestsKey = '';
  private _timer: ReturnType<typeof setInterval> | null = null;
  private _fetchGeneration = 0;
  private _inFlight = false;

  getSnapshot = (): ServerIcesState => this._state;

  subscribe = (listener: ServerIcesListener): (() => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  /**
   * Подписка с актуальным списком запросов (символы + venues + порог).
   */
  acquire(requests: readonly CryptoChartDensityPollRequest[]): void {
    this._refCount += 1;
    this._setRequests(requests);
    if (this._refCount === 1) {
      this._start();
    } else {
      void this._pollOnce();
    }
  }

  /**
   * Обновляет запросы без смены refCount (смена тикера/настроек при уже активной подписке).
   */
  updateRequests(requests: readonly CryptoChartDensityPollRequest[]): void {
    if (this._refCount === 0) return;
    this._setRequests(requests);
    void this._pollOnce();
  }

  release(): void {
    this._refCount = Math.max(0, this._refCount - 1);
    if (this._refCount > 0) return;
    this._stop();
    this._requests = [];
    this._requestsKey = '';
    this._replaceState(EMPTY_SERVER_ICES_STATE);
  }

  private _setRequests(requests: readonly CryptoChartDensityPollRequest[]): void {
    const next = requests
      .filter((row) => row.bareSymbol && row.venues.length > 0)
      .map((row) => ({
        cellTicker: row.cellTicker,
        bareSymbol: row.bareSymbol.trim().toUpperCase(),
        venues: [...row.venues],
        minNotionalUsdt: Math.max(0, Math.floor(row.minNotionalUsdt)),
      }));
    const key = cryptoDensityPollRequestsKey(next);
    if (key === this._requestsKey) return;
    this._requests = next;
    this._requestsKey = key;
  }

  private _start(): void {
    this._replaceState({ day: '', items: EMPTY_ITEMS, loading: true, error: null });
    void this._pollOnce();
    this._timer = setInterval(() => {
      void this._pollOnce();
    }, CRYPTO_CHART_DENSITY_POLL_MS);
  }

  private _stop(): void {
    this._fetchGeneration += 1;
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
    this._inFlight = false;
  }

  private async _pollOnce(): Promise<void> {
    if (this._refCount === 0 || this._inFlight) return;
    const requests = this._requests;
    if (requests.length === 0) {
      this._replaceState({ day: '', items: EMPTY_ITEMS, loading: false, error: null });
      return;
    }
    const generation = ++this._fetchGeneration;
    this._inFlight = true;
    try {
      const venueSet = new Set<CryptoDensityVenue>();
      const symbolMin = new Map<string, number>();
      for (const request of requests) {
        for (const venue of request.venues) venueSet.add(venue);
        const prev = symbolMin.get(request.bareSymbol);
        if (prev == null || request.minNotionalUsdt < prev) {
          symbolMin.set(request.bareSymbol, request.minNotionalUsdt);
        }
      }
      const symbols = [...symbolMin.keys()];
      const snapshots = await Promise.all(
        [...venueSet].map(async (venue) => {
          const rest = cryptoDensityVenueRest(venue);
          try {
            const snapshot = await fetchCexIces(rest.path, {
              market: rest.market,
              /** Только нужные тикеры — полный /ices по всем символам дня слишком тяжёлый. */
              symbols,
            });
            return { venue, snapshot };
          } catch {
            return { venue, snapshot: { day: '', items: [] as AlorServerIceLevel[] } };
          }
        }),
      );
      if (generation !== this._fetchGeneration || this._refCount === 0) return;
      const merged: AlorServerIceLevel[] = [];
      const seen = new Set<string>();
      let day = '';
      for (const { venue, snapshot } of snapshots) {
        if (snapshot.day) day = snapshot.day;
        for (const item of snapshot.items) {
          const symbol = String(item.symbol ?? '')
            .trim()
            .toUpperCase();
          const minNotional = symbolMin.get(symbol);
          if (minNotional == null) continue;
          if (!(item.volume >= minNotional)) continue;
          const key = `${venue}|${symbol}|${item.side}|${item.price}|${item.appearedAtMs}`;
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push({ ...item, symbol, venue });
        }
      }
      this._replaceState({ day, items: merged, loading: false, error: null });
    } catch (err: unknown) {
      if (generation !== this._fetchGeneration || this._refCount === 0) return;
      this._replaceState({
        day: '',
        items: EMPTY_ITEMS,
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      this._inFlight = false;
    }
  }

  private _replaceState(next: ServerIcesState): void {
    this._state = next;
    for (const listener of this._listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Ошибка слушателя cryptoChartDensityPollStore', error);
      }
    }
  }
}

export const cryptoChartDensityPollStore = new CryptoChartDensityPollStore();
