/**
 * Tab ↔ SharedWorker bridge для Hyperliquid /info.
 * Без SW — локальная очередь с тем же rate-limit.
 */
import { resolveHyperliquidInfoUrl } from '@/api/hl-info-url'
import { createHlInfoQueue } from './hl-info-queue'
import {
  HL_SHARED_WORKER_NAME,
  type HlSharedTabMessage,
  type HlSharedWorkerMessage,
} from './hl-shared-protocol'

/** Включить SharedWorker (выкл. → только tab queue). */
const HL_USE_SHARED_WORKER = true

interface PendingRpc {
  resolve: (data: unknown) => void
  reject: (err: Error) => void
}

let worker: SharedWorker | null = null
let port: MessagePort | null = null
let ready = false
let nextRequestId = 1
const pendingOutbox: HlSharedTabMessage[] = []
const pendingRpc = new Map<string, PendingRpc>()
let initTried = false
let initFailed = false
let pageHideBound = false
let readyTimeoutId: ReturnType<typeof setTimeout> | null = null
const READY_TIMEOUT_MS = 4000

/** Fallback-очередь во вкладке (если SW недоступен). */
let tabQueue: ReturnType<typeof createHlInfoQueue> | null = null

function getTabQueue() {
  if (!tabQueue) {
    tabQueue = createHlInfoQueue({
      infoUrl: resolveHyperliquidInfoUrl(),
      minIntervalMs: 250,
      maxConcurrent: 1,
      cacheTtlMs: 2_000,
      candleCacheTtlMs: 800,
      maxRetries: 5,
    })
  }
  return tabQueue
}

function canUseSharedWorker(): boolean {
  if (!HL_USE_SHARED_WORKER) {
    return false
  }
  if (typeof window === 'undefined') {
    return false
  }
  if (typeof SharedWorker === 'undefined') {
    return false
  }
  return true
}

function notifyInitFailed(reason: string): void {
  if (initFailed) {
    return
  }
  initFailed = true
  console.warn('[HlShared]', reason)
  if (readyTimeoutId != null) {
    clearTimeout(readyTimeoutId)
    readyTimeoutId = null
  }
  for (const [, pending] of pendingRpc) {
    pending.reject(new Error(reason))
  }
  pendingRpc.clear()
}

function bindPageHideCleanup(): void {
  if (pageHideBound || typeof window === 'undefined') {
    return
  }
  pageHideBound = true
  window.addEventListener('pagehide', () => {
    if (!port) {
      return
    }
    try {
      port.postMessage({ type: 'goodbye' } satisfies HlSharedTabMessage)
    } catch {
      // ignore
    }
  })
}

function post(msg: HlSharedTabMessage): void {
  if (!port) {
    pendingOutbox.push(msg)
    return
  }
  if (!ready && msg.type !== 'configure' && msg.type !== 'ping') {
    pendingOutbox.push(msg)
    return
  }
  try {
    port.postMessage(msg)
  } catch (err) {
    notifyInitFailed(
      `HL SharedWorker postMessage failed: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

function flushOutbox(): void {
  if (!port || !ready) {
    return
  }
  while (pendingOutbox.length) {
    const msg = pendingOutbox.shift()
    if (!msg) {
      break
    }
    try {
      port.postMessage(msg)
    } catch (err) {
      notifyInitFailed(
        `HL SharedWorker flush outbox failed: ${err instanceof Error ? err.message : String(err)}`,
      )
      return
    }
  }
}

function handleWorkerMessage(msg: HlSharedWorkerMessage): void {
  switch (msg.type) {
    case 'ready':
      ready = true
      if (readyTimeoutId != null) {
        clearTimeout(readyTimeoutId)
        readyTimeoutId = null
      }
      post({ type: 'configure', infoUrl: resolveHyperliquidInfoUrl() })
      flushOutbox()
      return
    case 'rpcResult': {
      const pending = pendingRpc.get(msg.requestId)
      if (!pending) {
        return
      }
      pendingRpc.delete(msg.requestId)
      if (msg.ok) {
        pending.resolve(msg.data)
      } else {
        pending.reject(new Error(msg.error))
      }
      return
    }
    case 'error':
      console.warn('[HlShared]', msg.message)
      return
    default:
      return
  }
}

function ensureWorker(): boolean {
  if (initFailed) {
    return false
  }
  if (!canUseSharedWorker()) {
    initFailed = true
    return false
  }
  if (port && worker) {
    return true
  }
  if (initTried && !port) {
    initFailed = true
    return false
  }
  initTried = true
  try {
    worker = new SharedWorker(new URL('./hl.shared-worker.ts', import.meta.url), {
      type: 'module',
      name: HL_SHARED_WORKER_NAME,
    })
    port = worker.port
    port.onmessage = (ev: MessageEvent<HlSharedWorkerMessage>) => {
      handleWorkerMessage(ev.data)
    }
    port.onmessageerror = () => {
      notifyInitFailed('HL SharedWorker port messageerror')
    }
    worker.onerror = (ev) => {
      notifyInitFailed(`HL SharedWorker script error: ${ev?.message ?? 'unknown'}`)
    }
    port.start()
    bindPageHideCleanup()
    readyTimeoutId = setTimeout(() => {
      if (!ready) {
        notifyInitFailed(
          `HL SharedWorker не прислал ready за ${READY_TIMEOUT_MS}ms — fallback на вкладку`,
        )
      }
    }, READY_TIMEOUT_MS)
    return true
  } catch (err) {
    notifyInitFailed(
      `HL SharedWorker недоступен: ${err instanceof Error ? err.message : String(err)}`,
    )
    return false
  }
}

/**
 * POST /info через SharedWorker (или tab queue).
 */
export async function hlSharedPostInfo(body: unknown): Promise<unknown> {
  if (!ensureWorker() || initFailed) {
    return getTabQueue().postInfo(body)
  }

  const requestId = `r${nextRequestId++}`
  return new Promise<unknown>((resolve, reject) => {
    pendingRpc.set(requestId, { resolve, reject })
    post({ type: 'rpc', requestId, body })
  }).catch(async (error) => {
    // Если SW отвалился mid-flight — один раз через tab queue.
    if (initFailed) {
      return getTabQueue().postInfo(body)
    }
    throw error
  })
}

/** Прогрев SharedWorker при старте. */
export function warmHlSharedWorker(): void {
  if (!canUseSharedWorker()) {
    return
  }
  ensureWorker()
}

/** Доступен ли HL SharedWorker. */
export function isHlSharedEnabled(): boolean {
  return canUseSharedWorker() && !initFailed
}
