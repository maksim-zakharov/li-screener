/**
 * Tab ↔ SharedWorker bridge для ленты «Сделки».
 * Без SW / при ошибке init — caller использует tab-fallback.
 */
import { getAlorRefreshToken } from '@/api/alor-client'
import type { AggregatedTradeRow } from '@/pages/TradesPage/aggregate-trades'
import {
  TRADES_SHARED_WORKER_NAME,
  type TradesSharedTabMessage,
  type TradesSharedWorkerMessage,
} from './trades-shared-protocol'

/** Включить SharedWorker для ленты сделок. */
const TRADES_USE_SHARED_WORKER = true

/** Колбэки подписки на ленту. */
export interface TradesTapeSubscriptionHandlers {
  /** Полный снимок агрегатов. */
  onSnapshot: (rows: AggregatedTradeRow[]) => void
  /** Изменённые бакеты. */
  onUpsert: (rows: AggregatedTradeRow[]) => void
  /** Статус loading/live/error. */
  onStatus: (status: { loading: boolean; live: boolean; error: string | null }) => void
}

interface PendingSub {
  handlers: TradesTapeSubscriptionHandlers
}

let worker: SharedWorker | null = null
let port: MessagePort | null = null
let ready = false
let nextSubId = 1
const pendingOutbox: TradesSharedTabMessage[] = []
const pendingSubs = new Map<string, PendingSub>()
let initTried = false
let initFailed = false
let pageHideBound = false
let readyTimeoutId: ReturnType<typeof setTimeout> | null = null
const READY_TIMEOUT_MS = 4000

function canUseSharedWorker(): boolean {
  if (!TRADES_USE_SHARED_WORKER) return false
  if (typeof window === 'undefined') return false
  if (typeof SharedWorker === 'undefined') return false
  return true
}

/** Доступен ли Trades SharedWorker. */
export function isTradesSharedEnabled(): boolean {
  return canUseSharedWorker() && !initFailed && ready
}

/** Можно ли пробовать SW (ещё не упал). */
export function canTryTradesSharedWorker(): boolean {
  return canUseSharedWorker() && !initFailed
}

function notifyInitFailed(reason: string): void {
  if (initFailed) return
  initFailed = true
  console.warn('[TradesShared]', reason)
  if (readyTimeoutId != null) {
    clearTimeout(readyTimeoutId)
    readyTimeoutId = null
  }
  for (const [, sub] of pendingSubs) {
    sub.handlers.onStatus({ loading: false, live: false, error: reason })
  }
}

function bindPageHideCleanup(): void {
  if (pageHideBound || typeof window === 'undefined') return
  pageHideBound = true
  window.addEventListener('pagehide', () => {
    if (!port) return
    try {
      port.postMessage({ type: 'goodbye' } satisfies TradesSharedTabMessage)
    } catch {
      // ignore
    }
  })
}

