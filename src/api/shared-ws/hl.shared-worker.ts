/**
 * SharedWorker: единая очередь Hyperliquid /info на все вкладки.
 */
/// <reference lib="webworker" />
import { createHlInfoQueue } from './hl-info-queue'
import {
  type HlSharedTabMessage,
  type HlSharedWorkerMessage,
} from './hl-shared-protocol'

declare const self: SharedWorkerGlobalScope

const HL_INFO_PUBLIC = 'https://api.hyperliquid.xyz/info'

const queue = createHlInfoQueue({
  infoUrl: HL_INFO_PUBLIC,
  minIntervalMs: 250,
  maxConcurrent: 1,
  cacheTtlMs: 2_000,
  candleCacheTtlMs: 800,
  maxRetries: 5,
})

interface PortState {
  /** Id порта */
  id: string
  /** MessagePort вкладки */
  port: MessagePort
}

const ports = new Map<string, PortState>()
let nextPortId = 1

function post(port: MessagePort, msg: HlSharedWorkerMessage): void {
  try {
    port.postMessage(msg)
  } catch {
    // ignore
  }
}

async function handleRpc(ps: PortState, requestId: string, body: unknown): Promise<void> {
  try {
    const data = await queue.postInfo(body)
    post(ps.port, { type: 'rpcResult', requestId, ok: true, data })
  } catch (error) {
    post(ps.port, {
      type: 'rpcResult',
      requestId,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

function handlePortMessage(ps: PortState, msg: HlSharedTabMessage): void {
  switch (msg.type) {
    case 'ping':
      post(ps.port, { type: 'ready' })
      return
    case 'configure':
      queue.setInfoUrl(msg.infoUrl)
      return
    case 'goodbye':
      void detachPort(ps.id)
      return
    case 'rpc':
      void handleRpc(ps, msg.requestId, msg.body)
      return
    default:
      return
  }
}

function detachPort(portId: string): void {
  const ps = ports.get(portId)
  if (!ps) {
    return
  }
  ports.delete(portId)
  try {
    ps.port.close()
  } catch {
    // ignore
  }
}

function onSharedWorkerConnect(event: MessageEvent): void {
  const port = event.ports[0]
  if (!port) {
    return
  }
  const id = `p${nextPortId++}`
  const portState: PortState = { id, port }
  ports.set(id, portState)

  port.onmessage = (ev: MessageEvent<HlSharedTabMessage>) => {
    handlePortMessage(portState, ev.data)
  }
  port.onmessageerror = () => {
    detachPort(id)
  }
  port.start()
  post(port, { type: 'ready' })
  console.info('[HlShared worker] port connected', id)
}

addEventListener('connect', onSharedWorkerConnect as EventListener)
