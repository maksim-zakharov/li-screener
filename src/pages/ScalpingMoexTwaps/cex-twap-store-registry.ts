// @ts-nocheck
import { asterTwapsStore } from './aster-twaps.store';
import { binanceTwapsStore } from './binance-twaps.store';
import {
  bitgetFuturesTwapsStore,
  bitgetSpotTwapsStore,
  bybitLinearTwapsStore,
  bybitSpotTwapsStore,
  gateFuturesTwapsStore,
  gateSpotTwapsStore,
  hyperliquidTwapsStore,
  type CexTwapsStore,
} from './cex-twaps-store-factory';
import type { TwapStatsExchange } from './futures-day-stats';
import type { ServerTwapsState } from './server-twaps.store';

/** Стор TWAP с acquire/release/subscribe (Aster/Binance/Bybit/Gate/Bitget). */
export type CexTwapsStoreLike = {
  acquire: () => void;
  release: () => void;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => ServerTwapsState;
};

/** Реестр сторов по бирже. */
export function cexTwapsStoreFor(exchange: TwapStatsExchange): CexTwapsStoreLike {
  switch (exchange) {
    case 'BINANCE':
      return binanceTwapsStore;
    case 'BYBIT':
      return bybitLinearTwapsStore;
    case 'BYBIT_SPOT':
      return bybitSpotTwapsStore;
    case 'GATE':
      return gateFuturesTwapsStore;
    case 'GATE_SPOT':
      return gateSpotTwapsStore;
    case 'BITGET':
      return bitgetFuturesTwapsStore;
    case 'BITGET_SPOT':
      return bitgetSpotTwapsStore;
    case 'HYPERLIQUID':
      return hyperliquidTwapsStore;
    case 'ASTER':
    default:
      return asterTwapsStore;
  }
}

export type { CexTwapsStore };
