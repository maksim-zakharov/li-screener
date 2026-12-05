/**
 * Протокол Tab ↔ SharedWorker для Hyperliquid POST /info.
 */

/** Имя SharedWorker (менять при несовместимых правках). */
export const HL_SHARED_WORKER_NAME = 'li-screener-hl-info-v1'

/** Tab → Worker */
export type HlSharedTabMessage =
  | { type: 'ping' }
  | { type: 'goodbye' }
  | {
      type: 'configure'
      /** URL POST /info (proxy в DEV или public). */
      infoUrl: string
    }
  | {
      type: 'rpc'
      /** Id запроса. */
      requestId: string
      /** Тело POST /info. */
      body: unknown
    }

/** Worker → Tab */
export type HlSharedWorkerMessage =
  | { type: 'ready' }
  | {
      type: 'rpcResult'
      requestId: string
      ok: true
      /** JSON-ответ /info. */
      data: unknown
    }
  | {
      type: 'rpcResult'
      requestId: string
      ok: false
      error: string
    }
  | {
      type: 'error'
      message: string
    }
