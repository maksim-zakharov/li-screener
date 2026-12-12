// @ts-nocheck
import type { Subscription } from 'rxjs';

import type { DataService } from '../../api/common/data.service';
import { fetchForexAlor } from '../../api/common/forex-alor-fetch';
import type {
  AlorServerIceLevel,
  AlorServerIceUpdate,
  AlorServerIcesSnapshot,
} from '../../api/private-ws/alor-moex.ws-client';
import { buildForexAlorGatewayBase } from '../../utils';
import {
  resolveWantedScreenSymbols,
  screenSymbolInterestKey,
  screenSymbolsEqual,
} from './screen-symbol-interest';

/** Снимок серверных ice для UI. */
export interface ServerIcesState {
  /** День MSK */
  day: string;
  /** Ice за день (active + finished) */
  items: readonly AlorServerIceLevel[];
  /** Идёт первая REST-загрузка */
  loading: boolean;
  /** Ошибка REST/подписки */
  error: string | null;
}

const EMPTY_ITEMS: readonly AlorServerIceLevel[] = [];

/** Стабильный пустой снимок (для useSyncExternalStore при disabled). */
export const EMPTY_SERVER_ICES_STATE: ServerIcesState = {
  day: '',
  items: EMPTY_ITEMS,
  loading: false,
  error: null,
};

/** Колбэк слушателя внешнего стора. */
export type ServerIcesListener = () => void;

/**
 * Снимок ice с alor-server.
 * @param symbols — опциональный фильтр (?symbol=); пусто = весь день.
 */
export async function fetchAlorServerIces(
  symbols?: readonly string[] | null,
): Promise<AlorServerIcesSnapshot> {
  const params = new URLSearchParams();
  const key = screenSymbolInterestKey(symbols);
  if (key !== '*') {
    params.set('symbol', key);
  }
  const query = params.toString();
  const url = `${buildForexAlorGatewayBase()}/alor/ices${query ? `?${query}` : ''}`;
  const response = await fetchForexAlor(url);
  if (!response.ok) {
    throw new Error(`Ice snapshot HTTP ${response.status}`);
  }
  const data = (await response.json()) as AlorServerIcesSnapshot;
  return {
    day: typeof data.day === 'string' ? data.day : '',
    items: Array.isArray(data.items) ? data.items : [],
  };
}

/**
 * Ключ эпизода ice (один отрезок на графике).
 */
export function serverIceEpisodeKey(
  item: Pick<AlorServerIceLevel, 'symbol' | 'side' | 'price' | 'appearedAtMs'>,
): string {
  return `${item.symbol}|${item.side}|${item.price}|${item.appearedAtMs}`;
}

/**
 * Мержит обновление по символу в полный список (active + finished за день).
 *
 * База — прежние эпизоды символа; кадр update перекрывает по ключу
 * symbol|side|price|appearedAt. Так пустой/урезанный ice_update после
 * проедания не стирает уже нарисованную линию (типичная гонка/баг payload).
 * Полный день сбрасывается через snapshot `ices`, не через merge.
 */
export function mergeIceUpdate(
  prev: readonly AlorServerIceLevel[],
  update: AlorServerIceUpdate,
): AlorServerIceLevel[] {
  const others = prev.filter((item) => item.symbol !== update.symbol);
  const byKey = new Map<string, AlorServerIceLevel>();

  for (const item of prev) {
    if (item.symbol !== update.symbol) continue;
    byKey.set(serverIceEpisodeKey(item), item);
  }

  for (const item of update.items) {
    byKey.set(serverIceEpisodeKey(item), item);
  }

  return [...others, ...byKey.values()];
}

/**
 * Внешний стор серверных ice (без React/zustand).
 * Один REST+WS на всех потребителей через refCount + union интересов по тикерам.
 */
class ServerIcesStore {
  private _state: ServerIcesState = EMPTY_SERVER_ICES_STATE;
  private readonly _listeners = new Set<ServerIcesListener>();
  private _refCount = 0;
  private readonly _interestCounts = new Map<string, number>();
  private _dataService: DataService | null = null;
  private _wsSub: Subscription | null = null;
  private _fetchGeneration = 0;
  /** Текущий фильтр на WS: null = все тикеры. */
  private _activeSymbols: string[] | null = null;

  /** Текущий снимок. */
  getSnapshot = (): ServerIcesState => this._state;

  /** Подписка на изменения снимка. */
  subscribe = (listener: ServerIcesListener): (() => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  /**
   * Включает REST+WS при первом потребителе.
   * @param symbols — тикеры (пустой/omit = весь экран IceSymbols).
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
    this._replaceState(EMPTY_SERVER_ICES_STATE);
  }

  /** Для тестов: текущий refCount. */
  getRefCountForTests(): number {
    return this._refCount;
  }

  /** Для тестов: активный фильтр WS (null = все). */
  getActiveSymbolsForTests(): string[] | null {
    return this._activeSymbols;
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

    void fetchAlorServerIces(wanted)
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
    client.setIceSymbols(wanted ?? []);
    const subject = client.subscribeIces();
    this._wsSub = subject.subscribe({
      next: (payload) => {
        if (this._refCount === 0) {
          return;
        }
        if ('symbol' in payload && typeof payload.symbol === 'string') {
          const update = payload as AlorServerIceUpdate;
          this._replaceState({
            ...this._state,
            day: update.day,
            items: mergeIceUpdate(this._state.items, update),
          });
          return;
        }
        const snapshot = payload as AlorServerIcesSnapshot;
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
        client.unsubscribeIces();
        client.setIceSymbols([]);
      } catch (error) {
        console.error('Ошибка отписки ice WS', error);
      }
    }
  }

  private _replaceState(next: ServerIcesState): void {
    this._state = next;
    for (const listener of this._listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Ошибка слушателя serverIcesStore', error);
      }
    }
  }
}

/** Глобальный внешний стор серверных ice. */
export const serverIcesStore = new ServerIcesStore();
