import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Публичный REST EdgeX Quote API v2. */
const EDGEX_REST_PUBLIC = 'https://edgex-prod-v2.edgex.exchange'

/** Dev: vite proxy без CORS. */
const EDGEX_REST_DEV_PROXY = '/edgex-api'

/** Интервал kline EdgeX. */
export type EdgexKlineType =
  | 'MINUTE_1'
  | 'MINUTE_5'
  | 'MINUTE_15'
  | 'MINUTE_30'
  | 'HOUR_1'
  | 'HOUR_2'
  | 'HOUR_4'
  | 'HOUR_6'
  | 'HOUR_8'
  | 'HOUR_12'
  | 'DAY_1'
  | 'WEEK_1'
  | 'MONTH_1'

/** Скаляр REST (часто строка). */
type EdgexScalar = string | number | null | undefined

/** Контракт из meta. */
export interface EdgexContractRow {
  /** Числовой id */
  contractId?: EdgexScalar
  /** Имя рынка BTCUSDC */
  contractName?: string
  /** Показывать в UI */
  enableDisplay?: boolean
  /** Торговля разрешена */
  enableTrade?: boolean
  /** Период фандинга, минуты */
  fundingRateIntervalMin?: EdgexScalar
}

/** Строка 24h ticker. */
export interface EdgexTickerRow {
  contractId?: EdgexScalar
  contractName?: string
  lastPrice?: EdgexScalar
  markPrice?: EdgexScalar
  value?: EdgexScalar
  size?: EdgexScalar
  fundingRate?: EdgexScalar
  fundingTime?: EdgexScalar
  nextFundingTime?: EdgexScalar
  fundingIntervalHours?: EdgexScalar
}

interface EdgexApiEnvelope<T> {
  code?: string
  data?: T
  msg?: string | null
}

interface EdgexKlineRecord {
  klineTime?: EdgexScalar
  open?: EdgexScalar
  high?: EdgexScalar
  low?: EdgexScalar
  close?: EdgexScalar
  size?: EdgexScalar
  value?: EdgexScalar
}

interface EdgexDepthBookOrder {
  price?: EdgexScalar
  size?: EdgexScalar
}

/** Котировка EdgeX для графика. */
export interface EdgexFuturesQuote {
  /** last / mark */
  last: number
  /** prevClose если есть */
  prevDay: number | null
}

