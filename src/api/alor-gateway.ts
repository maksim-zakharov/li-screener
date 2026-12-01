/**
 * База HTTP/WS к alor-server через crypto-spreads nginx.
 * Prod: https://crypto-spreads.com/alor (REST), Socket.IO path /forex-alor/socket.io.
 */

const DEFAULT_GATEWAY_ORIGIN = 'https://crypto-spreads.com'

/** Origin шлюза (без trailing slash). */
export function getAlorGatewayOrigin(): string {
  const fromEnv = import.meta.env.VITE_ALOR_GATEWAY_ORIGIN?.trim()
  if (fromEnv) {
    return fromEnv.replace(/\/$/, '')
  }
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    try {
      const u = new URL(window.location.href)
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return u.origin.replace(/\/$/, '')
      }
    } catch {
      // ignore
    }
  }
  return DEFAULT_GATEWAY_ORIGIN
}

/**
 * REST base: в DEV same-origin `/alor` (vite proxy), в prod — `{origin}/alor`.
 */
export function buildAlorRestBase(): string {
  if (import.meta.env.DEV) {
    return '/alor'
  }
  return `${getAlorGatewayOrigin()}/alor`
}

/** Engine.IO path для namespace `/alor-moex-ws`. */
export function buildAlorSocketIoEnginePath(): string {
  return '/forex-alor/socket.io'
}

/**
 * URL namespace Socket.IO `/alor-moex-ws`.
 * DEV: same-origin (vite proxy `/forex-alor` + namespace).
 */
export function buildAlorMoexSocketIoUrl(): string {
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    return `${window.location.origin.replace(/\/$/, '')}/alor-moex-ws`
  }
  return `${getAlorGatewayOrigin()}/alor-moex-ws`
}

/** fetch к alor REST (относительный path начиная с `/`). */
export async function fetchAlorGateway(path: string, init?: RequestInit): Promise<Response> {
  const base = buildAlorRestBase().replace(/\/$/, '')
  const suffix = path.startsWith('/') ? path : `/${path}`
  return fetch(`${base}${suffix}`, init)
}
