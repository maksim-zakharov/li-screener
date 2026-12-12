// @ts-nocheck
import type { Subscription } from 'rxjs';

import type { DataService } from '../../api/common/data.service';
import { fetchForexAlor } from '../../api/common/forex-alor-fetch';
import type {
  AlorServerDensityZone,
  AlorServerDensityZoneUpdate,
  AlorServerDensityZonesSnapshot,
} from '../../api/private-ws/alor-moex.ws-client';
import { buildForexAlorGatewayBase } from '../../utils';
import {
  resolveWantedScreenSymbols,
  screenSymbolInterestKey,
  screenSymbolsEqual,
} from './screen-symbol-interest';

/** Снимок серверных групп плотностей для UI. */
export interface ServerDensityZonesState {
  /** День MSK */
  day: string;
  /** Зоны за день (active + finished) */
  items: readonly AlorServerDensityZone[];
  /** Идёт первая REST-загрузка */
  loading: boolean;
  /** Ошибка REST/подписки */
  error: string | null;
}

const EMPTY_ITEMS: readonly AlorServerDensityZone[] = [];

/** Стабильный пустой снимок. */
export const EMPTY_SERVER_DENSITY_ZONES_STATE: ServerDensityZonesState = {
  day: '',
  items: EMPTY_ITEMS,
  loading: false,
  error: null,
};

/** Колбэк слушателя внешнего стора. */
export type ServerDensityZonesListener = () => void;

/**
 * Снимок групп плотностей с alor-server.
 */
export async function fetchAlorServerDensityZones(
  symbols?: readonly string[] | null,
): Promise<AlorServerDensityZonesSnapshot> {
  const params = new URLSearchParams();
  const key = screenSymbolInterestKey(symbols);
  if (key !== '*') {
    params.set('symbol', key);
  }
  const query = params.toString();
  const url = `${buildForexAlorGatewayBase()}/alor/density-zones${query ? `?${query}` : ''}`;
  const response = await fetchForexAlor(url);
  if (!response.ok) {
    throw new Error(`Density zones snapshot HTTP ${response.status}`);
  }
  const data = (await response.json()) as AlorServerDensityZonesSnapshot;
  return {
    day: typeof data.day === 'string' ? data.day : '',
    items: Array.isArray(data.items) ? data.items : [],
  };
}

/**
 * Ключ эпизода зоны (один прямоугольник на графике).
 */
export function serverDensityZoneEpisodeKey(
  item: Pick<
    AlorServerDensityZone,
    'symbol' | 'side' | 'minPrice' | 'maxPrice' | 'appearedAtMs'
  >,
): string {
  return `${item.symbol}|${item.side}|${item.minPrice}|${item.maxPrice}|${item.appearedAtMs}`;
}

/**
 * Мержит обновление по символу в полный список (active + finished за день).
 */
export function mergeDensityZoneUpdate(
  prev: readonly AlorServerDensityZone[],
  update: AlorServerDensityZoneUpdate,
): AlorServerDensityZone[] {
  const others = prev.filter((item) => item.symbol !== update.symbol);
  const byKey = new Map<string, AlorServerDensityZone>();

  for (const item of prev) {
    if (item.symbol !== update.symbol) continue;
    byKey.set(serverDensityZoneEpisodeKey(item), item);
  }

  for (const item of update.items) {
    byKey.set(serverDensityZoneEpisodeKey(item), item);
  }

  return [...others, ...byKey.values()];
}

/**
 * Внешний стор серверных групп плотностей (без React/zustand).
 */
class ServerDensityZonesStore {
  private _state: ServerDensityZonesState = EMPTY_SERVER_DENSITY_ZONES_STATE;
  private readonly _listeners = new Set<ServerDensityZonesListener>();
  private _refCount = 0;
  private readonly _interestCounts = new Map<string, number>();
  private _dataService: DataService | null = null;
  private _wsSub: Subscription | null = null;
  private _fetchGeneration = 0;
  private _activeSymbols: string[] | null = null;

  /** Текущий снимок. */
  getSnapshot = (): ServerDensityZonesState => this._state;

  /** Подписка на изменения снимка. */
  subscribe = (listener: ServerDensityZonesListener): (() => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  /**
   * Включает REST+WS при первом потребителе.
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
    this._replaceState(EMPTY_SERVER_DENSITY_ZONES_STATE);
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
      loading: true,
      error: null,
    });

    void fetchAlorServerDensityZones(wanted)
      .then((snapshot) => {
        if (generation !== this._fetchGeneration || this._refCount === 0) {
          return;
        }
        this._replaceState({
          day: snapshot.day,
          items: snapshot.items,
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
    client.setDensityZoneSymbols(wanted ?? []);
    const subject = client.subscribeDensityZones();
    this._wsSub = subject.subscribe({
      next: (payload) => {
        if (this._refCount === 0) {
          return;
        }
        if ('symbol' in payload && typeof payload.symbol === 'string') {
          const update = payload as AlorServerDensityZoneUpdate;
          this._replaceState({
            ...this._state,
            day: update.day,
            items: mergeDensityZoneUpdate(this._state.items, update),
          });
          return;
        }
        const snapshot = payload as AlorServerDensityZonesSnapshot;
        this._replaceState({
          ...this._state,
          day: snapshot.day,
          items: snapshot.items ?? EMPTY_ITEMS,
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
        client.unsubscribeDensityZones();
        client.setDensityZoneSymbols([]);
      } catch (error) {
        console.error('Ошибка отписки density zones WS', error);
      }
    }
  }

  private _replaceState(next: ServerDensityZonesState): void {
    this._state = next;
    for (const listener of this._listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Ошибка слушателя serverDensityZonesStore', error);
      }
    }
  }
}

/** Глобальный внешний стор серверных групп плотностей. */
export const serverDensityZonesStore = new ServerDensityZonesStore();
