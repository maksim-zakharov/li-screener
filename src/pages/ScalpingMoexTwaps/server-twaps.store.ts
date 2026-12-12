// @ts-nocheck
import type { Subscription } from 'rxjs';

import type { DataService } from '../../api/common/data.service';
import { fetchForexAlor } from '../../api/common/forex-alor-fetch';
import type {
  AlorServerSizeHit,
  AlorServerSizeUpdate,
  AlorServerTwapPattern,
  AlorServerTwapUpdate,
  AlorServerTwapsSnapshot,
} from '../../api/private-ws/alor-moex.ws-client';
import { buildForexAlorGatewayBase } from '../../utils';
import { mergeSizeUpdate } from './merge-server-sizes';
import { mergeTwapUpdate } from './merge-server-twaps';
import {
  resolveWantedScreenSymbols,
  screenSymbolInterestKey,
  screenSymbolsEqual,
} from './screen-symbol-interest';

/** Снимок серверных TWAP + sizes для UI. */
export interface ServerTwapsState {
  /** День MSK */
  day: string;
  /** Паттерны TWAP */
  items: readonly AlorServerTwapPattern[];
  /** Крупные объёмы */
  sizes: readonly AlorServerSizeHit[];
  /** Идёт первая REST-загрузка */
  loading: boolean;
  /** Ошибка REST/подписки */
  error: string | null;
}

const EMPTY_ITEMS: readonly AlorServerTwapPattern[] = [];
const EMPTY_SIZES: readonly AlorServerSizeHit[] = [];

/** Стабильный пустой снимок (для useSyncExternalStore при disabled). */
export const EMPTY_SERVER_TWAPS_STATE: ServerTwapsState = {
  day: '',
  items: EMPTY_ITEMS,
  sizes: EMPTY_SIZES,
  loading: false,
  error: null,
};

/** Колбэк слушателя внешнего стора. */
export type ServerTwapsListener = () => void;

/**
 * Инкремент sizes (есть timeMs + qty), а не замена TWAP.
 */
function isSizeUpdate(
  payload: AlorServerTwapsSnapshot | AlorServerTwapUpdate | AlorServerSizeUpdate,
): payload is AlorServerSizeUpdate {
  if (!('symbol' in payload) || typeof payload.symbol !== 'string') return false;
  if (!Array.isArray(payload.items) || payload.items.length === 0) return false;
  const first = payload.items[0] as unknown as Record<string, unknown>;
  return typeof first.timeMs === 'number' && typeof first.qty === 'number';
}

/**
 * Загружает снимок TWAP + sizes с alor-server.
 */
export async function fetchAlorServerTwaps(
  symbols?: readonly string[] | null,
): Promise<AlorServerTwapsSnapshot> {
  const params = new URLSearchParams();
  const key = screenSymbolInterestKey(symbols);
  if (key !== '*') {
    params.set('symbol', key);
  }
  const query = params.toString();
  const url = `${buildForexAlorGatewayBase()}/alor/twaps${query ? `?${query}` : ''}`;
  const response = await fetchForexAlor(url);
  if (!response.ok) {
    throw new Error(`TWAP snapshot HTTP ${response.status}`);
  }
  const data = (await response.json()) as AlorServerTwapsSnapshot;
  return {
    day: typeof data.day === 'string' ? data.day : '',
    items: Array.isArray(data.items) ? data.items : [],
    sizes: Array.isArray(data.sizes) ? data.sizes : [],
  };
}

/**
 * Внешний стор серверных TWAP/sizes (без React/zustand).
 * Один REST+WS на всех потребителей через refCount + union интересов.
 */
class ServerTwapsStore {
  private _state: ServerTwapsState = EMPTY_SERVER_TWAPS_STATE;
  private readonly _listeners = new Set<ServerTwapsListener>();
  private _refCount = 0;
  private readonly _interestCounts = new Map<string, number>();
  private _dataService: DataService | null = null;
  private _wsSub: Subscription | null = null;
  private _fetchGeneration = 0;
  private _activeSymbols: string[] | null = null;

  /** Текущий снимок (референс стабилен, пока данные не менялись). */
  getSnapshot = (): ServerTwapsState => this._state;