/** OHLCV (time — unix sec). */
export interface EdgexCandleBar {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/** Уровень стакана. */
export interface EdgexDepthLevel {
  price: number
  qty: number
}

/** Снимок стакана. */
export interface EdgexDepthBook {
  bids: EdgexDepthLevel[]
  asks: EdgexDepthLevel[]
}

/** Элемент Symbol Search. */
export interface EdgexSymbolSearchItem {
  /** `EDGEX:BTCUSDC` */
  symbol: string
  /** Описание */
  description: string
}

const META_TTL_MS = 10 * 60 * 1000
let contractsByName = new Map<string, EdgexContractRow>()
let metaLoadedAt = 0
let metaInFlight: Promise<void> | null = null

/**
 * Base URL EdgeX REST (DEV → proxy).
 */
export function resolveEdgexApiUrl(path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`
  if (import.meta.env.DEV) {
    return `${EDGEX_REST_DEV_PROXY}${suffix}`
  }
  return `${EDGEX_REST_PUBLIC}${suffix}`
}

/**
 * GET JSON EdgeX: DEV — vite proxy, prod Tauri — Rust без CORS, иначе прямой REST.
 */
async function fetchEdgexJson<T>(path: string): Promise<T> {
  const suffix = path.startsWith('/') ? path : `/${path}`
  if (isTauriShell() && !import.meta.env.DEV) {
    const { invoke } = await import('@tauri-apps/api/core')
    const text = await invoke<string>('fetch_edgex_public', {
      url: `${EDGEX_REST_PUBLIC}${suffix}`,
    })
    return JSON.parse(text) as T
  }
  const res = await fetch(resolveEdgexApiUrl(suffix))
  if (!res.ok) {
    throw new Error(`EdgeX HTTP ${res.status}`)
  }
  return (await res.json()) as T
}

/**
 * Chart-тикер EdgeX? (`EDGEX:BTCUSDC`).
 */
export function isEdgexChartTicker(code: string): boolean {
  return /^EDGEX:/i.test(String(code ?? '').trim())
}

/**
 * Символ рынка: `EDGEX:BTCUSDC` → `BTCUSDC`.
 */
export function edgexSymbolFromChartTicker(code: string): string | null {
  const m = /^EDGEX:(.+)$/i.exec(String(code ?? '').trim())
  const symbol = m?.[1]?.trim().toUpperCase()
  return symbol ? toEdgexContractName(symbol) : null
}

/**
 * Нормализует символ к contractName (`BTC` / `BTCUSDT` → `BTCUSDC`).
 */
export function toEdgexContractName(raw: string): string {
  let s = raw.trim()
  if (s.includes(':')) {
    s = s.split(':')[1] ?? s
  }
  const upper = s.replace(/[-_]/g, '').toUpperCase()
  if (upper.endsWith('USDC')) return upper
  if (upper.endsWith('USDT')) return `${upper.slice(0, -4)}USDC`
  return `${upper}USDC`
}

/**
 * Секунды ТФ из строки `60` / `1D`.
 */
function tfSecondsFromChartTf(tf: string): number | null {
  const last = tf.slice(-1)
  if (['D', 'W', 'M', 'Y'].includes(last.toUpperCase())) {
    const m = tf.toUpperCase().match(/^(\d+)([DWMY])$/)
    const n = m ? Math.max(1, Number(m[1])) : 1
    if (last.toUpperCase() === 'D') return n * 86400
    if (last.toUpperCase() === 'W') return n * 604800
    if (last.toUpperCase() === 'M') return n * 2_592_000
    if (last.toUpperCase() === 'Y') return n * 31_536_000
  }
  const sec = Number(tf)
  return Number.isFinite(sec) && sec > 0 ? sec : null
}

/**
 * Маппинг tf (секунды / 1D) → klineType EdgeX.
 */
export function edgexKlineTypeFromTf(tf: string): EdgexKlineType | null {
  const sec = tfSecondsFromChartTf(tf)
  if (sec == null) return null
  const map: Record<number, EdgexKlineType> = {
    60: 'MINUTE_1',
    300: 'MINUTE_5',
    900: 'MINUTE_15',
    1800: 'MINUTE_30',
    3600: 'HOUR_1',
    7200: 'HOUR_2',
    14400: 'HOUR_4',
    21600: 'HOUR_6',
    28800: 'HOUR_8',
    43200: 'HOUR_12',
    86400: 'DAY_1',
    604800: 'WEEK_1',
    2_592_000: 'MONTH_1',
  }
  return map[sec] ?? null
}

/**
 * TV resolution → klineType EdgeX.
 */
export function edgexKlineTypeFromResolution(resolution: string): EdgexKlineType {
  const r = String(resolution).trim().toUpperCase()
  if (r === '1D' || r === 'D') return 'DAY_1'
  if (r === '1W' || r === 'W') return 'WEEK_1'
  if (r === '1M' || r === 'M') return 'MONTH_1'
  const minutes = Number(r) || 1
  if (minutes <= 1) return 'MINUTE_1'
  if (minutes <= 5) return 'MINUTE_5'
  if (minutes <= 15) return 'MINUTE_15'
  if (minutes <= 30) return 'MINUTE_30'
  if (minutes <= 60) return 'HOUR_1'
  if (minutes <= 120) return 'HOUR_2'
  if (minutes <= 240) return 'HOUR_4'
  if (minutes <= 360) return 'HOUR_6'
  if (minutes <= 480) return 'HOUR_8'
  return 'HOUR_12'
}

function isEdgexContractRow(value: unknown): value is EdgexContractRow {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

function isEdgexTickerRow(value: unknown): value is EdgexTickerRow {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

/** nextFundingTime: unix ms; значения < 1e12 считаем секундами. */
function edgexFundingTimeMs(raw: EdgexScalar): number | undefined {
  if (raw == null || String(raw).trim() === '') {
    return undefined
  }
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) {
    return undefined
  }
  return value < 1e12 ? Math.round(value * 1000) : Math.round(value)
}

async function loadMeta(): Promise<void> {
  const body = await fetchEdgexJson<EdgexApiEnvelope<{ contractList?: unknown[] }>>(
    '/api/v2/public/meta/getMetaData',
  )
  const list = Array.isArray(body?.data?.contractList) ? body.data!.contractList! : []
  const byName = new Map<string, EdgexContractRow>()
  for (const item of list) {
    if (!isEdgexContractRow(item)) continue
    const name = typeof item.contractName === 'string' ? item.contractName.trim().toUpperCase() : ''
    const id = item.contractId != null ? String(item.contractId) : ''
    if (!name || !id) continue
    if (item.enableDisplay === false || item.enableTrade === false) continue
    byName.set(name, { ...item, contractName: name, contractId: id })
  }
  contractsByName = byName
  metaLoadedAt = Date.now()
}

/**
 * Прогревает meta контрактов (кэш 10 мин).
 */
export async function ensureEdgexMeta(force = false): Promise<void> {
  if (!force && contractsByName.size > 0 && Date.now() - metaLoadedAt < META_TTL_MS) {
    return
  }
  if (metaInFlight) {
    await metaInFlight
    return
  }
  metaInFlight = loadMeta().finally(() => {
    metaInFlight = null
  })
  await metaInFlight
}

/**
 * Список активных контрактов.
 */
export async function fetchEdgexContracts(): Promise<EdgexContractRow[]> {
  await ensureEdgexMeta()
  return Array.from(contractsByName.values())
}

/**
 * contractId по имени рынка.
 */
export async function resolveEdgexContractId(symbol: string): Promise<string> {
  await ensureEdgexMeta()
  const name = toEdgexContractName(symbol)
  const row = contractsByName.get(name)
  const id = row?.contractId != null ? String(row.contractId) : ''
  if (!id) {
    throw new Error(`EdgeX: неизвестный контракт ${name}`)
  }
  return id
}

async function fetchTickerRows(contractId?: string): Promise<EdgexTickerRow[]> {
  const qs = contractId ? `?contractId=${encodeURIComponent(contractId)}` : ''
  const body = await fetchEdgexJson<EdgexApiEnvelope<unknown[]>>(`/api/v2/public/quote/getTicker${qs}`)
  const rows = Array.isArray(body?.data) ? body.data : []
  return rows.filter(isEdgexTickerRow)
}

/**
 * Тикеры всех активных контрактов.
 */
export async function fetchEdgexFuturesTickers(): Promise<EdgexTickerRow[]> {
  const contracts = await fetchEdgexContracts()
  const allowedIds = new Set(contracts.map((c) => String(c.contractId)))
  const intervalHoursById = new Map<string, number>()
  for (const contract of contracts) {
    const minutes = Number(contract.fundingRateIntervalMin)
    if (Number.isFinite(minutes) && minutes > 0) {
      intervalHoursById.set(String(contract.contractId), minutes / 60)
    }
  }
  const withInterval = (row: EdgexTickerRow): EdgexTickerRow => {
    const hours = intervalHoursById.get(String(row.contractId ?? ''))
    return hours != null ? { ...row, fundingIntervalHours: hours } : row
  }
  const bulk = (await fetchTickerRows())
    .filter((row) => allowedIds.has(String(row.contractId ?? '')))
    .map(withInterval)
  if (bulk.length > 0) {
    return bulk
  }
  const out: EdgexTickerRow[] = []
  const chunkSize = 25
  for (let i = 0; i < contracts.length; i += chunkSize) {
    const chunk = contracts.slice(i, i + chunkSize)
    const settled = await Promise.allSettled(
      chunk.map(async (c) => {
        const id = String(c.contractId)
        const rows = await fetchTickerRows(id)
        return rows[0] ?? { contractId: id, contractName: c.contractName }
      }),
    )
    for (const item of settled) {
      if (item.status === 'fulfilled' && item.value) out.push(withInterval(item.value))
    }
  }
  return out
}

/**
 * Котировки last по символам графика.
 */
export async function fetchEdgexFuturesQuotes(
  symbols: readonly string[],
): Promise<Map<string, EdgexFuturesQuote>> {
  const out = new Map<string, EdgexFuturesQuote>()
  const unique = [...new Set(symbols.map((s) => toEdgexContractName(s)).filter(Boolean))]
  if (unique.length === 0) {
    return out
  }
  const tickers = await fetchEdgexFuturesTickers()
  const byName = new Map<string, EdgexTickerRow>()
  for (const row of tickers) {
    const name = String(row.contractName ?? '').trim().toUpperCase()
    if (name) byName.set(name, row)
  }
  for (const symbol of unique) {
    const row = byName.get(symbol)
    if (!row) continue
    const last = Number(row.lastPrice ?? row.markPrice)
    if (!(last > 0) || !Number.isFinite(last)) continue
    out.set(symbol, { last, prevDay: null })
  }
  return out
}

/**
 * История kline (одна страница, до 1000 баров).
 */
export async function fetchEdgexCandles(opts: {
  symbol: string
  tf: string
  fromSec: number
  toSec: number
}): Promise<EdgexCandleBar[]> {
  const klineType = edgexKlineTypeFromTf(opts.tf)
  if (!klineType) {
    return []
  }
  const contractId = await resolveEdgexContractId(opts.symbol)
  const fromMs = Math.max(0, Math.floor(opts.fromSec * 1000))
  const toMs = Math.floor(opts.toSec * 1000)
  const sp = new URLSearchParams({
    contractId,
    priceType: 'LAST_PRICE',
    klineType,
    size: '1000',
    filterBeginKlineTimeInclusive: String(fromMs),
    filterEndKlineTimeExclusive: String(toMs + 1),
  })
  const body = await fetchEdgexJson<EdgexApiEnvelope<{ dataList?: unknown[] }>>(
    `/api/v2/public/quote/getKline?${sp.toString()}`,
  )
  const rows = Array.isArray(body?.data?.dataList) ? body.data!.dataList! : []
  const out: EdgexCandleBar[] = []
  for (const item of rows) {
    if (item == null || typeof item !== 'object' || Array.isArray(item)) continue
    const row = item as EdgexKlineRecord
    const tRaw = Number(row.klineTime)
    if (!Number.isFinite(tRaw)) continue
    const timeSec = tRaw > 1e12 ? Math.floor(tRaw / 1000) : Math.floor(tRaw)
    out.push({
      time: timeSec,
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: Number(row.size ?? row.value ?? 0),
    })
  }
  return out
    .filter((c) => c.time >= opts.fromSec && c.time <= opts.toSec && Number.isFinite(c.close))
    .sort((a, b) => a.time - b.time)
}

function mapDepthLevels(side: EdgexDepthBookOrder[] | undefined, desc: boolean): EdgexDepthLevel[] {
  if (!Array.isArray(side)) return []
  const levels: EdgexDepthLevel[] = []
  for (const row of side) {
    const price = Number(row.price)
    const qty = Number(row.size)
    if (!(price > 0) || !(qty > 0) || !Number.isFinite(price) || !Number.isFinite(qty)) continue
    levels.push({ price, qty })
  }
  return levels.sort((a, b) => (desc ? b.price - a.price : a.price - b.price))
}

/**
 * REST-снимок стакана.
 */
export async function fetchEdgexOrderbookDepth(symbol: string, level: 15 | 200 = 200): Promise<EdgexDepthBook> {
  const contractId = await resolveEdgexContractId(symbol)
  const body = await fetchEdgexJson<
    EdgexApiEnvelope<Array<{ bids?: EdgexDepthBookOrder[]; asks?: EdgexDepthBookOrder[] }>>
  >(`/api/v2/public/quote/getDepth?contractId=${encodeURIComponent(contractId)}&level=${level}`)
  const depth = Array.isArray(body?.data) ? body.data[0] : undefined
  return {
    bids: mapDepthLevels(depth?.bids, true),
    asks: mapDepthLevels(depth?.asks, false),
  }
}

/**
 * Poll last EdgeX (для quotes графика).
 */
export function subscribeEdgexLastPrice(symbol: string, onData: (quote: { last: number }) => void): () => void {
  const name = toEdgexContractName(symbol)
  if (!name) {
    return () => undefined
  }
  let cancelled = false
  const tick = () => {
    void fetchEdgexFuturesQuotes([name])
      .then((map) => {
        const quote = map.get(name)
        if (!cancelled && quote) {
          onData({ last: quote.last })
        }
      })
      .catch(() => undefined)
  }
  tick()
  const timer = globalThis.setInterval(tick, 3000)
  return () => {
    cancelled = true
    globalThis.clearInterval(timer)
  }
}

/**
 * Полный список контрактов EdgeX для каталога скальпа.
 */
export async function listEdgexSymbols(): Promise<EdgexSymbolSearchItem[]> {
  const contracts = await fetchEdgexContracts()
  const out: EdgexSymbolSearchItem[] = []
  for (const row of contracts) {
    const name = String(row.contractName ?? '').trim().toUpperCase()
    if (!name) continue
    out.push({ symbol: `EDGEX:${name}`, description: `${name} · EdgeX` })
  }
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol))
}

/**
 * Поиск контрактов EdgeX для Symbol Search.
 */
export async function searchEdgexSymbols(needle: string): Promise<EdgexSymbolSearchItem[]> {
  const q = needle.trim().toUpperCase()
  const all = await listEdgexSymbols()
  if (!q) {
    return all.slice(0, 30)
  }
  return all
    .filter((item) => {
      const name = item.symbol.replace(/^EDGEX:/i, '')
      return name.includes(q) || name.replace(/USDC$/, '').includes(q)
    })
    .slice(0, 30)
}

/** Строка тикера для матчера PerpDex. */
export interface EdgexPerpDexTickerRow {
  symbol: string
  lastPrice: number
  last: number
  quoteVolume: number
  volume24hUsdt: number
  fundingRate?: number
  nextFundingTime?: number
  fundingNextTimeMs?: number
  fundingIntervalHours?: number
}

/**
 * Тикеры EdgeX в формате матчера PerpDex.
 */
export function transformEdgexFuturesTickersResponse(response: unknown): EdgexPerpDexTickerRow[] {
  let rows: unknown[] = []
  if (Array.isArray(response)) rows = response
  else if (response != null && typeof response === 'object') {
    const o = response as { data?: unknown; results?: unknown[] }
    if (Array.isArray(o.data)) rows = o.data
    else if (Array.isArray(o.results)) rows = o.results
  }
  const list: EdgexPerpDexTickerRow[] = []
  for (const item of rows) {
    if (!isEdgexTickerRow(item) && !isEdgexContractRow(item)) continue
    const name =
      typeof (item as EdgexTickerRow).contractName === 'string'
        ? String((item as EdgexTickerRow).contractName).trim().toUpperCase()
        : ''
    if (!name) continue
    const t = item as EdgexTickerRow
    const last = Number(t.lastPrice ?? t.markPrice ?? 0) || 0
    const vol = Number(t.value ?? 0) || 0
    const fr = t.fundingRate != null && String(t.fundingRate).trim() !== '' ? Number(t.fundingRate) : undefined
    const nextFundingTimeMs = edgexFundingTimeMs(t.nextFundingTime)
    const intervalHours = Number(t.fundingIntervalHours)
    list.push({
      symbol: name,
      lastPrice: last,
      last,
      quoteVolume: vol,
      volume24hUsdt: vol,
      ...(fr != null && Number.isFinite(fr) && { fundingRate: fr }),
      ...(nextFundingTimeMs != null && { nextFundingTime: nextFundingTimeMs, fundingNextTimeMs: nextFundingTimeMs }),
      ...(Number.isFinite(intervalHours) && intervalHours > 0 && { fundingIntervalHours: intervalHours }),
    })
  }
  return list
}
