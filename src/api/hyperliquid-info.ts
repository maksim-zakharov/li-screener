/** Публичный HL /info. */
const HL_INFO_PUBLIC = 'https://api.hyperliquid.xyz/info'

/** Dev: vite proxy без CORS. */
const HL_INFO_DEV_PROXY = '/hyperliquid-api/info'

/**
 * Base URL для POST /info.
 */
export function resolveHyperliquidInfoUrl(): string {
  if (import.meta.env.DEV && !import.meta.env.TAURI_ENV_PLATFORM) {
    return HL_INFO_DEV_PROXY
  }
  return HL_INFO_PUBLIC
}

/**
 * Chart-тикер HL? (`HYPERLIQUID:xyz:GOLD`).
 */
export function isHyperliquidChartTicker(code: string): boolean {
  return /^HYPERLIQUID:/i.test(String(code ?? '').trim())
}

/**
 * Монета из chart-тикера: `HYPERLIQUID:xyz:GOLD` → `xyz:GOLD`.
 */
export function hyperliquidCoinFromChartTicker(code: string): string | null {
  const m = /^HYPERLIQUID:(.+)$/i.exec(String(code ?? '').trim())
  const coin = m?.[1]?.trim()
  return coin ? coin : null
}

/**
 * POST Hyperliquid /info.
 */
export async function postHyperliquidInfo(body: unknown): Promise<unknown> {
  const response = await fetch(resolveHyperliquidInfoUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    throw new Error(`Hyperliquid /info HTTP ${response.status}`)
  }
  const text = await response.text()
  const trimmed = text.trim()
  if (!trimmed || trimmed === 'null') {
    return null
  }
  return JSON.parse(trimmed) as unknown
}

/**
 * allMids → Map coin → mid.
 */
export async function fetchHyperliquidAllMids(): Promise<Map<string, number>> {
  const raw = await postHyperliquidInfo({ type: 'allMids' })
  const out = new Map<string, number>()
  if (!raw || typeof raw !== 'object') {
    return out
  }
  for (const [coin, value] of Object.entries(raw as Record<string, unknown>)) {
    const n = typeof value === 'number' ? value : Number(value)
    if (coin && Number.isFinite(n) && n > 0) {
      out.set(coin, n)
    }
  }
  return out
}

/** HL candleSnapshot interval. */
export type HyperliquidCandleInterval =
  | '1m'
  | '3m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | '4h'
  | '8h'
  | '12h'
  | '1d'
  | '3d'
  | '1w'
  | '1M'

/**
 * TV/Alor tf → HL interval.
 */
export function mapTfToHyperliquidInterval(tf: string): HyperliquidCandleInterval | null {
  const key = String(tf).trim()
  const map: Record<string, HyperliquidCandleInterval> = {
    '60': '1m',
    '180': '3m',
    '300': '5m',
    '900': '15m',
    '1800': '30m',
    '3600': '1h',
    '7200': '2h',
    '14400': '4h',
    '28800': '8h',
    '43200': '12h',
    D: '1d',
    '1D': '1d',
    W: '1w',
    '1W': '1w',
    M: '1M',
    '1M': '1M',
  }
  return map[key] ?? null
}

/** OHLCV HL (time — unix sec). */
export interface HyperliquidCandleBar {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/**
 * История свечей HL (одна страница candleSnapshot).
 */
export async function fetchHyperliquidCandles(opts: {
  /** Монета `xyz:GOLD` */
  coin: string
  /** Interval */
  interval: HyperliquidCandleInterval
  /** from, unix sec */
  fromSec: number
  /** to, unix sec */
  toSec: number
}): Promise<HyperliquidCandleBar[]> {
  const raw = await postHyperliquidInfo({
    type: 'candleSnapshot',
    req: {
      coin: opts.coin,
      interval: opts.interval,
      startTime: Math.max(0, opts.fromSec) * 1000,
      endTime: Math.max(opts.fromSec + 1, opts.toSec) * 1000,
    },
  })
  if (!Array.isArray(raw)) {
    return []
  }
  const out: HyperliquidCandleBar[] = []
  for (const row of raw) {
    if (!row || typeof row !== 'object') {
      continue
    }
    const r = row as Record<string, unknown>
    const tMs = Number(r.t)
    const open = Number(r.o)
    const high = Number(r.h)
    const low = Number(r.l)
    const close = Number(r.c)
    const volume = Number(r.v ?? 0)
    if (!(tMs > 0) || ![open, high, low, close].every(Number.isFinite)) {
      continue
    }
    out.push({
      time: Math.floor(tMs / 1000),
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) ? volume : 0,
    })
  }
  return out.sort((a, b) => a.time - b.time)
}
