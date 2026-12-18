/**
 * Единственная точка прямого HTTP к `api.alor.ru`:
 * Tauri локальный `/alor-md` хаб → tab limiter fallback.
 * Совместим с `fetch` (возвращает Response).
 */
import { invoke } from '@tauri-apps/api/core'
import { isTauriShell } from '@/tauri/is-tauri-shell'
import {
  ALOR_MD_429_BACKOFF_MS,
  ALOR_MD_429_RETRIES,
  createAlorMdRestLimiter,
} from '@/api/shared-ws/alor-md-rate-limit'
import { AlorMdReadCache, resolveAlorMdCacheTtlMs } from '@/api/shared-ws/alor-md-read-cache'
import {
  buildAlorMdGetDedupeKey,
  isAlorMdPublicUrl,
  type AlorMdHttpMethod,
} from '@/api/shared-ws/alor-md-shared-protocol'

const tabLimiter = createAlorMdRestLimiter()
const tabCache = new AlorMdReadCache()

let cachedTauriBase: string | null = null

function headersToRecord(headers?: HeadersInit): Record<string, string> | undefined {
  if (!headers) return undefined
  if (headers instanceof Headers) {
    const out: Record<string, string> = {}
    headers.forEach((value, key) => {
      out[key] = value
    })
    return out
  }
  if (Array.isArray(headers)) {
    const out: Record<string, string> = {}
    for (const [key, value] of headers) {
      out[key] = value
    }
    return out
  }
  return { ...headers }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function readPayload(res: Response): Promise<{
  status: number
  data: unknown
  contentType?: string
}> {
  const contentType =
    res.headers && typeof res.headers.get === 'function'
      ? (res.headers.get('content-type') ?? undefined)
      : undefined
  /** Сырой текст: alltrades Slim держит bigint id, JSON.parse→stringify его ломает. */
  const text = typeof res.text === 'function' ? await res.text().catch(() => '') : ''
  return { status: res.status, data: text, contentType }
}

function throwIfAborted(signal?: AbortSignal | null): void {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
}

async function tabFetchLimited(
  method: AlorMdHttpMethod,
  url: string,
  headers?: Record<string, string>,
  signal?: AbortSignal | null,
): Promise<{ status: number; data: unknown; contentType?: string }> {
  let attempt = 0
  for (;;) {
    throwIfAborted(signal)
    const payload = await tabLimiter.schedule(async () => {
      throwIfAborted(signal)
      const res = await fetch(url, { method, headers: headers ?? {}, signal: signal ?? undefined })
      return readPayload(res)
    })
    if (payload.status === 429 && attempt < ALOR_MD_429_RETRIES) {
      attempt += 1
      await sleep(ALOR_MD_429_BACKOFF_MS * 2 ** (attempt - 1))
      continue
    }
    return payload
  }
}

function buildResponseFromPayload(status: number, data: unknown, contentType?: string): Response {
  const isJson =
    contentType?.includes('application/json') ||
    (typeof data === 'object' && data !== null) ||
    Array.isArray(data)
  const body =
    data == null ? null : typeof data === 'string' ? data : isJson ? JSON.stringify(data) : String(data)
  return new Response(body, {
    status,
    headers: {
      'Content-Type': contentType ?? (isJson ? 'application/json' : 'text/plain'),
    },
  })
}

async function resolveTauriMdHubBase(): Promise<string | null> {
  if (!isTauriShell()) return null
  if (cachedTauriBase) return cachedTauriBase
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      const base = (await invoke<string>('get_alor_md_api_base')).replace(/\/$/, '')
      cachedTauriBase = base
      return base
    } catch {
      await sleep(50 * (attempt + 1))
    }
  }
  return null
}

function buildTauriAlorMdHubUrl(hubBase: string, alorUrl: string): string {
  const u = new URL(alorUrl)
  return `${hubBase}/alor-md${u.pathname}${u.search}`
}

async function tauriHubFetch(
  hubBase: string,
  method: AlorMdHttpMethod,
  alorUrl: string,
  headers?: Record<string, string>,
  signal?: AbortSignal | null,
): Promise<{ status: number; data: unknown; contentType?: string }> {
  throwIfAborted(signal)
  const hubUrl = buildTauriAlorMdHubUrl(hubBase, alorUrl)
  const res = await fetch(hubUrl, { method, headers: headers ?? {}, signal: signal ?? undefined })
  return readPayload(res)
}

/**
 * Fetch через общий Alor MD REST-шлюз.
 */
export async function fetchAlorDirect(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.href
          : String(input)

  if (!isAlorMdPublicUrl(url)) {
    throw new Error(`fetchAlorDirect: ожидается ${url} на api.alor.ru`)
  }

  const method = ((init?.method ?? 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET') as AlorMdHttpMethod
  const headers = headersToRecord(init?.headers)
  const authorization = headers?.Authorization ?? headers?.authorization ?? null
  const dedupeKey =
    method === 'GET' ? buildAlorMdGetDedupeKey(url, authorization) : `ONCE|${Date.now()}|${Math.random()}`
  const cacheTtlMs = method === 'GET' ? resolveAlorMdCacheTtlMs(url) : 0
  const signal = init?.signal ?? (input instanceof Request ? input.signal : null)

  const hubBase = await resolveTauriMdHubBase()
  if (hubBase) {
    const payload = await tabCache.run(dedupeKey, cacheTtlMs, () =>
      tauriHubFetch(hubBase, method, url, headers, signal),
    )
    return buildResponseFromPayload(payload.status, payload.data, payload.contentType)
  }

  const payload = await tabCache.run(dedupeKey, cacheTtlMs, () =>
    tabFetchLimited(method, url, headers, signal),
  )
  return buildResponseFromPayload(payload.status, payload.data, payload.contentType)
}

/** Сброс кеша шлюза (тесты). */
export function resetAlorMdDirectCache(): void {
  tabCache.clear()
  cachedTauriBase = null
}