  /** Подписка на изменения снимка. */
  subscribe = (listener: ServerTwapsListener): (() => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  /**
   * Включает REST+WS при первом потребителе.
   * @param symbols — тикеры (пустой/omit = весь экран).
   */
  acquire(dataService: DataService, symbols?: readonly string[] | null): void {
    const key = screenSymbolInterestKey(symbols);
    this._interestCounts.set(key, (this._interestCounts.get(key) ?? 0) + 1);
    this._refCount += 1;
    if (this._refCount === 1) {
      this._dataService = dataService;
      this._start(dataService);
      return;
    }
    if (this._dataService !== dataService) {
      this._stop();
      this._dataService = dataService;
      this._start(dataService);
      return;
    }
    this._reconcileSubscription();
  }

  /**
   * Отключает REST+WS при последнем потребителе.
   * @param symbols — тот же фильтр, что в acquire.
   */
  release(symbols?: readonly string[] | null): void {
    const key = screenSymbolInterestKey(symbols);
    const prev = this._interestCounts.get(key) ?? 0;
    if (prev <= 1) {
      this._interestCounts.delete(key);
    } else {
      this._interestCounts.set(key, prev - 1);
    }
    this._refCount = Math.max(0, this._refCount - 1);
    if (this._refCount > 0) {
      this._reconcileSubscription();
      return;
    }
    this._stop();
    this._dataService = null;
    this._activeSymbols = null;
    this._replaceState(EMPTY_SERVER_TWAPS_STATE);
  }

  /** Для тестов: текущий refCount. */
  getRefCountForTests(): number {
    return this._refCount;
  }

  private _reconcileSubscription(): void {
    if (!this._dataService || this._refCount === 0) {
      return;
    }
    const wanted = resolveWantedScreenSymbols(this._interestCounts);
    if (screenSymbolsEqual(wanted, this._activeSymbols)) {
      return;
    }
    this._stop();
    this._start(this._dataService);
  }

  private _start(dataService: DataService): void {
    const wanted = resolveWantedScreenSymbols(this._interestCounts);
    this._activeSymbols = wanted === null ? null : [...wanted];
    const generation = ++this._fetchGeneration;
    this._replaceState({
      day: '',
      items: EMPTY_ITEMS,
      sizes: EMPTY_SIZES,
      loading: true,
      error: null,
    });

    void fetchAlorServerTwaps(wanted)
      .then((snapshot) => {
        if (generation !== this._fetchGeneration || this._refCount === 0) {
          return;
        }
        this._replaceState({
          day: snapshot.day,
          items: snapshot.items,
          sizes: snapshot.sizes ?? EMPTY_SIZES,
          loading: false,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (generation !== this._fetchGeneration || this._refCount === 0) {
          return;
        }
        this._replaceState({
          ...this._state,
          loading: false,
          error: err instanceof Error ? err.message : String(err),
        });
      });

    const client = dataService.getAlorMoexScreenWsClient();
    client.setTwapSymbols(wanted ?? []);
    const subject = client.subscribeTwaps();
    this._wsSub = subject.subscribe({
      next: (payload) => {
        if (this._refCount === 0) {
          return;
        }
        if (isSizeUpdate(payload)) {
          this._replaceState({
            ...this._state,
            day: payload.day,
            sizes: mergeSizeUpdate([...this._state.sizes], payload),
          });
          return;
        }
        if ('symbol' in payload && typeof (payload as AlorServerTwapUpdate).symbol === 'string') {
          const update = payload as AlorServerTwapUpdate;
          this._replaceState({
            ...this._state,
            day: update.day,
            items: mergeTwapUpdate([...this._state.items], update),
          });
          return;
        }
        const snapshot = payload as AlorServerTwapsSnapshot;
        this._replaceState({
          ...this._state,
          day: snapshot.day,
          items: snapshot.items ?? EMPTY_ITEMS,
          sizes: snapshot.sizes ?? EMPTY_SIZES,
        });
      },
    });
  }

  private _stop(): void {
    this._fetchGeneration += 1;
    if (this._wsSub) {
      this._wsSub.unsubscribe();
      this._wsSub = null;
    }
    if (this._dataService) {
      try {
        const client = this._dataService.getAlorMoexScreenWsClient();
        client.unsubscribeTwaps();
        client.setTwapSymbols([]);
      } catch (error) {
        console.error('Ошибка отписки TWAP WS', error);
      }
    }
  }

  private _replaceState(next: ServerTwapsState): void {
    this._state = next;
    for (const listener of this._listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Ошибка слушателя serverTwapsStore', error);
      }
    }
  }
}

/** Глобальный внешний стор серверных TWAP. */
export const serverTwapsStore = new ServerTwapsStore();
