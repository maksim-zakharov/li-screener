// @ts-nocheck
import type { Subscription } from 'rxjs';

import type {
  AlorServerIceLevel,
  AlorServerIceUpdate,
  AlorServerIcesSnapshot,
} from '../../api/private-ws/alor-moex.ws-client';
import type { CexScreenWsClient } from '../../api/public-ws/cex-screen.ws-client';
import {
  asterScreenWsClient,
  binanceScreenWsClient,
  bitgetFuturesScreenWsClient,
  bitgetSpotScreenWsClient,
  bybitLinearScreenWsClient,
  bybitSpotScreenWsClient,
  gateFuturesScreenWsClient,
  gateSpotScreenWsClient,
  hyperliquidScreenWsClient,
} from '../../api/public-ws/cex-screen.ws-client';
import { buildBaseURL } from '../../utils';
import {
  EMPTY_SERVER_ICES_STATE,
  mergeIceUpdate,
  type ServerIcesListener,
  type ServerIcesState,
} from './server-ices.store';
import { keepActiveServerIces } from './trim-server-twaps-retention';

const EMPTY_ITEMS: readonly AlorServerIceLevel[] = [];

/** Опции REST snapshot ice CEX. */
export interface FetchCexIcesOptions {
  /** Market (`linear` / `spot` / `futures`). */
  market?: string;
  /** Один или несколько bare-символов — query `symbol`. */
  symbols?: readonly string[];
}

/**
 * Нормализует список тикеров для query/фильтра.
 */
export function normalizeCexIceSymbols(symbols?: readonly string[] | null): string[] {
  if (!symbols?.length) return [];
  return [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))];
}

/**
 * REST snapshot ice CEX.
 * Без `symbols` — полный день; с `symbols` — только эти тикеры (`?symbol=BTCUSDT`).
 */
export async function fetchCexIces(
  path: string,
  marketOrOptions?: string | FetchCexIcesOptions,
): Promise<AlorServerIcesSnapshot> {
  const options: FetchCexIcesOptions =
    typeof marketOrOptions === 'string' ? { market: marketOrOptions } : (marketOrOptions ?? {});
  const params = new URLSearchParams();
  if (options.market?.trim()) {
    params.set('market', options.market.trim());
  }
  const symbols = normalizeCexIceSymbols(options.symbols);
  if (symbols.length > 0) {
    params.set('symbol', symbols.join(','));
  }
  const query = params.toString() ? `?${params.toString()}` : '';
  const response = await fetch(`${buildBaseURL('/crypto')}${path}/ices${query}`);
  if (!response.ok) {
    throw new Error(`CEX ice snapshot HTTP ${response.status}`);
  }
  const data = (await response.json()) as AlorServerIcesSnapshot;
  return {
    day: typeof data.day === 'string' ? data.day : '',
    items: Array.isArray(data.items) ? data.items : [],
  };
}

/**
 * Внешний стор ice для одного CEX screen.
 */
export class CexIcesStore {
  private _state: ServerIcesState = EMPTY_SERVER_ICES_STATE;
  private readonly _listeners = new Set<ServerIcesListener>();
  private _refCount = 0;
  private _wsSub: Subscription | null = null;
  private _fetchGeneration = 0;
  private _symbols: string[] = [];
  private _symbolsKey = '';

  constructor(
    private readonly _restPath: string,
    private readonly _ws: CexScreenWsClient,
    private readonly _market?: string,
  ) {}

  getSnapshot = (): ServerIcesState => this._state;

