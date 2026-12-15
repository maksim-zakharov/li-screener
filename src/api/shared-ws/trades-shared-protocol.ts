/**
 * Протокол Tab ↔ SharedWorker для ленты «Сделки» (alltrades + agg 200 мс).
 */
import type { AggregatedTradeRow } from '@/pages/TradesPage/aggregate-trades'

/** Имя SharedWorker (менять при несовместимых правках). */
export const TRADES_SHARED_WORKER_NAME = 'li-screener-trades-tape-v1'

/** Tab → Worker */
export type TradesSharedTabMessage =
  | {
      type: 'setAuth'
      /** Refresh token. */
      refreshToken: string
      /** Access token (опционально). */
      accessToken?: string | null
    }
  | { type: 'clearAuth' }
  | { type: 'goodbye' }
  | { type: 'ping' }
  | {
      type: 'subscribeTape'
      /** Id подписки вкладки. */
      subId: string
      /** Тикер MOEX. */
      symbol: string
    }
  | {
      type: 'unsubscribeTape'
      /** Id подписки вкладки. */
      subId: string
    }

/** Worker → Tab */
export type TradesSharedWorkerMessage =
  | { type: 'ready' }
  | {
      type: 'authUpdated'
      /** Новый accessToken. */
      accessToken: string
    }
  | {
      type: 'authError'
      /** Текст ошибки auth. */
      message: string
    }
  | {
      type: 'tapeStatus'
      /** Id подписки вкладки. */
      subId: string
      /** Идёт загрузка истории. */
      loading: boolean
      /** WS live. */
      live: boolean
      /** Текст ошибки (или null). */
      error: string | null
    }
  | {
      type: 'tapeSnapshot'
      /** Id подписки вкладки. */
      subId: string
      /** Полный снимок агрегатов (новые сверху). */
      rows: AggregatedTradeRow[]
    }
  | {
      type: 'tapeUpsert'
      /** Id подписки вкладки. */
      subId: string
      /** Изменённые/новые бакеты. */
      rows: AggregatedTradeRow[]
    }
  | {
      type: 'error'
      /** Общая ошибка worker. */
      message: string
      /** Id подписки (если есть). */
      subId?: string
    }
