// @ts-nocheck
import type { Subscription } from 'rxjs';

import type {
  AlorServerSizeHit,
  AlorServerSizeUpdate,
  AlorServerTwapPattern,
  AlorServerTwapUpdate,
  AlorServerTwapsSnapshot,
} from '../../api/private-ws/alor-moex.ws-client';
import { binanceTwapWsClient } from '../../api/public-ws/binance-twap.ws-client';
import { buildBaseURL } from '../../utils';
import { mapCexTwapPatternsToNotionalDisplay } from './cex-twap-display';
import { mergeSizeUpdate } from './merge-server-sizes';
import { mergeTwapUpdate } from './merge-server-twaps';
import {
  EMPTY_SERVER_TWAPS_STATE,
  type ServerTwapsListener,
  type ServerTwapsState,
} from './server-twaps.store';
import { createStoreNotifyCoalescer } from './store-notify-coalesce';
import { trimServerSizes, trimServerTwapPatterns } from './trim-server-twaps-retention';

const EMPTY_ITEMS: readonly AlorServerTwapPattern[] = [];
const EMPTY_SIZES: readonly AlorServerSizeHit[] = [];
/** Поток sizes Binance очень частый — React не чаще этого интервала. */
const SIZE_NOTIFY_COALESCE_MS = 250;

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
 * Снимок TWAP + sizes Binance с crypto-signals-bot.
 */
export async function fetchBinanceTwaps(): Promise<AlorServerTwapsSnapshot> {
  const response = await fetch(`${buildBaseURL('/crypto')}/binance/twaps`);
  if (!response.ok) {
    throw new Error(`Binance TWAP snapshot HTTP ${response.status}`);
  }
  const data = (await response.json()) as AlorServerTwapsSnapshot;
  return {
    day: typeof data.day === 'string' ? data.day : '',
    items: mapCexTwapPatternsToNotionalDisplay(Array.isArray(data.items) ? data.items : []),
    sizes: Array.isArray(data.sizes) ? data.sizes : [],
  };
}

/**
 * Внешний стор TWAP/sizes Binance. Один REST+WS на всех потребителей.
 * Size-notify coalesce: state сразу, слушатели — пачками.
 */
class BinanceTwapsStore {
  private _state: ServerTwapsState = EMPTY_SERVER_TWAPS_STATE;
  private readonly _listeners = new Set<ServerTwapsListener>();
  private _refCount = 0;
  private _wsSub: Subscription | null = null;
  private _fetchGeneration = 0;
  private readonly _coalescer = createStoreNotifyCoalescer(() => this._emit(), SIZE_NOTIFY_COALESCE_MS);

  /** Текущий снимок. */
  getSnapshot = (): ServerTwapsState => this._state;

  /** Подписка на изменения снимка. */
  subscribe = (listener: ServerTwapsListener): (() => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  /** Включает REST+WS при первом потребителе. */
  acquire(): void {
    this._refCount += 1;
    if (this._refCount === 1) {
      this._start();
    }
  }

  /** Отключает REST+WS при последнем потребителе. */
  release(): void {
    this._refCount = Math.max(0, this._refCount - 1);
    if (this._refCount > 0) return;
    this._stop();
    this._replaceState(EMPTY_SERVER_TWAPS_STATE, false);
  }

  private _start(): void {
    const generation = ++this._fetchGeneration;
    this._replaceState(
      {
        day: '',
        items: EMPTY_ITEMS,
        sizes: EMPTY_SIZES,
        loading: true,
        error: null,
      },
      false,
    );
    void fetchBinanceTwaps()
      .then((snapshot) => {
        if (generation !== this._fetchGeneration || this._refCount === 0) return;
        this._replaceState(
          {
            day: snapshot.day,
            items: snapshot.items,
            sizes: snapshot.sizes ?? EMPTY_SIZES,
            loading: false,
            error: null,
          },
          false,
        );
      })
      .catch((err: unknown) => {
        if (generation !== this._fetchGeneration || this._refCount === 0) return;
        this._replaceState(
          {
            ...this._state,
            loading: false,
            error: err instanceof Error ? err.message : String(err),
          },
          false,
        );
      });
    this._wsSub = binanceTwapWsClient.subscribeTwaps().subscribe({
      next: (payload) => {
        if (this._refCount === 0) return;
        if (isSizeUpdate(payload)) {
          this._replaceState(
            {
              ...this._state,
              day: payload.day,
              sizes: mergeSizeUpdate([...this._state.sizes], payload),
            },
            true,
          );
          return;
        }
        if ('symbol' in payload && typeof (payload as AlorServerTwapUpdate).symbol === 'string') {
          const update = payload as AlorServerTwapUpdate;
          this._replaceState(
            {
              ...this._state,
              day: update.day,
              items: mergeTwapUpdate([...this._state.items], {
                ...update,
                items: mapCexTwapPatternsToNotionalDisplay(update.items ?? []),
              }),
            },
            false,
          );
          return;
        }
        const snapshot = payload as AlorServerTwapsSnapshot;
        this._replaceState(
          {
            ...this._state,
            day: snapshot.day,
            items: mapCexTwapPatternsToNotionalDisplay(snapshot.items ?? EMPTY_ITEMS),
            sizes: snapshot.sizes ?? EMPTY_SIZES,
          },
          false,
        );
      },
    });
  }

  private _stop(): void {
    this._fetchGeneration += 1;
    this._coalescer.cancel();
    if (this._wsSub) {
      this._wsSub.unsubscribe();
      this._wsSub = null;
    }
    try {
      binanceTwapWsClient.unsubscribeTwaps();
    } catch (error) {
      console.error('Ошибка отписки Binance TWAP WS', error);
    }
  }

  private _replaceState(next: ServerTwapsState, coalesce: boolean): void {
    this._state = {
      ...next,
      items: trimServerTwapPatterns(next.items),
      sizes: trimServerSizes(next.sizes),
    };
    if (coalesce) {
      this._coalescer.schedule();
      return;
    }
    this._coalescer.flushNow();
  }

  private _emit(): void {
    for (const listener of this._listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Ошибка слушателя binanceTwapsStore', error);
      }
    }
  }
}

/** Глобальный стор TWAP Binance. */
export const binanceTwapsStore = new BinanceTwapsStore();