  subscribe = (listener: ServerIcesListener): (() => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  /**
   * Подписка. `symbols` — фильтр REST/WS (пустой = полный снимок).
   */
  acquire(symbols?: readonly string[]): void {
    this._refCount += 1;
    this._setSymbols(symbols);
    if (this._refCount === 1) {
      this._start();
      return;
    }
    void this._refetch();
  }

  /**
   * Смена тикера без release (выбранный символ на TWAP-странице).
   */
  setSymbols(symbols?: readonly string[]): void {
    if (this._refCount === 0) return;
    if (!this._setSymbols(symbols)) return;
    void this._refetch();
  }

  release(): void {
    this._refCount = Math.max(0, this._refCount - 1);
    if (this._refCount > 0) return;
    this._stop();
    this._symbols = [];
    this._symbolsKey = '';
    this._ws.setIceSymbols([]);
    this._replaceState(EMPTY_SERVER_ICES_STATE);
  }

  private _setSymbols(symbols?: readonly string[]): boolean {
    const next = normalizeCexIceSymbols(symbols);
    const key = next.join(',');
    if (key === this._symbolsKey) return false;
    this._symbols = next;
    this._symbolsKey = key;
    this._ws.setIceSymbols(next);
    return true;
  }

  private _start(): void {
    this._replaceState({ day: '', items: EMPTY_ITEMS, loading: true, error: null });
    void this._refetch();

    const subject = this._ws.subscribeIces();
    this._wsSub = subject.subscribe({
      next: (payload) => {
        if (this._refCount === 0) return;
        if ('symbol' in payload && typeof payload.symbol === 'string') {
          const symbol = payload.symbol.trim().toUpperCase();
          if (this._symbols.length > 0 && !this._symbols.includes(symbol)) {
            return;
          }
          this._replaceState({
            ...this._state,
            day: payload.day || this._state.day,
            items: mergeIceUpdate(this._state.items, payload as AlorServerIceUpdate),
            loading: false,
            error: null,
          });
          return;
        }
        const snap = payload as AlorServerIcesSnapshot;
        this._replaceState({
          day: snap.day,
          items: this._filterItems(Array.isArray(snap.items) ? snap.items : EMPTY_ITEMS),
          loading: false,
          error: null,
        });
      },
    });
  }

  private async _refetch(): Promise<void> {
    if (this._refCount === 0) return;
    const generation = ++this._fetchGeneration;
    this._replaceState({ ...this._state, loading: true, error: null });
    try {
      const snapshot = await fetchCexIces(this._restPath, {
        market: this._market,
        symbols: this._symbols.length > 0 ? this._symbols : undefined,
      });
      if (generation !== this._fetchGeneration || this._refCount === 0) return;
      this._replaceState({
        day: snapshot.day,
        items: this._filterItems(snapshot.items),
        loading: false,
        error: null,
      });
    } catch (err: unknown) {
      if (generation !== this._fetchGeneration || this._refCount === 0) return;
      this._replaceState({
        day: '',
        items: EMPTY_ITEMS,
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private _filterItems(items: readonly AlorServerIceLevel[]): AlorServerIceLevel[] {
    const active = keepActiveServerIces(items);
    if (this._symbols.length === 0) return active;
    const allowed = new Set(this._symbols);
    return active.filter((item) => allowed.has(String(item.symbol ?? '').trim().toUpperCase()));
  }

  private _stop(): void {
    this._fetchGeneration += 1;
    this._wsSub?.unsubscribe();
    this._wsSub = null;
    this._ws.unsubscribeIces();
  }

  private _replaceState(next: ServerIcesState): void {
    this._state = {
      ...next,
      items: keepActiveServerIces(next.items),
    };
    for (const listener of this._listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Ошибка слушателя CexIcesStore', error);
      }
    }
  }
}

export const asterIcesStore = new CexIcesStore('/aster', asterScreenWsClient);
export const binanceIcesStore = new CexIcesStore('/binance', binanceScreenWsClient);
export const bybitLinearIcesStore = new CexIcesStore('/bybit', bybitLinearScreenWsClient, 'linear');
export const bybitSpotIcesStore = new CexIcesStore('/bybit', bybitSpotScreenWsClient, 'spot');
export const gateFuturesIcesStore = new CexIcesStore('/gate', gateFuturesScreenWsClient, 'futures');
export const gateSpotIcesStore = new CexIcesStore('/gate', gateSpotScreenWsClient, 'spot');
export const bitgetFuturesIcesStore = new CexIcesStore('/bitget', bitgetFuturesScreenWsClient, 'futures');
export const bitgetSpotIcesStore = new CexIcesStore('/bitget', bitgetSpotScreenWsClient, 'spot');
export const hyperliquidIcesStore = new CexIcesStore('/hyperliquid', hyperliquidScreenWsClient);