function post(msg: TradesSharedTabMessage): void {
  if (!port) {
    pendingOutbox.push(msg)
    return
  }
  if (!ready && msg.type !== 'setAuth' && msg.type !== 'clearAuth' && msg.type !== 'ping') {
    pendingOutbox.push(msg)
    return
  }
  try {
    port.postMessage(msg)
  } catch (err) {
    notifyInitFailed(
      `Trades SharedWorker postMessage failed: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

function flushOutbox(): void {
  if (!port || !ready) return
  while (pendingOutbox.length) {
    const msg = pendingOutbox.shift()
    if (!msg) break
    try {
      port.postMessage(msg)
    } catch (err) {
      notifyInitFailed(
        `Trades SharedWorker flush outbox failed: ${err instanceof Error ? err.message : String(err)}`,
      )
      return
    }
  }
}

function syncAuthFromStorage(): void {
  const refresh = getAlorRefreshToken()
  if (!refresh) {
    post({ type: 'clearAuth' })
    return
  }
  const access = localStorage.getItem('accessToken')?.trim() || null
  post({ type: 'setAuth', refreshToken: refresh, accessToken: access })
}

function handleWorkerMessage(msg: TradesSharedWorkerMessage): void {
  switch (msg.type) {
    case 'ready':
      ready = true
      if (readyTimeoutId != null) {
        clearTimeout(readyTimeoutId)
        readyTimeoutId = null
      }
      syncAuthFromStorage()
      flushOutbox()
      return
    case 'authUpdated': {
      const access = msg.accessToken?.trim()
      if (access) {
        localStorage.setItem('accessToken', access)
        window.dispatchEvent(
          new CustomEvent('alor-access-token-updated', { detail: { accessToken: access } }),
        )
      }
      return
    }
    case 'authError':
      console.warn('[TradesShared] auth:', msg.message)
      return
    case 'tapeStatus': {
      const sub = pendingSubs.get(msg.subId)
      if (!sub) return
      sub.handlers.onStatus({
        loading: msg.loading,
        live: msg.live,
        error: msg.error,
      })
      return
    }
    case 'tapeSnapshot': {
      const sub = pendingSubs.get(msg.subId)
      if (!sub) return
      sub.handlers.onSnapshot(msg.rows)
      return
    }
    case 'tapeUpsert': {
      const sub = pendingSubs.get(msg.subId)
      if (!sub) return
      sub.handlers.onUpsert(msg.rows)
      return
    }
    case 'error': {
      if (msg.subId) {
        const sub = pendingSubs.get(msg.subId)
        sub?.handlers.onStatus({ loading: false, live: false, error: msg.message })
      } else {
        console.warn('[TradesShared]', msg.message)
      }
      return
    }
    default:
      return
  }
}

function ensureWorker(): boolean {
  if (initFailed) return false
  if (!canUseSharedWorker()) {
    initFailed = true
    return false
  }
  if (port && worker) return true
  if (initTried && !port) {
    initFailed = true
    return false
  }
  initTried = true
  try {
    worker = new SharedWorker(new URL('./trades.shared-worker.ts', import.meta.url), {
      type: 'module',
      name: TRADES_SHARED_WORKER_NAME,
    })
    port = worker.port
    port.onmessage = (ev: MessageEvent<TradesSharedWorkerMessage>) => {
      handleWorkerMessage(ev.data)
    }
    port.onmessageerror = () => {
      notifyInitFailed('Trades SharedWorker port messageerror')
    }
    worker.onerror = (ev) => {
      notifyInitFailed(`Trades SharedWorker script error: ${ev?.message ?? 'unknown'}`)
    }
    port.start()
    bindPageHideCleanup()
    readyTimeoutId = setTimeout(() => {
      if (!ready) {
        notifyInitFailed(
          `Trades SharedWorker не прислал ready за ${READY_TIMEOUT_MS}ms — fallback на вкладку`,
        )
      }
    }, READY_TIMEOUT_MS)
    return true
  } catch (err) {
    notifyInitFailed(
      `Trades SharedWorker недоступен: ${err instanceof Error ? err.message : String(err)}`,
    )
    return false
  }
}

/**
 * Прогрев SharedWorker (опционально).
 */
export function warmTradesSharedWorker(): void {
  if (!canUseSharedWorker()) return
  ensureWorker()
}

/**
 * Подписка на агрегированную ленту через SharedWorker.
 * Возвращает `null`, если SW недоступен — caller должен использовать tab-fallback.
 */
export function subscribeTradesTapeShared(
  symbol: string,
  handlers: TradesTapeSubscriptionHandlers,
): (() => void) | null {
  const ticker = symbol.trim()
  if (!ticker) return null
  if (!ensureWorker() || initFailed) return null

  const subId = `t${nextSubId++}`
  pendingSubs.set(subId, { handlers })
  syncAuthFromStorage()
  post({ type: 'subscribeTape', subId, symbol: ticker })

  return () => {
    pendingSubs.delete(subId)
    post({ type: 'unsubscribeTape', subId })
  }
}

/**
 * Ждёт ready SharedWorker (или fail) — для хука перед выбором пути.
 */
export function waitTradesSharedReady(timeoutMs = READY_TIMEOUT_MS): Promise<boolean> {
  if (!canUseSharedWorker()) return Promise.resolve(false)
  if (initFailed) return Promise.resolve(false)
  if (ready && port) return Promise.resolve(true)
  if (!ensureWorker()) return Promise.resolve(false)
  if (ready) return Promise.resolve(true)

  return new Promise((resolve) => {
    const started = Date.now()
    const tick = () => {
      if (ready && !initFailed) {
        resolve(true)
        return
      }
      if (initFailed || Date.now() - started >= timeoutMs) {
        resolve(false)
        return
      }
      setTimeout(tick, 50)
    }
    tick()
  })
}
